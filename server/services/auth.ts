import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { PublicUser } from '../types.ts';

// Keep JWT secret strictly in server memory fallback if env var is absent (never hardcoded).
const JWT_SECRET = process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16
  ? process.env.JWT_SECRET.trim()
  : crypto.randomBytes(32).toString('hex');

const JWT_EXPIRY = '24h';

export interface AuthTokenPayload {
  sub: string;
  email: string;
  is_eval?: boolean;
  iat?: number;
  exp?: number;
}

export function signToken(user: Pick<PublicUser, 'id' | 'email' | 'is_eval'>): string {
  const payload: AuthTokenPayload = {
    sub: user.id,
    email: user.email,
    is_eval: Boolean(user.is_eval),
  };
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRY, algorithm: 'HS256' });
}

export function verifyToken(token: string): AuthTokenPayload {
  const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
  if (typeof decoded === 'string' || !decoded.sub) {
    throw new Error('Invalid token payload');
  }
  return decoded as AuthTokenPayload;
}

export function extractBearerToken(headerValue: string | undefined): string | null {
  if (!headerValue || typeof headerValue !== 'string') return null;
  const parts = headerValue.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer' || !parts[1]) return null;
  return parts[1];
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, hex] = storedHash.split(':');
  if (!salt || !hex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(hex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export interface AuthenticatedRequest extends Request {
  auth?: AuthTokenPayload;
  rawToken?: string;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Provide Authorization: Bearer <token>.' });
    return;
  }
  try {
    const payload = verifyToken(token);
    req.auth = payload;
    req.rawToken = token;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired bearer token.' });
  }
}
