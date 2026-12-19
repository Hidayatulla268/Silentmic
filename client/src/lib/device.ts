const DEVICE_ID_KEY = 'silentmic_device_uuid_v1';
const STUDENT_NAME_KEY = 'silentmic_student_name_v1';
const HOST_TOKEN_PREFIX = 'silentmic_host_token_';

function fallbackUuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing && existing.length >= 16) {
      return existing;
    }
    const created =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : fallbackUuid();
    localStorage.setItem(DEVICE_ID_KEY, created);
    return created;
  } catch {
    return fallbackUuid();
  }
}

export function getSavedStudentName(): string {
  try {
    return localStorage.getItem(STUDENT_NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveStudentName(name: string): void {
  try {
    localStorage.setItem(STUDENT_NAME_KEY, name);
  } catch {
    // ignore storage quota errors
  }
}

export function saveHostToken(roomCode: string, token: string): void {
  try {
    localStorage.setItem(`${HOST_TOKEN_PREFIX}${roomCode.toUpperCase()}`, token);
    localStorage.setItem('silentmic_last_room', roomCode.toUpperCase());
  } catch {
    // ignore
  }
}

export function getHostToken(roomCode: string): string | null {
  try {
    return localStorage.getItem(`${HOST_TOKEN_PREFIX}${roomCode.toUpperCase()}`);
  } catch {
    return null;
  }
}

export function getLastHostedRoom(): string | null {
  try {
    return localStorage.getItem('silentmic_last_room');
  } catch {
    return null;
  }
}

export function clearLastHostedRoom(): void {
  try {
    localStorage.removeItem('silentmic_last_room');
  } catch {
    // ignore
  }
}
