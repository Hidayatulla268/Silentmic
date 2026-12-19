import { and, desc, eq, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import {
  DEFAULT_SESSION_SETTINGS,
  pollResponses,
  polls,
  questions,
  sessionPresence,
  sessions,
  type SessionSettings,
} from '../db/schema.js';
import { AppError } from '../middleware/errorHandler.js';
import { hashDeviceId, signHostToken } from '../utils/auth.js';
import { generateRoomCode, normalizeRoomCode } from '../utils/roomCode.js';
import { escapeCsvCell, sanitizeText } from '../utils/sanitize.js';

export interface LiveMetrics {
  connectedStudents: number;
  totalQuestions: number;
  pendingCount: number;
  approvedCount: number;
  answeredCount: number;
  hiddenCount: number;
  answerRatePercent: number;
  avgResponseLatencySeconds: number | null;
}

// Tracks connected student sockets per roomCode (supplemented by Redis pub/sub or local adapter size)
const roomConnectedCounts = new Map<string, number>();

export function setRoomConnectedCount(roomCode: string, count: number): void {
  roomConnectedCounts.set(roomCode.toUpperCase(), Math.max(0, count));
}

export function getRoomConnectedCount(roomCode: string): number {
  return roomConnectedCounts.get(roomCode.toUpperCase()) ?? 0;
}

/**
 * Tracks active student presence in PostgreSQL so connected-student counts
 * work accurately across stateless serverless runtimes (e.g. Vercel Functions)
 * without requiring Redis or sticky WebSockets.
 */
export async function recordStudentPresence(roomCode: string, deviceId: string): Promise<void> {
  if (!deviceId || deviceId.trim().length < 8) return;
  try {
    const session = await getSessionByRoomCode(roomCode);
    if (session.status !== 'active') return;
    const deviceHash = hashDeviceId(deviceId.trim());
    await db
      .insert(sessionPresence)
      .values({
        sessionId: session.id,
        deviceHash,
        lastSeenAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [sessionPresence.sessionId, sessionPresence.deviceHash],
        set: { lastSeenAt: new Date() },
      });
  } catch {
    // Non-critical telemetry; never fail student requests if presence upsert fails
  }
}

async function createUniqueRoomCode(preferredPrefix?: string): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const candidate = generateRoomCode(preferredPrefix);
    const existing = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.roomCode, candidate))
      .limit(1);
    if (existing.length === 0) {
      return candidate;
    }
  }
  return generateRoomCode('SM');
}

export async function createOrResumeMeetSession(input: {
  meetingId?: string;
  title?: string;
  preferredPrefix?: string;
  settings?: Partial<SessionSettings>;
}) {
  const cleanTitle = sanitizeText(input.title || 'Live Auditorium Q&A', 140) || 'Live Auditorium Q&A';
  const cleanMeetingId = input.meetingId ? sanitizeText(input.meetingId, 120) : null;

  if (cleanMeetingId) {
    const existing = await db
      .select()
      .from(sessions)
      .where(and(eq(sessions.meetingId, cleanMeetingId), eq(sessions.status, 'active')))
      .orderBy(desc(sessions.createdAt))
      .limit(1);

    if (existing.length > 0) {
      const session = existing[0];
      const hostToken = signHostToken(session.id, session.roomCode);
      return { session, hostToken, resumed: true };
    }
  }

  const roomCode = await createUniqueRoomCode(input.preferredPrefix);
  const mergedSettings: SessionSettings = {
    ...DEFAULT_SESSION_SETTINGS,
    ...input.settings,
  };

  const [created] = await db
    .insert(sessions)
    .values({
      roomCode,
      meetingId: cleanMeetingId,
      title: cleanTitle,
      settings: mergedSettings,
      status: 'active',
    })
    .returning();

  const hostToken = signHostToken(created.id, created.roomCode);
  return { session: created, hostToken, resumed: false };
}

