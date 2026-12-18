import type {
  LiveMetrics,
  Poll,
  PollType,
  Question,
  QuestionSort,
  QuestionStatus,
  Session,
  SessionSettings,
} from '../types';
import { getHostToken, getOrCreateDeviceId } from './device';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';

/**
 * Fires a lightweight /ping request when the app loads to pre-warm
 * serverless/free-tier backends (e.g. Render) before user actions.
 */
export function warmBackend(): void {
  fetch(`${API_BASE}/ping`, { method: 'GET', mode: 'cors', keepalive: true }).catch(() => {
    // Best-effort pre-warm; ignore offline/transient errors
  });
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(
  path: string,
  options: RequestInit & { roomCodeForAuth?: string } = {},
): Promise<T> {
  const { roomCodeForAuth, headers, ...rest } = options;
  const reqHeaders = new Headers(headers);
  reqHeaders.set('Content-Type', 'application/json');
  reqHeaders.set('X-Device-Id', getOrCreateDeviceId());

  if (roomCodeForAuth) {
    const token = getHostToken(roomCodeForAuth);
    if (token) {
      reqHeaders.set('Authorization', `Bearer ${token}`);
    }
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...rest,
    headers: reqHeaders,
  });

  if (!res.ok) {
    const contentType = res.headers.get('content-type') ?? '';
    let payload: { error?: string; message?: string; details?: Record<string, unknown> } = {};
    if (contentType.includes('application/json')) {
      try {
        payload = await res.json();
      } catch {
        // invalid JSON
      }
    } else {
      const text = await res.text().catch(() => '');
      if (text.trim().startsWith('<')) {
        payload = {
          error: 'API_ROUTING_ERROR',
          message: `Backend returned HTML (${res.status}) instead of JSON. Check server deployment or API URL.`,
        };
      }
    }
    throw new ApiError(
      res.status,
      payload.error ?? 'REQUEST_FAILED',
      payload.message ?? `Request failed (${res.status})`,
      payload.details,
    );
  }

  const okContentType = res.headers.get('content-type') ?? '';
  if (!okContentType.includes('application/json')) {
    throw new ApiError(
      502,
      'API_ROUTING_ERROR',
      'API route returned HTML instead of JSON. Ensure the server service is deployed.',
    );
  }

  return res.json() as Promise<T>;
}

export async function createOrResumeSession(payload: {
  meetingId?: string;
  title?: string;
  preferredPrefix?: string;
  settings?: Partial<SessionSettings>;
}) {
  return request<{
    session: Session;
    hostToken: string;
    resumed: boolean;
    joinUrl: string;
  }>('/api/sessions/meet', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchSession(roomCode: string) {
  return request<{
    session: Session;
    metrics: LiveMetrics;
    joinUrl: string;
  }>(`/api/sessions/${encodeURIComponent(roomCode)}`);
}

export async function updateSessionSettings(
  roomCode: string,
  patch: Partial<SessionSettings> & { title?: string },
) {
  return request<{ session: Session }>(
    `/api/sessions/${encodeURIComponent(roomCode)}/settings`,
    {
      method: 'PATCH',
      roomCodeForAuth: roomCode,
      body: JSON.stringify(patch),
    },
  );
}

export async function endSession(roomCode: string) {
  return request<{ session: Session }>(
    `/api/sessions/${encodeURIComponent(roomCode)}/end`,
    {
      method: 'POST',
      roomCodeForAuth: roomCode,
    },
  );
}

export async function fetchQuestions(params: {
  roomCode: string;
  status?: QuestionStatus | 'all';
  sort?: QuestionSort;
  asHost?: boolean;
}) {
  const qs = new URLSearchParams();
  if (params.status) qs.set('status', params.status);
  if (params.sort) qs.set('sort', params.sort);
  return request<{ questions: Question[] }>(
    `/api/sessions/${encodeURIComponent(params.roomCode)}/questions?${qs.toString()}`,
    {
      roomCodeForAuth: params.asHost ? params.roomCode : undefined,
    },
  );
}

export async function submitQuestion(params: {
  roomCode: string;
  content: string;
  authorName?: string;
  isAnonymous: boolean;
}) {
  return request<{ question: Question }>(
    `/api/sessions/${encodeURIComponent(params.roomCode)}/questions`,
    {
      method: 'POST',
      body: JSON.stringify({
        content: params.content,
        authorName: params.authorName,
        isAnonymous: params.isAnonymous,
        deviceId: getOrCreateDeviceId(),
      }),
    },
  );
}

export async function toggleUpvote(questionId: string) {
  return request<{ question: Question; hasUpvoted: boolean }>(
    `/api/questions/${encodeURIComponent(questionId)}/upvote`,
    {
      method: 'POST',
      body: JSON.stringify({
        deviceId: getOrCreateDeviceId(),
      }),
    },
  );
}

export async function moderateQuestion(params: {
  roomCode: string;
  questionId: string;
  status?: QuestionStatus;
  isPinned?: boolean;
}) {
  return request<{ question: Question }>(
    `/api/sessions/${encodeURIComponent(params.roomCode)}/questions/${encodeURIComponent(
      params.questionId,
    )}/moderate`,
    {
      method: 'PATCH',
      roomCodeForAuth: params.roomCode,
      body: JSON.stringify({
        status: params.status,
        isPinned: params.isPinned,
      }),
    },
  );
}

export async function fetchPolls(roomCode: string) {
  return request<{ polls: Poll[] }>(
    `/api/sessions/${encodeURIComponent(roomCode)}/polls`,
  );
}

export async function createPoll(params: {
  roomCode: string;
  type: PollType;
  question: string;
  options?: string[];
}) {
  return request<{ poll: Poll }>(
    `/api/sessions/${encodeURIComponent(params.roomCode)}/polls`,
    {
      method: 'POST',
      roomCodeForAuth: params.roomCode,
      body: JSON.stringify({
        type: params.type,
        question: params.question,
        options: params.options,
      }),
    },
  );
}

export async function respondToPoll(params: {
  pollId: string;
  optionIndex?: number;
  textAnswer?: string;
  authorName?: string;
  isAnonymous: boolean;
}) {
  return request<{ poll: Poll }>(`/api/polls/${encodeURIComponent(params.pollId)}/respond`, {
    method: 'POST',
    body: JSON.stringify({
      deviceId: getOrCreateDeviceId(),
      optionIndex: params.optionIndex,
      textAnswer: params.textAnswer,
      authorName: params.authorName,
      isAnonymous: params.isAnonymous,
    }),
  });
}

export async function closePoll(roomCode: string, pollId: string) {
  return request<{ poll: Poll }>(
    `/api/sessions/${encodeURIComponent(roomCode)}/polls/${encodeURIComponent(pollId)}/close`,
    {
      method: 'POST',
      roomCodeForAuth: roomCode,
    },
  );
}

export async function downloadSessionExport(roomCode: string, format: 'csv' | 'json') {
  const token = getHostToken(roomCode);
  const res = await fetch(
    `${API_BASE}/api/sessions/${encodeURIComponent(roomCode)}/export?format=${format}`,
    {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    },
  );
  if (!res.ok) {
    throw new Error(`Export failed (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `silentmic-${roomCode.toLowerCase()}-export.${format}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
