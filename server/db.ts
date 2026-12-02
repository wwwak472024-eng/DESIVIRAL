import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof import('web-push');

export interface PremiumGroupConfig {
  name: string;
  imageUrl: string;
  inviteLink: string;
  pricePkr: number;
  durationDays: number;
  isDown: boolean;
  pausedAt: number | null;
  easypaisaName: string;
  easypaisaNumber: string;
  linkUpdatedAt: number;
}

export interface DemoGroupConfig {
  name: string;
  imageUrl: string;
  inviteLink: string;
}

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export interface AdminCredentialConfig {
  passwordHash: string;
  salt: string;
  claimedAt: number;
}

export type PaymentStatus = 'pending' | 'approved' | 'rejected';
export type MembershipStatus = 'pending' | 'active' | 'paused' | 'expired' | 'revoked' | 'rejected';

export interface MembershipRow {
  id: number;
  token: string;
  customerName: string;
  whatsappNumber: string;
  recoveryEmail: string | null;
  recoveryPinHash: string | null;
  screenshotFile: string;
  paymentStatus: PaymentStatus;
  rejectionReason: string | null;
  membershipStatus: MembershipStatus;
  startedAt: number | null;
  expiresAt: number | null;
  pausedRemainingMs: number | null;
  totalExtendedMs: number;
  expiryWarningSentAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface PostRow {
  id: number;
  title: string;
  body: string;
  type: 'video' | 'tutorial' | 'image' | 'text';
  mediaUrl: string | null;
  status: 'published' | 'scheduled';
  scheduledAt: number | null;
  publishedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const SCREENSHOTS_DIR = path.join(UPLOADS_DIR, 'screenshots');
export const MEDIA_DIR = path.join(UPLOADS_DIR, 'media');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
fs.mkdirSync(MEDIA_DIR, { recursive: true });

export const db = new Database(path.join(DATA_DIR, 'limecircle.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updatedAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS memberships (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token TEXT NOT NULL UNIQUE,
    customerName TEXT NOT NULL,
    whatsappNumber TEXT NOT NULL,
    recoveryEmail TEXT,
    recoveryPinHash TEXT,
    screenshotFile TEXT NOT NULL,
    paymentStatus TEXT NOT NULL DEFAULT 'pending',
    rejectionReason TEXT,
    membershipStatus TEXT NOT NULL DEFAULT 'pending',
    startedAt INTEGER,
    expiresAt INTEGER,
    pausedRemainingMs INTEGER,
    totalExtendedMs INTEGER NOT NULL DEFAULT 0,
    expiryWarningSentAt INTEGER,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_memberships_token ON memberships(token);
  CREATE INDEX IF NOT EXISTS idx_memberships_status ON memberships(membershipStatus);
  CREATE INDEX IF NOT EXISTS idx_memberships_whatsapp ON memberships(whatsappNumber);

  CREATE TABLE IF NOT EXISTS membership_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    membershipId INTEGER NOT NULL,
    eventType TEXT NOT NULL,
    deltaMs INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    FOREIGN KEY (membershipId) REFERENCES memberships(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS downtime_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pausedAt INTEGER NOT NULL,
    resumedAt INTEGER,
    durationMs INTEGER,
    affectedCount INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'text',
    mediaUrl TEXT,
    status TEXT NOT NULL DEFAULT 'published',
    scheduledAt INTEGER,
    publishedAt INTEGER,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    endpoint TEXT NOT NULL UNIQUE,
    keysJson TEXT NOT NULL,
    membershipToken TEXT,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    targetToken TEXT,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    url TEXT NOT NULL DEFAULT '/',
    type TEXT NOT NULL DEFAULT 'info',
    createdAt INTEGER NOT NULL
  );
`);

export function getSetting<T>(key: string): T | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return null;
  }
}

export function setSetting<T>(key: string, value: T): void {
  const now = Date.now();
  db.prepare(`
    INSERT INTO settings (key, value, updatedAt)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt
  `).run(key, JSON.stringify(value), now);
}

function seedDefaults() {
  const now = Date.now();

  if (!getSetting<PremiumGroupConfig>('premium_group')) {
    setSetting<PremiumGroupConfig>('premium_group', {
      name: 'VIP Signals & Inner Circle',
      imageUrl: '/src/assets/images/group_premium_vip_1796209646071.jpg',
      inviteLink: 'https://chat.whatsapp.com/InviteLinkConfiguredByAdmin',
      pricePkr: 1000,
      durationDays: 30,
      isDown: false,
      pausedAt: null,
      easypaisaName: 'Muhammad Ali (Easypaisa)',
      easypaisaNumber: '0300-0000000',
      linkUpdatedAt: now,
    });
  }

  if (!getSetting<DemoGroupConfig>('demo_group')) {
    setSetting<DemoGroupConfig>('demo_group', {
      name: 'Free Demo Community',
      imageUrl: '/src/assets/images/group_free_demo_1796209647441.jpg',
      inviteLink: 'https://chat.whatsapp.com/FreeDemoCommunityLink',
    });
  }

  if (!getSetting<VapidConfig>('vapid_keys')) {
    const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
    const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
    const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@limecircle.app';
    if (envPublic && envPrivate) {
      setSetting<VapidConfig>('vapid_keys', { publicKey: envPublic, privateKey: envPrivate, subject });
    } else {
      const generated = webpush.generateVAPIDKeys();
      setSetting<VapidConfig>('vapid_keys', {
        publicKey: generated.publicKey,
        privateKey: generated.privateKey,
        subject,
      });
    }
  }

  const postCount = db.prepare('SELECT COUNT(*) as cnt FROM posts').get() as { cnt: number };
  if (postCount.cnt === 0) {
    db.prepare(`
      INSERT INTO posts (title, body, type, mediaUrl, status, scheduledAt, publishedAt, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'How to Enable Push Alerts & Save Your Pass Link',
      'After payment approval, tap Enable Alerts so you instantly receive your new WhatsApp link whenever the group link is refreshed. Bookmark your personal access link to open your pass on any device.',
      'tutorial',
      '/src/assets/images/tutorial_cover_guide_1796209647452.jpg',
      'published',
      null,
      now - 3600 * 1000,
      now - 3600 * 1000,
      now - 3600 * 1000
    );

    db.prepare(`
      INSERT INTO posts (title, body, type, mediaUrl, status, scheduledAt, publishedAt, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'Weekly Strategy Breakdown & Q&A Session',
      'Live market review and member Q&A walkthrough scheduled for active VIP members.',
      'text',
      null,
      'scheduled',
      now + 48 * 3600 * 1000,
      null,
      now,
      now
    );
  }
}

seedDefaults();

export function getPremiumGroup(): PremiumGroupConfig {
  return getSetting<PremiumGroupConfig>('premium_group')!;
}

export function getDemoGroup(): DemoGroupConfig {
  return getSetting<DemoGroupConfig>('demo_group')!;
}

export function generateSecureToken(): string {
  return crypto.randomBytes(24).toString('hex');
}