export async function getSessionByRoomCode(roomCode: string) {
  const normalized = normalizeRoomCode(roomCode);
  if (!normalized) {
    throw new AppError(400, 'INVALID_ROOM_CODE', 'Room code is required.');
  }

  const [session] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.roomCode, normalized))
    .limit(1);

  if (!session) {
    throw new AppError(404, 'SESSION_NOT_FOUND', `No session found for room code ${normalized}.`);
  }

  return session;
}

export async function updateSessionSettings(
  roomCode: string,
  patch: Partial<SessionSettings> & { title?: string },
) {
  const session = await getSessionByRoomCode(roomCode);
  const nextSettings: SessionSettings = {
    ...session.settings,
    ...(patch.requireApproval !== undefined ? { requireApproval: patch.requireApproval } : {}),
    ...(patch.allowAnonymous !== undefined ? { allowAnonymous: patch.allowAnonymous } : {}),
    ...(patch.slowModeSeconds !== undefined ? { slowModeSeconds: patch.slowModeSeconds } : {}),
    ...(patch.locked !== undefined ? { locked: patch.locked } : {}),
    ...(patch.profanityFilter !== undefined ? { profanityFilter: patch.profanityFilter } : {}),
  };

  const nextTitle = patch.title ? sanitizeText(patch.title, 140) : session.title;

  const [updated] = await db
    .update(sessions)
    .set({
      settings: nextSettings,
      title: nextTitle || session.title,
    })
    .where(eq(sessions.id, session.id))
    .returning();

  return updated;
}

export async function endSession(roomCode: string) {
  const session = await getSessionByRoomCode(roomCode);
  if (session.status === 'ended') {
    return session;
  }

  const [updated] = await db
    .update(sessions)
    .set({
      status: 'ended',
      endedAt: new Date(),
    })
    .where(eq(sessions.id, session.id))
    .returning();

  // Close any active polls cleanly
  await db
    .update(polls)
    .set({ isActive: false, closedAt: new Date() })
    .where(and(eq(polls.sessionId, session.id), eq(polls.isActive, true)));

  // Clear active presence heartbeats for ended session
  await db.delete(sessionPresence).where(eq(sessionPresence.sessionId, session.id));

  return updated;
}

