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
  /** Bumped every time a new invite link is published; members are compared against it. */
  linkSeq: number;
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
export type MembershipStatus = 'pending' | 'awaiting' | 'active' | 'paused' | 'expired' | 'revoked' | 'rejected';

/** How long a member gets to open a freshly published link before the countdown restarts anyway. */
export const LINK_GRACE_MS = 48 * 60 * 60 * 1000;

export interface UserRow {
  id: number;
  phone: string;
  displayName: string | null;
  passwordHash: string;
  salt: string;
  walletPkr: number;
  createdAt: number;
  lastLoginAt: number | null;
}

export interface MembershipRow {
  id: number;
  token: string;
  userId: number | null;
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
  joinedAt: number | null;
  ackLinkSeq: number;
  graceEndsAt: number | null;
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

/** One portfolio item shown in the customer Gallery tab; `mediaUrls` holds the extra shots. */
export interface GalleryRow {
  id: number;
  title: string;
  caption: string | null;
  imageUrl: string;
  mediaUrls: string | null;
  active: number;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

/** `access` grants days on the WhatsApp pass; `pack` unlocks one mega link forever. */
export type PlanKind = 'access' | 'pack';

export interface PlanRow {
  id: number;
  kind: PlanKind;
  name: string;
  blurb: string | null;
  tag: string | null;
  valueDays: number | null;
  link: string | null;
  sizeGb: number | null;
  fileCount: number | null;
  description: string | null;
  imageUrl: string | null;
  imageUrls: string | null;
  pricePkr: number;
  active: number;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

export type DepositState = 'pending' | 'credited' | 'rejected';

export interface DepositRow {
  id: number;
  userId: number;
  channel: string;
  screenshotFile: string;
  amountPkr: number | null;
  state: DepositState;
  note: string | null;
  /** Transaction ID typed by the customer instead of a screenshot. */
  tid: string | null;
  groupPhone: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface WalletTxnRow {
  id: number;
  userId: number;
  kind: 'in' | 'out';
  label: string;
  amountPkr: number;
  balanceAfter: number;
  refType: string | null;
  refId: number | null;
  createdAt: number;
}

export interface UnlockRow {
  id: number;
  userId: number;
  planId: number;
  pricePaid: number;
  createdAt: number;
}

export interface DepositChannel {
  id: string;
  name: string;
  holder: string;
  number: string;
  /** Bonus (or discount) percentage the admin applies when crediting this channel. */
  bonusPct: number;
  instructions: string[];
  active: boolean;
}

export interface WalletConfig {
  currency: string;
  channels: DepositChannel[];
}

export const DEFAULT_DEPOSIT_CHANNELS: DepositChannel[] = [
  {
    id: 'easypaisa',
    name: 'Easypaisa',
    holder: 'Muhammad Ali',
    number: '0300-0000000',
    bonusPct: 2,
    instructions: ['Send it from your Easypaisa app, then add the proof below.'],
    active: true,
  },
  {
    id: 'jazzcash',
    name: 'JazzCash',
    holder: 'Muhammad Ali',
    number: '0345-0000000',
    bonusPct: -2,
    instructions: ['Send it from your JazzCash app, then add the proof below.'],
    active: true,
  },
  {
    id: 'bank',
    name: 'Bank / Raast',
    holder: 'Muhammad Ali',
    number: 'PK00XXXX0000000000000000',
    bonusPct: 0,
    instructions: ['Transfer to the account or Raast ID above, then add the proof below.'],
    active: true,
  },
];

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

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    phone TEXT NOT NULL UNIQUE,
    displayName TEXT,
    passwordHash TEXT NOT NULL,
    salt TEXT NOT NULL,
    walletPkr INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL,
    lastLoginAt INTEGER
  );

  CREATE INDEX IF NOT EXISTS idx_users_phone ON users(phone);

