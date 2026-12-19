import { Router } from 'express';
import { z } from 'zod';
import { submissionLimiter } from '../middleware/rateLimit.js';
import {
  emitHostRoomEvent,
  emitPublicRoomEvent,
  emitUpdatedMetrics,
} from '../realtime/socketServer.js';
import {
  listQuestions,
  moderateQuestion,
  submitQuestion,
  toggleUpvote,
} from '../services/questionService.js';
import { recordStudentPresence } from '../services/sessionService.js';
import { requireHostAuth, verifyHostToken } from '../utils/auth.js';

export const questionsRouter = Router();

const submitQuestionSchema = z.object({
  content: z.string().trim().min(3).max(400),
  authorName: z.string().trim().max(60).optional(),
  isAnonymous: z.boolean().default(true),
  deviceId: z.string().trim().min(8).max(128),
});

const upvoteSchema = z.object({
  deviceId: z.string().trim().min(8).max(128),
});

const moderateSchema = z.object({
  status: z.enum(['pending', 'approved', 'answered', 'hidden']).optional(),
  isPinned: z.boolean().optional(),
});

// List questions (students get approved+answered; authenticated hosts can view pending/hidden/all)
questionsRouter.get('/sessions/:roomCode/questions', async (req, res, next) => {
  try {
    const statusParam = typeof req.query.status === 'string' ? req.query.status : 'all';
    const sortParam = req.query.sort === 'newest' ? 'newest' : 'top';
    const deviceId = typeof req.headers['x-device-id'] === 'string' ? req.headers['x-device-id'] : undefined;

    const roomCode = String(req.params.roomCode);
    let isHost = false;
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      try {
        const payload = verifyHostToken(authHeader.slice('Bearer '.length).trim());
        if (payload.roomCode === roomCode.toUpperCase()) {
          isHost = true;
        }
      } catch {
        isHost = false;
      }
    }

    const validStatuses = ['all', 'pending', 'approved', 'answered', 'hidden'] as const;
    const status = (validStatuses as readonly string[]).includes(statusParam)
      ? (statusParam as (typeof validStatuses)[number])
      : 'all';

    const items = await listQuestions({
      roomCode,
      status,
      sort: sortParam,
      deviceId,
      includeModerated: isHost,
    });

    // Track active student device heartbeat (excludes authenticated host calls)
    if (!isHost && deviceId) {
      await recordStudentPresence(roomCode, deviceId);
    }

    res.json({ questions: items });
  } catch (err) {
    next(err);
  }
});

// Submit a new question (students)
questionsRouter.post('/sessions/:roomCode/questions', submissionLimiter, async (req, res, next) => {
  try {
    const body = submitQuestionSchema.parse(req.body);
    const { question, roomCode } = await submitQuestion({
      roomCode: String(req.params.roomCode),
      ...body,
    });
    await recordStudentPresence(roomCode, body.deviceId);

    if (question.status === 'approved') {
      emitPublicRoomEvent(roomCode, 'question:created', question);
    } else {
      // Only send pending/flagged questions to authenticated host sockets
      emitHostRoomEvent(roomCode, 'question:pending', question);
    }
    await emitUpdatedMetrics(roomCode);

    res.status(201).json({ question });
  } catch (err) {
    next(err);
  }
});

// Toggle upvote on an approved/answered question (students)
questionsRouter.post('/questions/:id/upvote', submissionLimiter, async (req, res, next) => {
  try {
    const body = upvoteSchema.parse(req.body);
    const { question, roomCode, hasUpvoted } = await toggleUpvote({
      questionId: String(req.params.id),
      deviceId: body.deviceId,
    });

    // Emit public question without per-user hasUpvoted flag
    const { hasUpvoted: _omit, ...publicQuestion } = question;
    emitPublicRoomEvent(roomCode, 'question:updated', publicQuestion);

    res.json({ question, hasUpvoted });
  } catch (err) {
    next(err);
  }
});

// Host moderation controls: approve, hide, pin/highlight to stage, mark answered
questionsRouter.patch(
  '/sessions/:roomCode/questions/:id/moderate',
  requireHostAuth,
  async (req, res, next) => {
    try {
      const body = moderateSchema.parse(req.body ?? {});
      const { question, roomCode } = await moderateQuestion({
        questionId: String(req.params.id),
        roomCode: String(req.params.roomCode),
        ...body,
      });

      emitPublicRoomEvent(roomCode, 'question:moderated', question);
      emitHostRoomEvent(roomCode, 'question:moderated', question);
      await emitUpdatedMetrics(roomCode);

      res.json({ question });
    } catch (err) {
      next(err);
    }
  },
);