export async function getSessionMetrics(roomCode: string): Promise<LiveMetrics> {
  const session = await getSessionByRoomCode(roomCode);

  const [countsRow] = await db
    .select({
      total: sql<number>`count(*)::int`,
      pending: sql<number>`count(*) filter (where ${questions.status} = 'pending')::int`,
      approved: sql<number>`count(*) filter (where ${questions.status} = 'approved')::int`,
      answered: sql<number>`count(*) filter (where ${questions.status} = 'answered')::int`,
      hidden: sql<number>`count(*) filter (where ${questions.status} = 'hidden')::int`,
      avgLatency: sql<number | null>`avg(extract(epoch from (${questions.answeredAt} - ${questions.createdAt}))) filter (where ${questions.status} = 'answered' and ${questions.answeredAt} is not null)`,
    })
    .from(questions)
    .where(eq(questions.sessionId, session.id));

  const total = countsRow?.total ?? 0;
  const hidden = countsRow?.hidden ?? 0;
  const answered = countsRow?.answered ?? 0;
  const eligible = Math.max(0, total - hidden);
  const answerRatePercent = eligible > 0 ? Math.round((answered / eligible) * 100) : 0;
  const avgLatency =
    countsRow?.avgLatency !== null && countsRow?.avgLatency !== undefined
      ? Math.round(Number(countsRow.avgLatency))
      : null;

  let presenceCount = 0;
  if (session.status === 'active') {
    const [presenceRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(sessionPresence)
      .where(
        and(
          eq(sessionPresence.sessionId, session.id),
          sql`${sessionPresence.lastSeenAt} >= now() - interval '20 seconds'`,
        ),
      );
    presenceCount = presenceRow?.count ?? 0;
  }

  return {
    connectedStudents: Math.max(getRoomConnectedCount(session.roomCode), presenceCount),
    totalQuestions: total,
    pendingCount: countsRow?.pending ?? 0,
    approvedCount: countsRow?.approved ?? 0,
    answeredCount: answered,
    hiddenCount: hidden,
    answerRatePercent,
    avgResponseLatencySeconds: avgLatency,
  };
}

export async function buildSessionExport(roomCode: string, format: 'json' | 'csv') {
  const session = await getSessionByRoomCode(roomCode);
  const metrics = await getSessionMetrics(roomCode);

  const sessionQuestions = await db
    .select()
    .from(questions)
    .where(eq(questions.sessionId, session.id))
    .orderBy(desc(questions.upvoteCount), desc(questions.createdAt));

  const sessionPolls = await db
    .select()
    .from(polls)
    .where(eq(polls.sessionId, session.id))
    .orderBy(desc(polls.createdAt));

  const pollDetails = await Promise.all(
    sessionPolls.map(async (poll) => {
      const responses = await db
        .select()
        .from(pollResponses)
        .where(eq(pollResponses.pollId, poll.id))
        .orderBy(desc(pollResponses.createdAt));

      const optionCounts = poll.options.map((label, idx) => ({
        index: idx,
        label,
        votes: responses.filter((r) => r.optionIndex === idx).length,
      }));

      return {
        id: poll.id,
        type: poll.type,
        question: poll.question,
        isActive: poll.isActive,
        totalResponses: responses.length,
        createdAt: poll.createdAt,
        closedAt: poll.closedAt,
        optionCounts,
        textAnswers: responses
          .filter((r) => r.textAnswer)
          .map((r) => ({
            text: r.textAnswer,
            authorName: r.isAnonymous ? 'Anonymous' : r.authorName || 'Student',
            createdAt: r.createdAt,
          })),
      };
    }),
  );

  if (format === 'json') {
    return {
      contentType: 'application/json; charset=utf-8',
      filename: `silentmic-${session.roomCode.toLowerCase()}-export.json`,
      body: JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          session: {
            id: session.id,
            roomCode: session.roomCode,
            meetingId: session.meetingId,
            title: session.title,
            status: session.status,
            settings: session.settings,
            createdAt: session.createdAt,
            endedAt: session.endedAt,
          },
          metrics,
          questions: sessionQuestions.map((q) => ({
            id: q.id,
            content: q.content,
            authorName: q.isAnonymous ? 'Anonymous' : q.authorName || 'Student',
            isAnonymous: q.isAnonymous,
            status: q.status,
            upvoteCount: q.upvoteCount,
            isPinned: q.isPinned,
            flaggedReason: q.flaggedReason,
            createdAt: q.createdAt,
            answeredAt: q.answeredAt,
          })),
          polls: pollDetails,
        },
        null,
        2,
      ),
    };
  }

  // CSV format combining questions and poll summary
  const lines: string[] = [];
  lines.push(
    [
      'RecordType',
      'ID',
      'Status',
      'Author',
      'ContentOrQuestion',
      'UpvotesOrVotes',
      'Details',
      'CreatedAt',
      'AnsweredOrClosedAt',
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  for (const q of sessionQuestions) {
    lines.push(
      [
        'QUESTION',
        q.id,
        q.status,
        q.isAnonymous ? 'Anonymous' : q.authorName || 'Student',
        q.content,
        q.upvoteCount,
        q.flaggedReason || (q.isPinned ? 'Pinned' : ''),
        q.createdAt.toISOString(),
        q.answeredAt ? q.answeredAt.toISOString() : '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }

  for (const p of pollDetails) {
    const summary =
      p.type === 'mcq'
        ? p.optionCounts.map((o) => `${o.label}: ${o.votes}`).join(' | ')
        : p.textAnswers.map((a) => `${a.authorName}: ${a.text}`).join(' | ');
    lines.push(
      [
        'POLL',
        p.id,
        p.isActive ? 'active' : 'closed',
        'Host',
        p.question,
        p.totalResponses,
        summary,
        p.createdAt.toISOString(),
        p.closedAt ? p.closedAt.toISOString() : '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }

  return {
    contentType: 'text/csv; charset=utf-8',
    filename: `silentmic-${session.roomCode.toLowerCase()}-export.csv`,
    body: lines.join('\r\n'),
  };
}
