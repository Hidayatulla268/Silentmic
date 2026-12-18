import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { questions, sessions, upvotes } from '../db/schema.js';
import { AppError } from '../middleware/errorHandler.js';
import { hashDeviceId } from '../utils/auth.js';
import { checkContentSafety, sanitizeText } from '../utils/sanitize.js';
import { getSessionByRoomCode } from './sessionService.js';

export type QuestionStatus = 'pending' | 'approved' | 'answered' | 'hidden';
export type QuestionSort = 'top' | 'newest';

export interface PublicQuestion {
  id: string;
  sessionId: string;
  content: string;
  authorName: string | null;
  isAnonymous: boolean;
  status: QuestionStatus;
  upvoteCount: number;
  isPinned: boolean;
  flaggedReason: string | null;
  answeredAt: string | null;
  createdAt: string;
  hasUpvoted?: boolean;
}

export function serializeQuestion(
  row: typeof questions.$inferSelect,
  hasUpvoted?: boolean,
): PublicQuestion {
  return {
    id: row.id,
    sessionId: row.sessionId,
    content: row.content,
    authorName: row.isAnonymous ? null : row.authorName,
    isAnonymous: row.isAnonymous,
    status: row.status,
    upvoteCount: row.upvoteCount,
    isPinned: row.isPinned,
    flaggedReason: row.flaggedReason,
    answeredAt: row.answeredAt ? row.answeredAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    ...(hasUpvoted !== undefined ? { hasUpvoted } : {}),
  };
}

export async function listQuestions(params: {
  roomCode: string;
  status?: QuestionStatus | 'all';
  sort?: QuestionSort;
  deviceId?: string;
  includeModerated?: boolean;
}): Promise<PublicQuestion[]> {
  const session = await getSessionByRoomCode(params.roomCode);

  const conditions = [eq(questions.sessionId, session.id)];
  if (params.includeModerated) {
    if (params.status && params.status !== 'all') {
      conditions.push(eq(questions.status, params.status));
    }
  } else {
    // Students & main stage only see approved or answered questions
    if (params.status === 'answered') {
      conditions.push(eq(questions.status, 'answered'));
    } else if (params.status === 'approved') {
      conditions.push(eq(questions.status, 'approved'));
    } else {
      conditions.push(inArray(questions.status, ['approved', 'answered']));
    }
  }

  const orderBy =
    params.sort === 'newest'
      ? [desc(questions.isPinned), desc(questions.createdAt)]
      : [desc(questions.isPinned), desc(questions.upvoteCount), desc(questions.createdAt)];

  const rows = await db
    .select()
    .from(questions)
    .where(and(...conditions))
    .orderBy(...orderBy)
    .limit(300);

  let upvotedIds = new Set<string>();
  if (params.deviceId && rows.length > 0) {
    const deviceHash = hashDeviceId(params.deviceId);
    const voteRows = await db
      .select({ questionId: upvotes.questionId })
      .from(upvotes)
      .where(
        and(
          eq(upvotes.deviceHash, deviceHash),
          inArray(
            upvotes.questionId,
            rows.map((r) => r.id),
          ),
        ),
      );
    upvotedIds = new Set(voteRows.map((v) => v.questionId));
  }

  return rows.map((row) =>
    serializeQuestion(row, params.deviceId ? upvotedIds.has(row.id) : undefined),
  );
}

export async function submitQuestion(input: {
  roomCode: string;
  content: string;
  authorName?: string;
  isAnonymous: boolean;
  deviceId: string;
}): Promise<{ question: PublicQuestion; roomCode: string }> {
  const session = await getSessionByRoomCode(input.roomCode);
  if (session.status !== 'active') {
    throw new AppError(403, 'SESSION_ENDED', 'This Q&A session has ended.');
  }
  if (session.settings.locked) {
    throw new AppError(403, 'SESSION_LOCKED', 'The host has temporarily locked new submissions.');
  }

  const cleanContent = sanitizeText(input.content, 400);
  if (cleanContent.length < 3) {
    throw new AppError(400, 'QUESTION_TOO_SHORT', 'Question must be at least 3 characters.');
  }

  if (!session.settings.allowAnonymous && input.isAnonymous) {
    throw new AppError(
      400,
      'ANONYMOUS_DISABLED',
      'Anonymous questions are disabled for this session. Please enter your Name / Roll No.',
    );
  }

  const cleanAuthor = input.isAnonymous ? null : sanitizeText(input.authorName ?? '', 60);
  if (!input.isAnonymous && (!cleanAuthor || cleanAuthor.length < 2)) {
    throw new AppError(400, 'AUTHOR_REQUIRED', 'Please enter your Name or Roll No.');
  }

  const deviceHash = hashDeviceId(input.deviceId);

  // Slow mode check per device per session
  const slowModeSeconds = session.settings.slowModeSeconds ?? 0;
  if (slowModeSeconds > 0) {
    const [latest] = await db
      .select({ createdAt: questions.createdAt })
      .from(questions)
      .where(and(eq(questions.sessionId, session.id), eq(questions.deviceHash, deviceHash)))
      .orderBy(desc(questions.createdAt))
      .limit(1);

    if (latest) {
      const elapsedSec = (Date.now() - latest.createdAt.getTime()) / 1000;
      if (elapsedSec < slowModeSeconds) {
        const waitSec = Math.ceil(slowModeSeconds - elapsedSec);
        throw new AppError(
          429,
          'SLOW_MODE_ACTIVE',
          `Slow mode is active. Please wait ${waitSec}s before sending another question.`,
          { retryAfterSeconds: waitSec },
        );
      }
    }
  }

  const safety = session.settings.profanityFilter
    ? checkContentSafety(input.content)
    : { flagged: false, reason: null };

  const initialStatus: QuestionStatus =
    safety.flagged || session.settings.requireApproval ? 'pending' : 'approved';

  const [created] = await db
    .insert(questions)
    .values({
      sessionId: session.id,
      content: cleanContent,
      authorName: cleanAuthor,
      isAnonymous: input.isAnonymous,
      status: initialStatus,
      upvoteCount: 0,
      isPinned: false,
      deviceHash,
      flaggedReason: safety.reason,
    })
    .returning();

  return {
    question: serializeQuestion(created, false),
    roomCode: session.roomCode,
  };
}

