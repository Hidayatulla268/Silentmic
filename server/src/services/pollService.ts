import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { pollResponses, polls } from '../db/schema.js';
import { AppError } from '../middleware/errorHandler.js';
import { hashDeviceId } from '../utils/auth.js';
import { sanitizeText } from '../utils/sanitize.js';
import { getSessionByRoomCode } from './sessionService.js';

export interface PollOptionStat {
  index: number;
  label: string;
  votes: number;
  percentage: number;
}

export interface PollTextAnswer {
  id: string;
  text: string;
  authorName: string | null;
  isAnonymous: boolean;
  createdAt: string;
}

export interface AggregatedPoll {
  id: string;
  sessionId: string;
  type: 'mcq' | 'text';
  question: string;
  options: PollOptionStat[];
  textAnswers: PollTextAnswer[];
  totalResponses: number;
  isActive: boolean;
  createdAt: string;
  closedAt: string | null;
  hasResponded?: boolean;
  myOptionIndex?: number | null;
}

export async function getAggregatedPoll(
  pollId: string,
  deviceId?: string,
): Promise<AggregatedPoll> {
  const [poll] = await db.select().from(polls).where(eq(polls.id, pollId)).limit(1);
  if (!poll) {
    throw new AppError(404, 'POLL_NOT_FOUND', 'Poll not found.');
  }

  let optionStats: PollOptionStat[] = [];
  let textAnswers: PollTextAnswer[] = [];
  let totalResponses = 0;

  if (poll.type === 'mcq') {
    const grouped = await db
      .select({
        optionIndex: pollResponses.optionIndex,
        count: sql<number>`count(*)::int`,
      })
      .from(pollResponses)
      .where(eq(pollResponses.pollId, poll.id))
      .groupBy(pollResponses.optionIndex);

    const countMap = new Map<number, number>();
    for (const row of grouped) {
      if (row.optionIndex !== null) {
        countMap.set(row.optionIndex, row.count);
        totalResponses += row.count;
      }
    }

    optionStats = poll.options.map((label, idx) => {
      const votes = countMap.get(idx) ?? 0;
      const percentage = totalResponses > 0 ? Math.round((votes / totalResponses) * 100) : 0;
      return { index: idx, label, votes, percentage };
    });
  } else {
    const rows = await db
      .select()
      .from(pollResponses)
      .where(eq(pollResponses.pollId, poll.id))
      .orderBy(desc(pollResponses.createdAt))
      .limit(100);

    const [totalRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(pollResponses)
      .where(eq(pollResponses.pollId, poll.id));

    totalResponses = totalRow?.count ?? rows.length;
    textAnswers = rows
      .filter((r) => Boolean(r.textAnswer))
      .map((r) => ({
        id: r.id,
        text: r.textAnswer ?? '',
        authorName: r.isAnonymous ? null : r.authorName,
        isAnonymous: r.isAnonymous,
        createdAt: r.createdAt.toISOString(),
      }));
  }

  let hasResponded: boolean | undefined;
  let myOptionIndex: number | null | undefined;
  if (deviceId) {
    const deviceHash = hashDeviceId(deviceId);
    const [existing] = await db
      .select({
        optionIndex: pollResponses.optionIndex,
      })
      .from(pollResponses)
      .where(and(eq(pollResponses.pollId, poll.id), eq(pollResponses.deviceHash, deviceHash)))
      .limit(1);

    hasResponded = Boolean(existing);
    myOptionIndex = existing?.optionIndex ?? null;
  }

  return {
    id: poll.id,
    sessionId: poll.sessionId,
    type: poll.type,
    question: poll.question,
    options: optionStats,
    textAnswers,
    totalResponses,
    isActive: poll.isActive,
    createdAt: poll.createdAt.toISOString(),
    closedAt: poll.closedAt ? poll.closedAt.toISOString() : null,
    ...(deviceId ? { hasResponded, myOptionIndex } : {}),
  };
}

export async function listSessionPolls(
  roomCode: string,
  deviceId?: string,
): Promise<AggregatedPoll[]> {
  const session = await getSessionByRoomCode(roomCode);
  const rows = await db
    .select()
    .from(polls)
    .where(eq(polls.sessionId, session.id))
    .orderBy(desc(polls.createdAt))
    .limit(20);

  return Promise.all(rows.map((row) => getAggregatedPoll(row.id, deviceId)));
}

export async function createAndLaunchPoll(input: {
  roomCode: string;
  type: 'mcq' | 'text';
  question: string;
  options?: string[];
}): Promise<{ poll: AggregatedPoll; roomCode: string }> {
  const session = await getSessionByRoomCode(input.roomCode);
  if (session.status !== 'active') {
    throw new AppError(403, 'SESSION_ENDED', 'Cannot launch a poll in an ended session.');
  }

  const cleanQuestion = sanitizeText(input.question, 260);
  if (cleanQuestion.length < 3) {
    throw new AppError(400, 'INVALID_POLL', 'Poll question must be at least 3 characters.');
  }

  const cleanOptions =
    input.type === 'mcq'
      ? (input.options ?? [])
          .map((opt) => sanitizeText(opt, 120))
          .filter((opt) => opt.length > 0)
          .slice(0, 6)
      : [];

  if (input.type === 'mcq' && cleanOptions.length < 2) {
    throw new AppError(400, 'INVALID_POLL_OPTIONS', 'MCQ polls require at least 2 options.');
  }

  const created = await db.transaction(async (tx) => {
    // Deactivate previously active poll
    await tx
      .update(polls)
      .set({ isActive: false, closedAt: new Date() })
      .where(and(eq(polls.sessionId, session.id), eq(polls.isActive, true)));

    const [row] = await tx
      .insert(polls)
      .values({
        sessionId: session.id,
        type: input.type,
        question: cleanQuestion,
        options: cleanOptions,
        isActive: true,
      })
      .returning();

    return row;
  });

  const aggregated = await getAggregatedPoll(created.id);
  return { poll: aggregated, roomCode: session.roomCode };
}

export async function submitPollResponse(input: {
  pollId: string;
  deviceId: string;
  optionIndex?: number;
  textAnswer?: string;
  authorName?: string;
  isAnonymous: boolean;
}): Promise<{ poll: AggregatedPoll; roomCode: string }> {
  const [poll] = await db.select().from(polls).where(eq(polls.id, input.pollId)).limit(1);
  if (!poll) {
    throw new AppError(404, 'POLL_NOT_FOUND', 'Poll not found.');
  }
  if (!poll.isActive) {
    throw new AppError(403, 'POLL_CLOSED', 'This poll is closed.');
  }

  const [session] = await db.query.sessions.findMany({
    where: (s, { eq: eqOp }) => eqOp(s.id, poll.sessionId),
    limit: 1,
  });

  if (!session || session.status !== 'active') {
    throw new AppError(403, 'SESSION_ENDED', 'This session has ended.');
  }
  if (session.settings.locked) {
    throw new AppError(403, 'SESSION_LOCKED', 'Session submissions are temporarily locked.');
  }

  if (!session.settings.allowAnonymous && input.isAnonymous) {
    throw new AppError(400, 'ANONYMOUS_DISABLED', 'Please enter your Name / Roll No. to respond.');
  }

  const cleanAuthor = input.isAnonymous ? null : sanitizeText(input.authorName ?? '', 60);
  if (!input.isAnonymous && (!cleanAuthor || cleanAuthor.length < 2)) {
    throw new AppError(400, 'AUTHOR_REQUIRED', 'Please enter your Name or Roll No.');
  }

  let optionIndex: number | null = null;
  let textAnswer: string | null = null;

  if (poll.type === 'mcq') {
    if (
      input.optionIndex === undefined ||
      !Number.isInteger(input.optionIndex) ||
      input.optionIndex < 0 ||
      input.optionIndex >= poll.options.length
    ) {
      throw new AppError(400, 'INVALID_OPTION', 'Selected poll option is invalid.');
    }
    optionIndex = input.optionIndex;
  } else {
    const cleanText = sanitizeText(input.textAnswer ?? '', 280);
    if (cleanText.length < 1) {
      throw new AppError(400, 'EMPTY_ANSWER', 'Please enter an answer before submitting.');
    }
    textAnswer = cleanText;
  }

  const deviceHash = hashDeviceId(input.deviceId);

  try {
    await db.insert(pollResponses).values({
      pollId: poll.id,
      optionIndex,
      textAnswer,
      authorName: cleanAuthor,
      isAnonymous: input.isAnonymous,
      deviceHash,
    });
  } catch (err: unknown) {
    const pgErr = err as { code?: string };
    if (pgErr?.code === '23505') {
      throw new AppError(409, 'ALREADY_RESPONDED', 'You have already responded to this poll.');
    }
    throw err;
  }

  const aggregated = await getAggregatedPoll(poll.id, input.deviceId);
  return { poll: aggregated, roomCode: session.roomCode };
}

export async function closePoll(input: {
  pollId: string;
  roomCode: string;
}): Promise<{ poll: AggregatedPoll; roomCode: string }> {
  const session = await getSessionByRoomCode(input.roomCode);
  const [poll] = await db
    .select()
    .from(polls)
    .where(and(eq(polls.id, input.pollId), eq(polls.sessionId, session.id)))
    .limit(1);

  if (!poll) {
    throw new AppError(404, 'POLL_NOT_FOUND', 'Poll not found in this session.');
  }

  await db
    .update(polls)
    .set({ isActive: false, closedAt: new Date() })
    .where(eq(polls.id, poll.id));

  const aggregated = await getAggregatedPoll(poll.id);
  return { poll: aggregated, roomCode: session.roomCode };
}
