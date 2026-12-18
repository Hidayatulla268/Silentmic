import { Router } from 'express';
import { z } from 'zod';
import { submissionLimiter } from '../middleware/rateLimit.js';
import { emitPublicRoomEvent } from '../realtime/socketServer.js';
import {
  closePoll,
  createAndLaunchPoll,
  listSessionPolls,
  submitPollResponse,
} from '../services/pollService.js';
import { requireHostAuth } from '../utils/auth.js';

export const pollsRouter = Router();

const createPollSchema = z.object({
  type: z.enum(['mcq', 'text']).default('mcq'),
  question: z.string().trim().min(3).max(260),
  options: z.array(z.string().trim().min(1).max(120)).max(6).optional(),
});

const respondPollSchema = z.object({
  deviceId: z.string().trim().min(8).max(128),
  optionIndex: z.number().int().min(0).max(5).optional(),
  textAnswer: z.string().trim().max(280).optional(),
  authorName: z.string().trim().max(60).optional(),
  isAnonymous: z.boolean().default(true),
});

// List polls for a session (including aggregated stats)
pollsRouter.get('/sessions/:roomCode/polls', async (req, res, next) => {
  try {
    const deviceId = typeof req.headers['x-device-id'] === 'string' ? req.headers['x-device-id'] : undefined;
    const polls = await listSessionPolls(req.params.roomCode, deviceId);
    res.json({ polls });
  } catch (err) {
    next(err);
  }
});

// Create and launch a new live poll (host only)
pollsRouter.post('/sessions/:roomCode/polls', requireHostAuth, async (req, res, next) => {
  try {
    const body = createPollSchema.parse(req.body ?? {});
    const { poll, roomCode } = await createAndLaunchPoll({
      roomCode: String(req.params.roomCode),
      ...body,
    });

    emitPublicRoomEvent(roomCode, 'poll:launched', poll);
    res.status(201).json({ poll });
  } catch (err) {
    next(err);
  }
});

// Submit a student response to an active poll
pollsRouter.post('/polls/:id/respond', submissionLimiter, async (req, res, next) => {
  try {
    const body = respondPollSchema.parse(req.body ?? {});
    const { poll, roomCode } = await submitPollResponse({
      pollId: String(req.params.id),
      ...body,
    });

    // Broadcast updated aggregated poll counts without leaking private device info
    const { hasResponded: _omit1, myOptionIndex: _omit2, ...publicPoll } = poll;
    emitPublicRoomEvent(roomCode, 'poll:updated', publicPoll);

    res.status(201).json({ poll });
  } catch (err) {
    next(err);
  }
});

// Close an active poll (host only)
pollsRouter.post('/sessions/:roomCode/polls/:id/close', requireHostAuth, async (req, res, next) => {
  try {
    const { poll, roomCode } = await closePoll({
      pollId: String(req.params.id),
      roomCode: String(req.params.roomCode),
    });

    emitPublicRoomEvent(roomCode, 'poll:closed', poll);
    res.json({ poll });
  } catch (err) {
    next(err);
  }
});