  CREATE TABLE IF NOT EXISTS memberships (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token TEXT NOT NULL UNIQUE,
    userId INTEGER REFERENCES users(id) ON DELETE SET NULL,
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
    joinedAt INTEGER,
    ackLinkSeq INTEGER NOT NULL DEFAULT 0,
    graceEndsAt INTEGER,
    totalExtendedMs INTEGER NOT NULL DEFAULT 0,
    expiryWarningSentAt INTEGER,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_memberships_token ON memberships(token);
  CREATE INDEX IF NOT EXISTS idx_memberships_status ON memberships(membershipStatus);
  CREATE INDEX IF NOT EXISTS idx_memberships_whatsapp ON memberships(whatsappNumber);
  CREATE INDEX IF NOT EXISTS idx_memberships_user ON memberships(userId);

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

  CREATE TABLE IF NOT EXISTS gallery_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    caption TEXT,
    imageUrl TEXT NOT NULL,
    mediaUrls TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    sortOrder INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_gallery_active ON gallery_items(active, sortOrder);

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

  CREATE TABLE IF NOT EXISTS plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL DEFAULT 'access',
    name TEXT NOT NULL,
    blurb TEXT,
    tag TEXT,
    valueDays INTEGER,
    link TEXT,
    sizeGb REAL,
    fileCount INTEGER,
    description TEXT,
    imageUrl TEXT,
    imageUrls TEXT,
    pricePkr INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    sortOrder INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_plans_active ON plans(active, sortOrder);

  CREATE TABLE IF NOT EXISTS deposits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    channel TEXT NOT NULL,
    screenshotFile TEXT NOT NULL,
    amountPkr INTEGER,
    state TEXT NOT NULL DEFAULT 'pending',
    note TEXT,
    tid TEXT,
    groupPhone TEXT,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_deposits_state ON deposits(state, id);
  CREATE INDEX IF NOT EXISTS idx_deposits_user ON deposits(userId, id);

  CREATE TABLE IF NOT EXISTS wallet_txns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    label TEXT NOT NULL,
    amountPkr INTEGER NOT NULL,
    balanceAfter INTEGER NOT NULL,
    refType TEXT,
    refId INTEGER,
    createdAt INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_wallet_txns_user ON wallet_txns(userId, id);

  CREATE TABLE IF NOT EXISTS unlocks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    planId INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
    pricePaid INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL,
    UNIQUE (userId, planId)
  );

