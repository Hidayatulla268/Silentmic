import { describe, expect, it } from 'vitest';
import { isOriginAllowed } from '../src/config/env.js';
import { allowSocketEvent } from '../src/middleware/rateLimit.js';
import { hashDeviceId, signHostToken, verifyHostToken } from '../src/utils/auth.js';
import { generateRoomCode, normalizeRoomCode } from '../src/utils/roomCode.js';
import { checkContentSafety, escapeCsvCell, sanitizeText } from '../src/utils/sanitize.js';

describe('Sanitization & Safety Filter', () => {
  it('strips HTML tags and escapes dangerous characters', () => {
    const raw = '  <script>alert("xss")</script> How does <b>Redis</b> scale?  ';
    const clean = sanitizeText(raw);
    expect(clean).not.toContain('<script>');
    expect(clean).toBe('alert(&quot;xss&quot;) How does Redis scale?');
  });

  it('escapes CSV formula injection characters', () => {
    expect(escapeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
    expect(escapeCsvCell('Normal text')).toBe('"Normal text"');
  });

  it('flags profanity and external spam links for moderation', () => {
    expect(checkContentSafety('Great talk! What about sharding?').flagged).toBe(false);
    expect(checkContentSafety('Check out https://spam.example.com now').flagged).toBe(true);
    expect(checkContentSafety('aaaaaaaaaaaaaaa').flagged).toBe(true);
  });
});

describe('Auth & Room Codes', () => {
  it('signs and verifies host JWT tokens scoped to roomCode', () => {
    const token = signHostToken('session-123', 'vvit-402');
    const payload = verifyHostToken(token);
    expect(payload.role).toBe('host');
    expect(payload.sessionId).toBe('session-123');
    expect(payload.roomCode).toBe('VVIT-402');
  });

  it('hashes device IDs deterministically without exposing raw UUID', () => {
    const h1 = hashDeviceId('device-abc-123');
    const h2 = hashDeviceId('device-abc-123');
    expect(h1).toBe(h2);
    expect(h1).not.toContain('device-abc-123');
    expect(h1.length).toBe(48);
  });

  it('generates and normalizes room codes cleanly', () => {
    const code = generateRoomCode('vvit');
    expect(code).toMatch(/^VVIT-\d{3}$/);
    expect(normalizeRoomCode(' vvit-402! ')).toBe('VVIT-402');
  });

  it('throttles excessive socket events per key', () => {
    const key = `test-${Date.now()}`;
    expect(allowSocketEvent(key, 3, 5000)).toBe(true);
    expect(allowSocketEvent(key, 3, 5000)).toBe(true);
    expect(allowSocketEvent(key, 3, 5000)).toBe(true);
    expect(allowSocketEvent(key, 3, 5000)).toBe(false);
  });

  it('allows Google Meet origins for iframe & CORS communication', () => {
    expect(isOriginAllowed('https://meet.google.com')).toBe(true);
    expect(isOriginAllowed('https://evil.example.com')).toBe(false);
  });
});
