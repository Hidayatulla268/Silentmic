import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { LiveMetrics, Poll, Question, Session } from '../types';
import { getHostToken, getOrCreateDeviceId } from './device';

const SOCKET_BASE =
  (import.meta.env.VITE_SOCKET_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'offline';

interface UseRoomSocketOptions {
  roomCode?: string;
  role: 'host' | 'stage' | 'student';
  onSessionUpdated?: (session: Session) => void;
  onSessionEnded?: (session: Session) => void;
  onMetricsUpdated?: (metrics: LiveMetrics) => void;
  onQuestionCreated?: (question: Question) => void;
  onQuestionPending?: (question: Question) => void;
  onQuestionUpdated?: (question: Question) => void;
  onQuestionModerated?: (question: Question) => void;
  onPollLaunched?: (poll: Poll) => void;
  onPollUpdated?: (poll: Poll) => void;
  onPollClosed?: (poll: Poll) => void;
  onSyncTick?: () => Promise<void> | void;
}

export function useRoomSocket(options: UseRoomSocketOptions) {
  const [connectionState, setConnectionState] = useState<ConnectionState>('connecting');
  const handlersRef = useRef(options);
  handlersRef.current = options;

  useEffect(() => {
    if (!options.roomCode) return;

    const normalized = options.roomCode.toUpperCase();
    const namespaceUrl = `${SOCKET_BASE}/room:${normalized}`;
    const hostToken = options.role === 'host' ? getHostToken(normalized) : null;

    let disposed = false;
    let pollTimer: number | null = null;
    let fallbackActive = false;
    let connectFailures = 0;

    setConnectionState('connecting');

    const socket: Socket = io(namespaceUrl, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 2,
      reconnectionDelay: 800,
      reconnectionDelayMax: 1500,
      timeout: 4000,
      auth: {
        role: options.role,
        deviceId: getOrCreateDeviceId(),
        ...(hostToken ? { hostToken } : {}),
      },
    });

    const startPollingFallback = () => {
      if (disposed || fallbackActive) return;
      fallbackActive = true;
      socket.disconnect();
      setConnectionState(navigator.onLine ? 'connected' : 'offline');

      const runTick = async () => {
        if (disposed || !navigator.onLine) {
          if (!disposed && !navigator.onLine) setConnectionState('offline');
          return;
        }
        if (document.visibilityState === 'hidden') return;
        try {
          await handlersRef.current.onSyncTick?.();
          if (!disposed) setConnectionState('connected');
        } catch {
          if (!disposed) setConnectionState(navigator.onLine ? 'reconnecting' : 'offline');
        }
      };

      pollTimer = window.setInterval(() => {
        void runTick();
      }, 3000);
    };

    socket.on('connect', () => {
      if (disposed) return;
      connectFailures = 0;
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
      fallbackActive = false;
      setConnectionState('connected');
    });

    socket.on('connect_error', () => {
      if (disposed || fallbackActive) return;
      connectFailures += 1;
      if (connectFailures >= 2) {
        startPollingFallback();
      }
    });

    socket.on('disconnect', () => {
      if (disposed || fallbackActive) return;
      setConnectionState(navigator.onLine ? 'reconnecting' : 'offline');
    });

    socket.io.on('reconnect_attempt', () => {
      if (!disposed && !fallbackActive) setConnectionState('reconnecting');
    });
    socket.io.on('reconnect_failed', () => {
      if (!disposed) startPollingFallback();
    });
    socket.io.on('reconnect', () => {
      if (!disposed) setConnectionState('connected');
    });

    socket.on('session:updated', (data: Session) => handlersRef.current.onSessionUpdated?.(data));
    socket.on('session:ended', (data: Session) => handlersRef.current.onSessionEnded?.(data));
    socket.on('metrics:updated', (data: LiveMetrics) => handlersRef.current.onMetricsUpdated?.(data));
    socket.on('question:created', (data: Question) => handlersRef.current.onQuestionCreated?.(data));
    socket.on('question:pending', (data: Question) => handlersRef.current.onQuestionPending?.(data));
    socket.on('question:updated', (data: Question) => handlersRef.current.onQuestionUpdated?.(data));
    socket.on('question:moderated', (data: Question) =>
      handlersRef.current.onQuestionModerated?.(data),
    );
    socket.on('poll:launched', (data: Poll) => handlersRef.current.onPollLaunched?.(data));
    socket.on('poll:updated', (data: Poll) => handlersRef.current.onPollUpdated?.(data));
    socket.on('poll:closed', (data: Poll) => handlersRef.current.onPollClosed?.(data));

    const handleOffline = () => setConnectionState('offline');
    const handleOnline = () => {
      setConnectionState(fallbackActive ? 'connected' : 'reconnecting');
      if (fallbackActive) {
        void handlersRef.current.onSyncTick?.();
      }
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    return () => {
      disposed = true;
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
      }
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      socket.disconnect();
    };
  }, [options.roomCode, options.role]);

  return { connectionState };
}