  CREATE INDEX IF NOT EXISTS idx_unlocks_user ON unlocks(userId);
`);

function hasColumn(table: string, column: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return cols.some((c) => c.name === column);
}

function ensureColumn(table: string, column: string, ddl: string): void {
  if (!hasColumn(table, column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
}

// Databases created before accounts existed keep their rows and gain the new columns.
ensureColumn('memberships', 'userId', 'userId INTEGER REFERENCES users(id) ON DELETE SET NULL');
ensureColumn('memberships', 'joinedAt', 'joinedAt INTEGER');
ensureColumn('memberships', 'ackLinkSeq', 'ackLinkSeq INTEGER NOT NULL DEFAULT 0');
ensureColumn('memberships', 'graceEndsAt', 'graceEndsAt INTEGER');
ensureColumn('users', 'walletPkr', 'walletPkr INTEGER NOT NULL DEFAULT 0');
ensureColumn('plans', 'sizeGb', 'sizeGb REAL');
ensureColumn('plans', 'fileCount', 'fileCount INTEGER');
ensureColumn('plans', 'description', 'description TEXT');
ensureColumn('plans', 'imageUrl', 'imageUrl TEXT');
ensureColumn('plans', 'imageUrls', 'imageUrls TEXT');
ensureColumn('gallery_items', 'mediaUrls', 'mediaUrls TEXT');
ensureColumn('deposits', 'tid', 'tid TEXT');
ensureColumn('deposits', 'groupPhone', 'groupPhone TEXT');

export function normalizePhone(raw: string): string {
  const trimmed = raw.trim().replace(/[\s()\-.]/g, '');
  return /^\+\d{7,15}$/.test(trimmed) ? trimmed : '';
}

export function findUserByPhone(phone: string): UserRow | undefined {
  return db.prepare('SELECT * FROM users WHERE phone = ?').get(phone) as UserRow | undefined;
}

/** Customers type the number however they like — 0345…, 92345…, +92 345… — it must still land on one row. */
export function normalizeLoosePhone(raw: string): string {
  const strict = normalizePhone(raw);
  if (strict) return strict;
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0092')) return `+92${digits.slice(4)}`;
  if (digits.startsWith('92') && digits.length > 11) return `+92${digits.slice(2)}`;
  if (digits.startsWith('0') && digits.length === 11) return `+92${digits.slice(1)}`;
  return digits.length >= 7 && digits.length <= 15 ? `+${digits}` : '';
}

/**
 * A guest paying before signup gets a holder row: same wallet maths, no password yet.
 * Setting a password on that number later turns it into their account.
 */
export function findOrCreateDepositAccount(rawPhone: string): UserRow {
  const phone = normalizeLoosePhone(rawPhone);
  if (!phone) throw new Error('Enter a WhatsApp number with country code, e.g. 0345 1234567.');
  const existing = findUserByPhone(phone);
  if (existing) return existing;
  const now = Date.now();
  const info = db
    .prepare('INSERT INTO users (phone, displayName, passwordHash, salt, walletPkr, createdAt, lastLoginAt) VALUES (?, ?, ?, ?, 0, ?, NULL)')
    .run(phone, null, '', '', now);
  return db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid) as UserRow;
}

export function isUnclaimedAccount(user: UserRow): boolean {
  return user.passwordHash === '';
}

export function createUser(phone: string, passwordHash: string, salt: string, displayName: string | null): UserRow {
  const now = Date.now();
  const info = db
    .prepare('INSERT INTO users (phone, displayName, passwordHash, salt, createdAt, lastLoginAt) VALUES (?, ?, ?, ?, ?, ?)')
    .run(phone, displayName, passwordHash, salt, now, now);
  return db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid) as UserRow;
}

export function setUserPassword(userId: number, passwordHash: string, salt: string): void {
  db.prepare('UPDATE users SET passwordHash = ?, salt = ? WHERE id = ?').run(passwordHash, salt, userId);
}

export function touchUserLogin(userId: number): void {
  db.prepare('UPDATE users SET lastLoginAt = ? WHERE id = ?').run(Date.now(), userId);
}

export function getMembershipByUserId(userId: number): MembershipRow | undefined {
  return db
    .prepare('SELECT * FROM memberships WHERE userId = ? ORDER BY updatedAt DESC LIMIT 1')
    .get(userId) as MembershipRow | undefined;
}

/** Stored as a JSON array of /api/media URLs; rows written before the column existed read as empty. */
export function parseUrlList(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((u): u is string => typeof u === 'string') : [];
  } catch {
    return [];
  }
}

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

function seedPlansAndChannels(): void {
  if (!getSetting<WalletConfig>('wallet_config')) {
    setSetting<WalletConfig>('wallet_config', { currency: 'Rs', channels: DEFAULT_DEPOSIT_CHANNELS });
  }

  const planCount = db.prepare('SELECT COUNT(*) as cnt FROM plans').get() as { cnt: number };
  if (planCount.cnt > 0) return;

  const premium = getSetting<PremiumGroupConfig>('premium_group');
  const monthPrice = Math.max(1, Number(premium?.pricePkr) || 1000);
  const monthDays = Math.max(1, Number(premium?.durationDays) || 30);
  const now = Date.now();
  const insert = db.prepare(`
    INSERT INTO plans (kind, name, blurb, tag, valueDays, link, pricePkr, active, sortOrder, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
  `);

  insert.run('access', '1 Day Trial', `Full group access for a single day.`, 'Trial', 1, null, Math.max(1, Math.round(monthPrice / monthDays)), 10, now, now);
  insert.run('access', '1 Week', 'Seven days in the paid group.', null, 7, null, Math.max(1, Math.round((monthPrice * 7) / monthDays)), 20, now, now);
  insert.run('access', `${monthDays} Days`, 'The complete membership period.', 'Popular', monthDays, null, monthPrice, 30, now, now);
}

/**
 * Seeded artwork ships inside the repo. Copying it next to the admin uploads makes the
 * stored URL work in dev and in a built `dist/` deployment alike.
 */
function seedAssetUrl(repoPath: string): string {
  const fileName = path.basename(repoPath);
  const source = path.resolve(process.cwd(), '.' + repoPath);
  if (!fs.existsSync(source)) return repoPath;
  const target = path.join(MEDIA_DIR, fileName);
  if (!fs.existsSync(target)) fs.copyFileSync(source, target);
  return `/api/media/${encodeURIComponent(fileName)}`;
}

/** Older databases still point at repo paths that only resolve in dev — move them to /api/media. */
function normalizeSeededAssetUrls(): void {
  const premium = getSetting<PremiumGroupConfig>('premium_group');
  if (premium?.imageUrl?.startsWith('/src/assets')) {
    setSetting<PremiumGroupConfig>('premium_group', { ...premium, imageUrl: seedAssetUrl(premium.imageUrl) });
  }
  const demo = getSetting<DemoGroupConfig>('demo_group');
  if (demo?.imageUrl?.startsWith('/src/assets')) {
    setSetting<DemoGroupConfig>('demo_group', { ...demo, imageUrl: seedAssetUrl(demo.imageUrl) });
  }
  const devMedia = db
    .prepare("SELECT id, mediaUrl FROM posts WHERE mediaUrl LIKE '/src/assets/%'")
    .all() as { id: number; mediaUrl: string }[];
  const update = db.prepare('UPDATE posts SET mediaUrl = ? WHERE id = ?');
  for (const row of devMedia) update.run(seedAssetUrl(row.mediaUrl), row.id);
}

function seedDefaults() {
  const now = Date.now();

  if (!getSetting<PremiumGroupConfig>('premium_group')) {
    setSetting<PremiumGroupConfig>('premium_group', {
      name: "Aliya's World",
      imageUrl: seedAssetUrl('/src/assets/images/group_premium_aliya_world.jpg'),
      inviteLink: 'https://chat.whatsapp.com/KxBu1qbS7GCGJ7V5h0Faly',
      pricePkr: 1000,
      durationDays: 30,
      isDown: false,
      pausedAt: null,
      easypaisaName: 'Muhammad Ali (Easypaisa)',
      easypaisaNumber: '0300-0000000',
      linkUpdatedAt: now,
      linkSeq: 1,
    });
  }

  if (!getSetting<DemoGroupConfig>('demo_group')) {
    setSetting<DemoGroupConfig>('demo_group', {
      name: 'Free Demo Community',
      imageUrl: seedAssetUrl('/src/assets/images/group_free_demo_1796209647441.jpg'),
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

  normalizeSeededAssetUrls();
  seedPlansAndChannels();

  const postCount = db.prepare('SELECT COUNT(*) as cnt FROM posts').get() as { cnt: number };
  if (postCount.cnt === 0) {
    db.prepare(`
      INSERT INTO posts (title, body, type, mediaUrl, status, scheduledAt, publishedAt, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'How to Enable Push Alerts & Save Your Pass Link',
      'After payment approval, tap Enable Alerts so you instantly receive your new WhatsApp link whenever the group link is refreshed. Bookmark your personal access link to open your pass on any device.',
      'tutorial',
      seedAssetUrl('/src/assets/images/tutorial_cover_guide_1796209647452.jpg'),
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
  const group = getSetting<PremiumGroupConfig>('premium_group')!;
  if (!Number.isFinite(group.linkSeq)) {
    group.linkSeq = 1;
    setSetting<PremiumGroupConfig>('premium_group', group);
  }
  return group;
}

export function getDemoGroup(): DemoGroupConfig {
  return getSetting<DemoGroupConfig>('demo_group')!;
}

export function getWalletConfig(): WalletConfig {
  const config = getSetting<WalletConfig>('wallet_config');
  if (config?.channels?.length) return config;
  const seeded: WalletConfig = { currency: 'Rs', channels: DEFAULT_DEPOSIT_CHANNELS };
  setSetting('wallet_config', seeded);
  return seeded;
}

export function setWalletConfig(config: WalletConfig): void {
  setSetting('wallet_config', config);
}

export function findChannel(id: string): DepositChannel | undefined {
  return getWalletConfig().channels.find((c) => c.id === id && c.active);
}

export function listPlans(activeOnly = false): PlanRow[] {
  return db
    .prepare(`SELECT * FROM plans ${activeOnly ? 'WHERE active = 1' : ''} ORDER BY sortOrder, id`)
    .all() as PlanRow[];
}

export function getPlan(id: number): PlanRow | undefined {
  return db.prepare('SELECT * FROM plans WHERE id = ?').get(id) as PlanRow | undefined;
}

export function listGallery(activeOnly = false): GalleryRow[] {
  return db
    .prepare(`SELECT * FROM gallery_items ${activeOnly ? 'WHERE active = 1' : ''} ORDER BY sortOrder, id DESC`)
    .all() as GalleryRow[];
}

export function getGallery(id: number): GalleryRow | undefined {
  return db.prepare('SELECT * FROM gallery_items WHERE id = ?').get(id) as GalleryRow | undefined;
}

export function getUserById(id: number): UserRow | undefined {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
}

export function generateSecureToken(): string {
  return crypto.randomBytes(24).toString('hex');
}
