const HTML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '`': '&#96;',
};

/**
 * Normalizes whitespace, strips control characters and HTML tags/entities
 * to prevent XSS when content is rendered or exported.
 */
export function sanitizeText(input: string, maxLength = 500): string {
  const withoutControl = input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const escaped = withoutControl.replace(/[&<>"'`]/g, (ch) => HTML_ENTITIES[ch] ?? ch);
  return escaped.slice(0, maxLength);
}

/**
 * Escapes text for safe CSV cell export (mitigates CSV formula injection too).
 */
export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

/**
 * Configurable keyword/profanity list for auditorium moderation safety.
 * Flagged messages are routed to `pending` even if manual moderation is off.
 */
const DEFAULT_BLOCKED_PATTERNS: RegExp[] = [
  /\b(fuck|fucking|shit|bitch|asshole|bastard|dickhead|motherfucker|slut|whore)\b/i,
  /\b(nigger|faggot|retard|kys|kill yourself)\b/i,
  /\b(https?:\/\/\S+|bit\.ly\/\S+|t\.me\/\S+)\b/i, // spam link detection
];

export interface ProfanityCheckResult {
  flagged: boolean;
  reason: string | null;
}

export function checkContentSafety(text: string): ProfanityCheckResult {
  for (const pattern of DEFAULT_BLOCKED_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      const isUrl = /^https?:\/\/|bit\.ly|t\.me/i.test(match[0]);
      return {
        flagged: true,
        reason: isUrl ? 'Contains external link (auto-held for review)' : 'Flagged by safety filter',
      };
    }
  }

  // Flag excessive shouting / spam repetition (e.g. 12+ identical consecutive chars)
  if (/(.)\1{11,}/.test(text)) {
    return {
      flagged: true,
      reason: 'Repeated character spam detected',
    };
  }

  return { flagged: false, reason: null };
}