export async function toggleUpvote(input: {
  questionId: string;
  deviceId: string;
}): Promise<{ question: PublicQuestion; roomCode: string; hasUpvoted: boolean }> {
  const deviceHash = hashDeviceId(input.deviceId);

  const result = await db.transaction(async (tx) => {
    const [question] = await tx
      .select()
      .from(questions)
      .where(eq(questions.id, input.questionId))
      .limit(1);

    if (!question) {
      throw new AppError(404, 'QUESTION_NOT_FOUND', 'Question not found.');
    }

    const [session] = await tx
      .select()
      .from(sessions)
      .where(eq(sessions.id, question.sessionId))
      .limit(1);

    if (!session || session.status !== 'active') {
      throw new AppError(403, 'SESSION_ENDED', 'Cannot upvote in an ended session.');
    }

    if (question.status === 'hidden' || question.status === 'pending') {
      throw new AppError(403, 'QUESTION_NOT_VOTABLE', 'This question is not currently open for voting.');
    }

    const existing = await tx
      .select({ id: upvotes.id })
      .from(upvotes)
      .where(and(eq(upvotes.questionId, question.id), eq(upvotes.deviceHash, deviceHash)))
      .limit(1);

    let hasUpvoted = false;
    let delta = 0;

    if (existing.length > 0) {
      await tx.delete(upvotes).where(eq(upvotes.id, existing[0].id));
      hasUpvoted = false;
      delta = -1;
    } else {
      await tx.insert(upvotes).values({
        questionId: question.id,
        deviceHash,
      });
      hasUpvoted = true;
      delta = 1;
    }

    const [updated] = await tx
      .update(questions)
      .set({
        upvoteCount: sql`GREATEST(0, ${questions.upvoteCount} + ${delta})`,
      })
      .where(eq(questions.id, question.id))
      .returning();

    return {
      question: serializeQuestion(updated, hasUpvoted),
      roomCode: session.roomCode,
      hasUpvoted,
    };
  });

  return result;
}

export async function moderateQuestion(input: {
  questionId: string;
  roomCode: string;
  status?: QuestionStatus;
  isPinned?: boolean;
}): Promise<{ question: PublicQuestion; roomCode: string }> {
  const session = await getSessionByRoomCode(input.roomCode);

  const updated = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(questions)
      .where(and(eq(questions.id, input.questionId), eq(questions.sessionId, session.id)))
      .limit(1);

    if (!existing) {
      throw new AppError(404, 'QUESTION_NOT_FOUND', 'Question not found in this session.');
    }

    if (input.isPinned === true) {
      // Only one pinned question on the stage at a time
      await tx
        .update(questions)
        .set({ isPinned: false })
        .where(and(eq(questions.sessionId, session.id), eq(questions.isPinned, true)));
    }

    const nextStatus = input.status ?? (input.isPinned ? 'approved' : existing.status);
    const nextPinned =
      input.isPinned !== undefined
        ? input.isPinned
        : nextStatus === 'hidden' || nextStatus === 'answered'
          ? false
          : existing.isPinned;

    const answeredAt =
      nextStatus === 'answered'
        ? existing.answeredAt ?? new Date()
        : nextStatus === 'approved' || nextStatus === 'pending'
          ? null
          : existing.answeredAt;

    const [row] = await tx
      .update(questions)
      .set({
        status: nextStatus,
        isPinned: nextPinned,
        answeredAt,
      })
      .where(eq(questions.id, existing.id))
      .returning();

    return row;
  });

  return {
    question: serializeQuestion(updated),
    roomCode: session.roomCode,
  };
}
