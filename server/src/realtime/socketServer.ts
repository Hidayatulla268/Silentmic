import type { Server as HttpServer } from 'node:http';
import { createAdapter } from '@socket.io/redis-adapter';
import { Redis } from 'ioredis';
import { Server, type Namespace, type Socket } from 'socket.io';
import { env, isOriginAllowed } from '../config/env.js';
import { allowSocketEvent } from '../middleware/rateLimit.js';
import { getSessionMetrics, setRoomConnectedCount } from '../services/sessionService.js';
import { verifyHostToken } from '../utils/auth.js';
import { normalizeRoomCode } from '../utils/roomCode.js';

let ioInstance: Server | null = null;
let redisPubClient: Redis | null = null;
let redisSubClient: Redis | null = null;
let redisConnected = false;

export interface RoomSocketData {
  roomCode: string;
  role: 'host' | 'stage' | 'student';
  isHost: boolean;
  deviceId?: string;
}

function extractRoomCodeFromNamespace(nspName: string): string {
  // Supports `/room:VVIT-402`
  const raw = nspName.replace(/^\/room:/i, '');
  return normalizeRoomCode(raw);
}

function countStudentsInNamespace(nsp: Namespace): number {
  let count = 0;
  for (const socket of nsp.sockets.values()) {
    const data = socket.data as Partial<RoomSocketData>;
    if (data.role === 'student') {
      count += 1;
    }
  }
  return count;
}

export async function initSocketServer(httpServer: HttpServer): Promise<Server> {
  const io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (isOriginAllowed(origin)) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by Socket.IO CORS`));
      },
      credentials: true,
    },
    transports: ['websocket', 'polling'],
    pingInterval: 25_000,
    pingTimeout: 20_000,
  });

  if (env.REDIS_URL) {
    try {
      redisPubClient = new Redis(env.REDIS_URL, {
        maxRetriesPerRequest: 3,
        lazyConnect: true,
      });
      redisSubClient = redisPubClient.duplicate();

      await Promise.all([redisPubClient.connect(), redisSubClient.connect()]);
      io.adapter(createAdapter(redisPubClient, redisSubClient));
      redisConnected = true;
      console.log('🔌 Socket.IO Redis adapter enabled for horizontal scaling.');
    } catch (err) {
      console.warn('⚠️ Failed to connect Redis adapter, falling back to in-memory adapter:', err);
      redisConnected = false;
    }
  } else {
    console.log('🔌 Socket.IO running with in-memory adapter (set REDIS_URL to scale horizontally).');
  }

  // Room-scoped dynamic namespaces: `/room:{roomCode}`
  const roomNamespacePattern = /^\/room:[A-Za-z0-9-]+$/;
  const roomNsp = io.of(roomNamespacePattern);

  roomNsp.use((socket, next) => {
    const roomCode = extractRoomCodeFromNamespace(socket.nsp.name);
    if (!roomCode) {
      return next(new Error('INVALID_ROOM_CODE'));
    }

    const auth = (socket.handshake.auth ?? {}) as {
      role?: string;
      hostToken?: string;
      deviceId?: string;
    };

    const requestedRole = auth.role === 'host' || auth.role === 'stage' ? auth.role : 'student';
    let isHost = false;

    if (auth.hostToken) {
      try {
        const payload = verifyHostToken(auth.hostToken);
        if (payload.roomCode === roomCode) {
          isHost = true;
        }
      } catch {
        if (requestedRole === 'host') {
          return next(new Error('INVALID_HOST_TOKEN'));
        }
      }
    } else if (requestedRole === 'host') {
      return next(new Error('HOST_TOKEN_REQUIRED'));
    }

    const data: RoomSocketData = {
      roomCode,
      role: requestedRole,
      isHost,
      deviceId: typeof auth.deviceId === 'string' ? auth.deviceId.slice(0, 128) : undefined,
    };
    socket.data = data;
    next();
  });

  roomNsp.on('connection', async (socket: Socket) => {
    const data = socket.data as RoomSocketData;
    const { roomCode, isHost, deviceId } = data;
    const nsp = socket.nsp;

    socket.join(`public:${roomCode}`);
    if (isHost) {
      socket.join(`host:${roomCode}`);
    }

    const studentCount = countStudentsInNamespace(nsp);
    setRoomConnectedCount(roomCode, studentCount);

    // Broadcast updated metrics asynchronously
    getSessionMetrics(roomCode)
      .then((metrics) => {
        nsp.to(`public:${roomCode}`).emit('metrics:updated', metrics);
      })
      .catch(() => {
        // Session may not exist yet in DB if client connected early
      });

    socket.on('ping:client', () => {
      const rateKey = `ping:${roomCode}:${deviceId || socket.id}`;
      if (!allowSocketEvent(rateKey, 20, 10_000)) {
        socket.emit('rate:limited', { message: 'Too many socket events. Slow down.' });
        return;
      }
      socket.emit('pong:server', { ts: Date.now() });
    });

    socket.on('disconnect', () => {
      const updatedCount = countStudentsInNamespace(nsp);
      setRoomConnectedCount(roomCode, updatedCount);
      getSessionMetrics(roomCode)
        .then((metrics) => {
          nsp.to(`public:${roomCode}`).emit('metrics:updated', metrics);
        })
        .catch(() => {});
    });
  });

  ioInstance = io;
  return io;
}

export function getSocketServer(): Server | null {
  return ioInstance;
}

export function isRedisHealthy(): boolean | null {
  if (!env.REDIS_URL) return null; // Not configured
  return redisConnected && redisPubClient?.status === 'ready';
}

export function emitPublicRoomEvent(roomCode: string, event: string, payload: unknown): void {
  if (!ioInstance) return;
  const code = normalizeRoomCode(roomCode);
  const nsp = ioInstance.of(`/room:${code}`);
  nsp.to(`public:${code}`).emit(event, payload);
}

export function emitHostRoomEvent(roomCode: string, event: string, payload: unknown): void {
  if (!ioInstance) return;
  const code = normalizeRoomCode(roomCode);
  const nsp = ioInstance.of(`/room:${code}`);
  nsp.to(`host:${code}`).emit(event, payload);
}

export async function emitUpdatedMetrics(roomCode: string): Promise<void> {
  if (!ioInstance) return;
  const code = normalizeRoomCode(roomCode);
  try {
    const metrics = await getSessionMetrics(code);
    emitPublicRoomEvent(code, 'metrics:updated', metrics);
  } catch {
    // ignore if session missing
  }
}

export async function closeSocketServer(): Promise<void> {
  if (ioInstance) {
    await ioInstance.close();
    ioInstance = null;
  }
  if (redisPubClient) {
    await redisPubClient.quit().catch(() => {});
    redisPubClient = null;
  }
  if (redisSubClient) {
    await redisSubClient.quit().catch(() => {});
    redisSubClient = null;
  }
}
