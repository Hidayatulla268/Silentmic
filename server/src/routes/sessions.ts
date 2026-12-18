import type { Request } from 'express';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import {
  emitPublicRoomEvent,
  emitUpdatedMetrics,
} from '../realtime/socketServer.js';
import {
  buildSessionExport,
  createOrResumeMeetSession,
  endSession,
  getSessionByRoomCode,
  getSessionMetrics,
  updateSessionSettings,
} from '../services/sessionService.js';
import { requireHostAuth } from '../utils/auth.js';

export const sessionsRouter = Router();

const settingsSchema = z.object({
  requireApproval: z.boolean().optional(),
  allowAnonymous: z.boolean().optional(),
  slowModeSeconds: z.number().int().min(0).max(120).optional(),
  locked: z.boolean().optional(),
  profanityFilter: z.boolean().optional(),
});

const createSessionSchema = z.object({
  meetingId: z.string().trim().max(128).optional(),
  title: z.string().trim().min(2).max(140).optional(),
  preferredPrefix: z.string().trim().max(6).optional(),
  settings: settingsSchema.optional(),
});

const updateSettingsSchema = settingsSchema.extend({
  title: z.string().trim().min(2).max(140).optional(),
});

function resolvePublicClientUrl(req: Request): string {
  const configured = env.PUBLIC_CLIENT_URL.replace(/\/$/, '');
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  const proto = (req.headers['x-forwarded-proto'] as string | undefined) || req.protocol || 'https';
  // On Vercel or reverse proxies, derive same-origin URL when PUBLIC_CLIENT_URL is still local default
  if (host && /^https?:\/\/localhost(:\d+)?$/i.test(configured) && !/^localhost(:\d+)?$/i.test(host)) {
    return `${proto.split(',')[0].trim()}://${host.split(',')[0].trim()}`;
  }
  return configured;
}

// Create standalone session or create/resume Google Meet linked session
sessionsRouter.post(['/', '/meet'], async (req, res, next) => {
  try {
    const body = createSessionSchema.parse(req.body ?? {});
    const result = await createOrResumeMeetSession(body);
    const joinUrl = `${resolvePublicClientUrl(req)}/join/${result.session.roomCode}`;

    res.status(result.resumed ? 200 : 201).json({
      session: result.session,
      hostToken: result.hostToken,
      resumed: result.resumed,
      joinUrl,
    });
  } catch (err) {
    next(err);
  }
});

// Fetch public session metadata + live metrics
sessionsRouter.get('/:roomCode', async (req, res, next) => {
  try {
    const session = await getSessionByRoomCode(req.params.roomCode);
    const metrics = await getSessionMetrics(session.roomCode);
    const joinUrl = `${resolvePublicClientUrl(req)}/join/${session.roomCode}`;

    res.json({
      session,
      metrics,
      joinUrl,
    });
  } catch (err) {
    next(err);
  }
});

// Update session settings (host only)
sessionsRouter.patch('/:roomCode/settings', requireHostAuth, async (req, res, next) => {
  try {
    const patch = updateSettingsSchema.parse(req.body ?? {});
    const updated = await updateSessionSettings(String(req.params.roomCode), patch);

    emitPublicRoomEvent(updated.roomCode, 'session:updated', updated);
    await emitUpdatedMetrics(updated.roomCode);

    res.json({ session: updated });
  } catch (err) {
    next(err);
  }
});

// End live session (host only)
sessionsRouter.post('/:roomCode/end', requireHostAuth, async (req, res, next) => {
  try {
    const updated = await endSession(String(req.params.roomCode));
    emitPublicRoomEvent(updated.roomCode, 'session:ended', updated);
    res.json({ session: updated });
  } catch (err) {
    next(err);
  }
});

// Live metrics endpoint
sessionsRouter.get('/:roomCode/metrics', async (req, res, next) => {
  try {
    const metrics = await getSessionMetrics(req.params.roomCode);
    res.json({ metrics });
  } catch (err) {
    next(err);
  }
});

// Export questions, upvotes, and poll results as CSV or JSON (host only)
sessionsRouter.get('/:roomCode/export', requireHostAuth, async (req, res, next) => {
  try {
    const formatParam = req.query.format === 'csv' ? 'csv' : 'json';
    const exported = await buildSessionExport(String(req.params.roomCode), formatParam);

    res.setHeader('Content-Type', exported.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    res.send(exported.body);
  } catch (err) {
    next(err);
  }
});
