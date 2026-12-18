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

    setConnectionState('connecting');

    const socket: Socket = io(namespaceUrl, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 6000,
      auth: {
        role: options.role,
        deviceId: getOrCreateDeviceId(),
        ...(hostToken ? { hostToken } : {}),
      },
    });

    socket.on('connect', () => setConnectionState('connected'));
    socket.on('disconnect', () => {
      setConnectionState(navigator.onLine ? 'reconnecting' : 'offline');
    });
    socket.io.on('reconnect_attempt', () => setConnectionState('reconnecting'));
    socket.io.on('reconnect', () => setConnectionState('connected'));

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
    const handleOnline = () => setConnectionState('reconnecting');
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      socket.disconnect();
    };
  }, [options.roomCode, options.role]);

  return { connectionState };
}
