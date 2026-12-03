import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getSetting, setSetting, type AdminCredentialConfig, type UserRow } from './db.ts';

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.SESSION_SECRET?.trim() || EPHEMERAL_SESSION_SECRET;
}

export function isEnvPasswordConfigured(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim().length > 0);
}

export function isAdminClaimed(): boolean {
  return isEnvPasswordConfigured() || Boolean(getSetting<AdminCredentialConfig>('admin_auth'));
}

export function hashPassword(password: string, saltHex?: string): { hashHex: string; saltHex: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64);
  return { hashHex: derived.toString('hex'), saltHex: salt };
}

export function verifyPassword(password: string): boolean {
  const envPass = process.env.ADMIN_PASSWORD?.trim();
  if (envPass) {
    const a = Buffer.from(password, 'utf8');
    const b = Buffer.from(envPass, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  const stored = getSetting<AdminCredentialConfig>('admin_auth');
  if (!stored) return false;
  const { hashHex } = hashPassword(password, stored.salt);
  const a = Buffer.from(hashHex, 'hex');
  const b = Buffer.from(stored.passwordHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function claimAdminPassword(password: string): boolean {
  if (isAdminClaimed()) return false;
  const { hashHex, saltHex } = hashPassword(password);
  setSetting<AdminCredentialConfig>('admin_auth', {
    passwordHash: hashHex,
    salt: saltHex,
    claimedAt: Date.now(),
  });
  return true;
}

export function signAdminToken(): string {
  const payload = {
    role: 'admin',
    iat: Date.now(),
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifyAdminToken(token: string | undefined): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return false;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    if (parsed.role !== 'admin') return false;
    if (!parsed.exp || Date.now() > parsed.exp) return false;
    return true;
  } catch {
    return false;
  }
}

export function extractBearerToken(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const queryToken = typeof req.query.adminToken === 'string' ? req.query.adminToken : undefined;
  return queryToken;
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!verifyAdminToken(token)) {
    res.status(401).json({ error: 'Unauthorized: valid admin session required.' });
    return;
  }
  next();
}

export interface AuthedRequest extends Request {
  userId?: number;
}

export function hashUserPassword(password: string, saltHex?: string): { hashHex: string; saltHex: string } {
  return hashPassword(password, saltHex);
}

export function verifyUserPassword(user: UserRow, password: string): boolean {
  const { hashHex } = hashUserPassword(password, user.salt);
  const a = Buffer.from(hashHex, 'hex');
  const b = Buffer.from(user.passwordHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function signUserToken(userId: number): string {
  const payload = {
    role: 'user',
    uid: userId,
    iat: Date.now(),
    exp: Date.now() + 90 * 24 * 60 * 60 * 1000,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

/** Returns the account id behind a customer session token, or null. Admin tokens are rejected here. */
export function verifyUserToken(token: string | undefined): number | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(payloadB64).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      role?: string;
      uid?: number;
      exp?: number;
    };
    if (parsed.role !== 'user') return null;
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return typeof parsed.uid === 'number' ? parsed.uid : null;
  } catch {
    return null;
  }
}

export function requireUser(req: AuthedRequest, res: Response, next: NextFunction): void {
  const fromHeader = extractBearerToken(req);
  const userId = verifyUserToken(fromHeader);
  if (userId === null) {
    res.status(401).json({ error: 'Sign in with your phone number and password to continue.' });
    return;
  }
  req.userId = userId;
  next();
}
