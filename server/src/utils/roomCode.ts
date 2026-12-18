import crypto from 'node:crypto';

const PREFIXES = ['MIC', 'VVIT', 'HALL', 'CONF', 'TALK', 'MEET', 'LIVE', 'AUDI'];

export function generateRoomCode(preferredPrefix?: string): string {
  const cleanPrefix = preferredPrefix
    ? preferredPrefix.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5)
    : '';
  const prefix = cleanPrefix.length >= 2 ? cleanPrefix : PREFIXES[crypto.randomInt(PREFIXES.length)];
  const num = crypto.randomInt(100, 999);
  return `${prefix}-${num}`;
}

export function normalizeRoomCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}
