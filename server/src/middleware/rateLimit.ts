import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

export const globalApiLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_MAX_REQUESTS,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'RATE_LIMITED',
    message: 'Too many requests from this network. Please slow down briefly.',
  },
});

/**
 * Stricter limiter for student question & poll submission endpoints.
 * Combines IP + optional X-Device-Id header so shared college NAT/Wi-Fi
 * doesn't unfairly block different students while still stopping single-device floods.
 */
export const submissionLimiter = rateLimit({
  windowMs: 60_000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const deviceId = typeof req.headers['x-device-id'] === 'string' ? req.headers['x-device-id'] : '';
    const ip = req.ip ?? 'unknown';
    return deviceId ? `${ip}:${deviceId.slice(0, 64)}` : ip;
  },
  message: {
    error: 'SUBMISSION_RATE_LIMITED',
    message: 'You are submitting too fast. Please wait a few seconds before trying again.',
  },
});

/**
 * In-memory per-device socket action throttle to prevent Socket.IO event flooding.
 */
const socketActionBuckets = new Map<string, number[]>();

export function allowSocketEvent(key: string, maxEvents = 15, windowMs = 10_000): boolean {
  const now = Date.now();
  const timestamps = socketActionBuckets.get(key) ?? [];
  const fresh = timestamps.filter((t) => now - t < windowMs);
  if (fresh.length >= maxEvents) {
    socketActionBuckets.set(key, fresh);
    return false;
  }
  fresh.push(now);
  socketActionBuckets.set(key, fresh);
  return true;
}
