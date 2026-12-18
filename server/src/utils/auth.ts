import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export interface HostTokenPayload {
  role: 'host';
  sessionId: string;
  roomCode: string;
  iat?: number;
  exp?: number;
}

export function signHostToken(sessionId: string, roomCode: string): string {
  return jwt.sign(
    {
      role: 'host',
      sessionId,
      roomCode: roomCode.toUpperCase(),
    } satisfies HostTokenPayload,
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] },
  );
}

export function verifyHostToken(token: string): HostTokenPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET);
  if (
    typeof decoded !== 'object' ||
    decoded === null ||
    decoded.role !== 'host' ||
    typeof decoded.sessionId !== 'string' ||
    typeof decoded.roomCode !== 'string'
  ) {
    throw new Error('Invalid host token payload');
  }
  return decoded as HostTokenPayload;
}

export function hashDeviceId(rawDeviceId: string): string {
  return crypto
    .createHash('sha256')
    .update(`${rawDeviceId}:${env.JWT_SECRET.slice(0, 8)}`)
    .digest('hex')
    .slice(0, 48);
}

export interface HostAuthenticatedRequest extends Request {
  hostAuth?: HostTokenPayload;
}

export function requireHostAuth(
  req: HostAuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Host authorization token is required for this action.',
    });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  try {
    const payload = verifyHostToken(token);
    const rawParam = req.params.roomCode;
    const paramRoomCode = (Array.isArray(rawParam) ? rawParam[0] : rawParam)?.toUpperCase();
    if (paramRoomCode && payload.roomCode !== paramRoomCode) {
      res.status(403).json({
        error: 'FORBIDDEN',
        message: 'Host token does not match the target room.',
      });
      return;
    }
    req.hostAuth = payload;
    next();
  } catch {
    res.status(401).json({
      error: 'INVALID_TOKEN',
      message: 'Host session token is invalid or expired.',
    });
  }
}
