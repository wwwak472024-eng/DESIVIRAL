import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import multer from 'multer';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  claimAdminPassword,
  extractBearerToken,
  hashUserPassword,
  isAdminClaimed,
  isEnvPasswordConfigured,
  requireAdmin,
  requireUser,
  signAdminToken,
  signUserToken,
  verifyAdminToken,
  verifyPassword,
  verifyUserPassword,
  verifyUserToken,
  type AuthedRequest,
} from './server/auth.ts';
import {
  approveMembershipTx,
  computeMemberSnapshot,
  creditDowntimeTx,
  extendMembershipTx,
  grantLinkGraceTx,
  joinMembershipTx,
  MS_PER_DAY,
  pauseAllActiveMembershipsTx,
  rejectMembershipTx,
  resumeAllPausedMembershipsTx,
  resumeGraceLapsedTx,
  revokeMembershipTx,
  syncExpiredMemberships,
} from './server/countdown.ts';
import {
  createUser,
  DATA_DIR,
  db,
  findOrCreateDepositAccount,
  findUserByPhone,
  generateSecureToken,
  getDemoGroup,
  getGallery,
  getMembershipByUserId,
  getPlan,
  getPremiumGroup,
  getUserById,
  getWalletConfig,
  isUnclaimedAccount,
  LINK_GRACE_MS,
  listGallery,
  listPlans,
  MEDIA_DIR,
  normalizeLoosePhone,
  normalizePhone,
  parseUrlList,
  SCREENSHOTS_DIR,
  setSetting,
  setWalletConfig,
  setUserPassword,
  touchUserLogin,
  type DemoGroupConfig,
  type DepositChannel,
  type DepositRow,
  type GalleryRow,
  type MembershipRow,
  type PlanKind,
  type PlanRow,
  type PostRow,
  type PremiumGroupConfig,
  type UserRow,
} from './server/db.ts';
import {
  creditDepositTx,
  createDepositTx,
  depositView,
  planView,
  purchasePlanTx,
  rejectDepositTx,
  walletSnapshotForUser,
} from './server/wallet.ts';
import {
  broadcastSseEvent,
  getPublicVapidKey,
  notifyLinkUpdated,
  registerSseClient,
  sendNotificationToTokens,
  startBackgroundScheduler,
} from './server/push.ts';

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const ALLOWED_MEDIA_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

function makeExtensionFromMime(mime: string): string {
  switch (mime) {
    case 'image/jpeg':
      return '.jpg';
    case 'image/png':
      return '.png';
    case 'image/webp':
      return '.webp';
    case 'image/gif':
      return '.gif';
    case 'video/mp4':
      return '.mp4';
    case 'video/webm':
      return '.webm';
    case 'video/quicktime':
      return '.mov';
    default:
      return '.bin';
  }
}

const screenshotUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, SCREENSHOTS_DIR),
    filename: (_req, file, cb) => {
      const ext = makeExtensionFromMime(file.mimetype);
      cb(null, `ss_${Date.now()}_${crypto.randomBytes(8).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_IMAGE_MIME.has(file.mimetype)) {
      cb(new Error('Only JPG, PNG, WEBP, or GIF payment screenshots are accepted.'));
      return;
    }
    cb(null, true);
  },
});

const mediaStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, MEDIA_DIR),
  filename: (_req, file, cb) => {
    const ext = makeExtensionFromMime(file.mimetype);
    cb(null, `media_${Date.now()}_${crypto.randomBytes(8).toString('hex')}${ext}`);
  },
});

const mediaFileFilter: NonNullable<multer.Options['fileFilter']> = (_req, file, cb) => {
  if (!ALLOWED_MEDIA_MIME.has(file.mimetype)) {
    cb(new Error('Unsupported file format. Upload JPG, PNG, WEBP, GIF, MP4, or WEBM.'));
    return;
  }
  cb(null, true);
};

const mediaUpload = multer({
  storage: mediaStorage,
  limits: { fileSize: 30 * 1024 * 1024 },
  fileFilter: mediaFileFilter,
});

// A gallery item is a small set: one cover (`image`) plus up to eight extra shots/videos (`extras`).
const galleryUpload = multer({
  storage: mediaStorage,
  limits: { fileSize: 30 * 1024 * 1024 },
  fileFilter: mediaFileFilter,
}).fields([
  { name: 'image', maxCount: 1 },
  { name: 'extras', maxCount: 8 },
]);

function sanitizeHttpUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .trim();
}

function extractMetaTag(html: string, attrName: string, attrValue: string): string | null {
  const escaped = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patternA = new RegExp(
    `<meta[^>]*${attrName}=["']${escaped}["'][^>]*content=["']([^"']*)["'][^>]*>`,
    'i'
  );
  const patternB = new RegExp(
    `<meta[^>]*content=["']([^"']*)["'][^>]*${attrName}=["']${escaped}["'][^>]*>`,
    'i'
  );
  const match = html.match(patternA) || html.match(patternB);
  return match?.[1] ? decodeHtmlEntities(match[1]) : null;
}

function isAllowedWhatsAppInviteUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.hostname !== 'chat.whatsapp.com') return null;
    if (!/^\/(?:invite\/)?[A-Za-z0-9_-]{10,45}\/?$/.test(parsed.pathname)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function isAllowedWhatsAppMediaHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  const allowedSuffixes = ['whatsapp.net', 'whatsapp.com', 'fbcdn.net', 'fbsbx.com'];
  return allowedSuffixes.some((suffix) => h === suffix || h.endsWith(`.${suffix}`));
}

function publicUser(user: UserRow) {
  return { id: user.id, phone: user.phone, displayName: user.displayName, createdAt: user.createdAt, walletPkr: user.walletPkr };
}

/** Plan catalogue without mega-link targets — those are only revealed once the account owns the pack. */
function publicPlans() {
  return listPlans(true).map((p) => planView(p, false, false));
}

/** Portfolio items only — the admin can park an item as inactive without deleting it. */
function publicGallery() {
  return listGallery(true).map((g) => ({
    id: g.id,
    title: g.title,
    caption: g.caption,
    imageUrl: g.imageUrl,
    mediaUrls: parseUrlList(g.mediaUrls),
  }));
}

function galleryView(g: GalleryRow) {
  return {
    id: g.id,
    title: g.title,
    caption: g.caption,
    imageUrl: g.imageUrl,
    mediaUrls: parseUrlList(g.mediaUrls),
    active: g.active === 1,
    sortOrder: g.sortOrder,
    createdAt: g.createdAt,
    updatedAt: g.updatedAt,
  };
}

function publicChannels() {
  const config = getWalletConfig();
  return {
    currency: config.currency,
    channels: config.channels.filter((c) => c.active).map((c) => ({
      id: c.id,
      name: c.name,
      holder: c.holder,
      number: c.number,
      bonusPct: c.bonusPct,
      instructions: c.instructions,
    })),
  };
}

function optionalPositiveNumber(value: unknown, decimals = 0): number | null {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  const factor = 10 ** decimals;
  return Math.round(n * factor) / factor;
}

function normalizePlanInput(body: unknown, current?: PlanRow) {
  const src = (body ?? {}) as Record<string, unknown>;
  const kind: PlanKind = src.kind === 'pack' || src.kind === 'access' ? (src.kind as PlanKind) : current?.kind ?? 'access';
  const name = String(src.name ?? current?.name ?? '').trim().slice(0, 80);
  if (name.length < 2) throw new Error('Give the plan a name.');

  const priceRaw = src.pricePkr !== undefined ? src.pricePkr : current?.pricePkr;
  const pricePkr = Math.max(0, Math.round(Number(priceRaw) || 0));
  if (!Number.isFinite(pricePkr) || pricePkr <= 0) throw new Error('Set a plan price above zero.');

  const valueDays =
    src.valueDays !== undefined ? src.valueDays : current?.valueDays;
  const linkRaw = src.link !== undefined ? src.link : current?.link;

  if (kind === 'access') {
    const days = Math.round(Number(valueDays) || 0);
    if (days < 1 || days > 3650) throw new Error('An access plan needs a length in days (1–3650).');
    return {
      kind,
      name,
      blurb: String(src.blurb ?? current?.blurb ?? '').trim().slice(0, 200) || null,
      tag: String(src.tag ?? current?.tag ?? '').trim().slice(0, 24) || null,
      valueDays: days,
      link: null,
      pricePkr,
      active: (src.active ?? current?.active ?? 1) ? 1 : 0,
      sortOrder: Math.round(Number(src.sortOrder ?? current?.sortOrder ?? 0) || 0),
      sizeGb: null,
      fileCount: null,
      description: null,
    };
  }

  const link = sanitizeHttpUrl(String(linkRaw ?? ''));
  if (!link) throw new Error('A mega-links plan needs one link (https://…).');
  return {
    kind,
    name,
    blurb: String(src.blurb ?? current?.blurb ?? '').trim().slice(0, 200) || null,
    tag: String(src.tag ?? current?.tag ?? 'Full folder').trim().slice(0, 24) || 'Full folder',
    valueDays: null,
    link,
    pricePkr,
    active: (src.active ?? current?.active ?? 1) ? 1 : 0,
    sortOrder: Math.round(Number(src.sortOrder ?? current?.sortOrder ?? 0) || 0),
    sizeGb: optionalPositiveNumber(src.sizeGb !== undefined ? src.sizeGb : current?.sizeGb, 1),
    fileCount: optionalPositiveNumber(src.fileCount !== undefined ? src.fileCount : current?.fileCount),
    description: String(src.description ?? current?.description ?? '').trim().slice(0, 600) || null,
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  startBackgroundScheduler();

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, serverTime: Date.now() });
  });

  // Real-time SSE updates stream
  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`event: connected\ndata: ${JSON.stringify({ serverTime: Date.now() })}\n\n`);
    registerSseClient(res);
  });

  // Public customer configuration (NEVER leaks private premium inviteLink)
  app.get('/api/public/config', (_req, res) => {
    const now = Date.now();
    syncExpiredMemberships(now);

    const premium = getPremiumGroup();
    const demo = getDemoGroup();
    const posts = db
      .prepare('SELECT * FROM posts ORDER BY COALESCE(publishedAt, scheduledAt, createdAt) DESC LIMIT 30')
      .all() as PostRow[];

    res.json({
      serverTime: now,
      vapidPublicKey: getPublicVapidKey(),
      premiumGroup: {
        name: premium.name,
        imageUrl: premium.imageUrl,
        pricePkr: premium.pricePkr,
        durationDays: premium.durationDays,
        isDown: premium.isDown,
        pausedAt: premium.pausedAt,
        easypaisaName: premium.easypaisaName,
        easypaisaNumber: premium.easypaisaNumber,
        linkUpdatedAt: premium.linkUpdatedAt,
      },
      demoGroup: demo,
      plans: publicPlans(),
      gallery: publicGallery(),
      ...publicChannels(),
      posts: posts.map((p) => ({
        id: p.id,
        title: p.title,
        body: p.body,
        type: p.type,
        mediaUrl: p.mediaUrl,
        status: p.status,
        scheduledAt: p.scheduledAt,
        publishedAt: p.publishedAt,
        createdAt: p.createdAt,
      })),
    });
  });

  // Serve public uploaded group images and content media safely
  app.get('/api/media/:filename', (req, res) => {
    const safeName = path.basename(req.params.filename || '');
    const resolved = path.resolve(MEDIA_DIR, safeName);
    if (!resolved.startsWith(MEDIA_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Media not found.' });
      return;
    }
    res.sendFile(resolved);
  });

  // Android Trusted Web Activity verification, so the APK opens the site full-screen instead of
  // showing a browser address bar. The shipped statement matches signing.keystore; a file at
  // DATA_DIR/assetlinks.json overrides it (use that after rebuilding with a different key).
  app.get('/.well-known/assetlinks.json', (_req, res) => {
    const file = path.join(DATA_DIR, 'assetlinks.json');
    if (fs.existsSync(file)) {
      res.type('application/json').set('Cache-Control', 'public, max-age=3600').send(fs.readFileSync(file, 'utf8'));
      return;
    }
    res.type('application/json').send(
      JSON.stringify(
        [
          {
            relation: ['delegate_permission/common.handle_all_urls'],
            target: {
              namespace: 'android_app',
              package_name: 'app.railway.up.desiviral_production.twa',
              sha256_cert_fingerprints: [
                'E2:0D:7F:62:5E:CD:B7:5F:6D:2E:7E:65:C5:DD:EB:FB:D3:EB:71:76:DC:F0:08:27:51:D4:7E:C4:66:53:F7:88',
              ],
            },
          },
        ],
        null,
        2,
      ),
    );
  });

  // Serve private payment screenshots ONLY to authenticated Admin OR matching membershipToken
  app.get('/api/screenshots/:filename', (req, res) => {
    const safeName = path.basename(req.params.filename || '');
    const resolved = path.resolve(SCREENSHOTS_DIR, safeName);
    if (!resolved.startsWith(SCREENSHOTS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Screenshot not found.' });
      return;
    }

    const adminToken = extractBearerToken(req);
    if (verifyAdminToken(adminToken)) {
      res.sendFile(resolved);
      return;
    }

    const memberToken =
      (typeof req.headers['x-membership-token'] === 'string' && req.headers['x-membership-token'].trim()) ||
      (typeof req.query.token === 'string' && req.query.token.trim()) ||
      '';

    if (memberToken) {
      const owner = db
        .prepare('SELECT id FROM memberships WHERE token = ? AND screenshotFile = ?')
        .get(memberToken, safeName) as { id: number } | undefined;
      if (owner) {
        res.sendFile(resolved);
        return;
      }
    }

    res.status(403).json({ error: 'Forbidden.' });
  });

  // Submit Easypaisa payment + screenshot for the signed-in account
  app.post('/api/payments', requireUser, screenshotUpload.single('screenshot'), (req: AuthedRequest, res) => {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId) as UserRow | undefined;
    if (!user) {
      if (req.file) fs.unlinkSync(req.file.path);
      res.status(401).json({ error: 'Sign in again to continue.' });
      return;
    }

    const optionalName = String(req.body?.customerName || '').trim().slice(0, 80);
    const customerName = optionalName.length >= 2 ? optionalName : user.phone;
    const whatsappNumber = user.phone;

    if (!req.file) {
      res.status(400).json({ error: 'Please upload your Easypaisa payment screenshot.' });
      return;
    }

    const now = Date.now();
    const existing = getMembershipByUserId(user.id);
    let memberId: number;

    if (existing) {
      db.prepare(`
        UPDATE memberships
        SET screenshotFile = ?, paymentStatus = 'pending', rejectionReason = NULL,
            customerName = ?, whatsappNumber = ?, updatedAt = ?
        WHERE id = ?
      `).run(req.file.filename, customerName, whatsappNumber, now, existing.id);
      memberId = existing.id;
    } else {
      const info = db
        .prepare(`
          INSERT INTO memberships (
            token, userId, customerName, whatsappNumber,
            screenshotFile, paymentStatus, membershipStatus, createdAt, updatedAt
          )
          VALUES (?, ?, ?, ?, ?, 'pending', 'pending', ?, ?)
        `)
        .run(generateSecureToken(), user.id, customerName, whatsappNumber, req.file.filename, now, now);
      memberId = Number(info.lastInsertRowid);
    }

    db.prepare(`
      INSERT INTO membership_ledger (membershipId, eventType, deltaMs, note, createdAt)
      VALUES (?, 'submitted', 0, ?, ?)
    `).run(memberId, existing ? 'Renewal payment screenshot submitted.' : 'Easypaisa payment screenshot submitted for verification.', now);

    const created = db
      .prepare('SELECT * FROM memberships WHERE id = ?')
      .get(memberId) as MembershipRow;

    broadcastSseEvent('admin_members_updated', { membershipId: created.id });

    res.status(201).json({ membership: computeMemberSnapshot(created) });
  });

  app.get('/api/me', requireUser, (req: AuthedRequest, res) => {
    const now = Date.now();
    resumeGraceLapsedTx(now);
    syncExpiredMemberships(now);

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId) as UserRow | undefined;
    if (!user) {
      res.status(401).json({ error: 'This account no longer exists.' });
      return;
    }

    const group = getPremiumGroup();
    const row = getMembershipByUserId(user.id);
    const ledger = row
      ? db
          .prepare('SELECT id, eventType, deltaMs, note, createdAt FROM membership_ledger WHERE membershipId = ? ORDER BY id DESC LIMIT 20')
          .all(row.id)
      : [];
    const notifications = db
      .prepare(
        `SELECT id, title, body, url, type, createdAt
         FROM notifications
         WHERE targetToken IS NULL OR targetToken = ?
         ORDER BY id DESC LIMIT 20`
      )
      .all(row?.token ?? '');

    res.json({
      serverTime: now,
      user: publicUser(user),
      membership: row ? computeMemberSnapshot(row, group, now) : null,
      ledger,
      notifications,
      wallet: walletSnapshotForUser(user.id),
    });
  });

  // Tapping JOIN is what starts a member's clock and ends his grace window
  app.post('/api/membership/join', requireUser, (req: AuthedRequest, res) => {
    const row = getMembershipByUserId(req.userId!);
    if (!row) {
      res.status(404).json({ error: 'This account has no membership yet. Pay, then wait for verification.' });
      return;
    }

    try {
      const result = joinMembershipTx(row.id);
      broadcastSseEvent('membership_updated', { userId: req.userId, action: result.action });
      res.json({ action: result.action, membership: computeMemberSnapshot(result.member, getPremiumGroup()) });
    } catch (err: unknown) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Could not start your access.' });
    }
  });

  // Money into the app: a customer can pay before having an account, the admin confirms and credits
  app.post('/api/deposits', screenshotUpload.single('screenshot'), async (req, res) => {
    const sessionUserId = verifyUserToken(extractBearerToken(req));
    let user = sessionUserId ? getUserById(sessionUserId) : undefined;
    if (!user) {
      try {
        user = findOrCreateDepositAccount(String(req.body?.phone || ''));
      } catch (err: unknown) {
        if (req.file) fs.unlinkSync(req.file.path);
        res.status(400).json({ error: err instanceof Error ? err.message : 'Enter your WhatsApp number.' });
        return;
      }
    }
    if (!req.file && !String(req.body?.tid || '').trim()) {
      res.status(400).json({ error: 'Add the transaction ID or attach the screenshot.' });
      return;
    }

    const channelId = String(req.body?.channel || '').trim();
    const tid = String(req.body?.tid || '').trim().slice(0, 60) || null;
    const groupPhone = String(req.body?.groupPhone || '').trim() || user.phone;
    let deposit: DepositRow;
    try {
      deposit = createDepositTx(user.id, channelId, {
        amountPkr: Number(req.body?.amount),
        tid,
        groupPhone: normalizeLoosePhone(groupPhone) || groupPhone.slice(0, 20) || user.phone,
        screenshotFile: req.file?.filename ?? null,
      });
    } catch (err: unknown) {
      if (req.file) fs.unlinkSync(req.file.path);
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not record the deposit.' });
      return;
    }

    const row = getMembershipByUserId(user.id);
    const channel = getWalletConfig().channels.find((c) => c.id === deposit.channel);
    if (row) {
      await sendNotificationToTokens([row.token], {
        title: 'Deposit Under Review',
        body: `${channel?.name ?? deposit.channel} · ${deposit.amountPkr} sent. The admin confirms and credits your wallet.`,
        url: '/wallet',
        tag: `deposit-${deposit.id}`,
        type: 'info',
      });
    }
    broadcastSseEvent('admin_members_updated', { depositId: deposit.id });
    broadcastSseEvent('deposit_submitted', { userId: user.id, channelName: channel?.name ?? deposit.channel });

    res.status(201).json({
      deposit: depositView(deposit, getWalletConfig().channels),
      membership: row ? computeMemberSnapshot(row, getPremiumGroup()) : null,
    });
  });

  // Wallet balance buys an access plan (banked days) or a mega-links pack (permanent unlock)
  app.post('/api/purchases', requireUser, async (req: AuthedRequest, res) => {
    const planId = Number(req.body?.planId);
    if (!Number.isFinite(planId)) {
      res.status(400).json({ error: 'Choose a plan.' });
      return;
    }

    let result: Awaited<ReturnType<typeof purchasePlanTx>>;
    try {
      result = purchasePlanTx(req.userId!, planId);
    } catch (err: unknown) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Purchase failed.' });
      return;
    }

    const group = getPremiumGroup();
    const tokens = [result.member.token];

    if (result.plan.kind === 'pack') {
      await sendNotificationToTokens(tokens, {
        title: 'Mega Links Unlocked',
        body: `${result.plan.name} is in your library — one folder link, yours permanently.`,
        url: '/account',
        tag: `pack-${result.plan.id}`,
        type: 'approved',
      });
    } else {
      await sendNotificationToTokens(tokens, {
        title: `${result.grantedDays} Day(s) Banked`,
        body: `Bought ${result.plan.name} with your wallet. Tap JOIN on the group to start your clock.`,
        url: '/',
        tag: `plan-${result.plan.id}`,
        type: 'approved',
      });
    }

    broadcastSseEvent('membership_updated', { userId: req.userId, reason: 'purchase' });
    broadcastSseEvent('admin_members_updated', { userId: req.userId });
    res.json({
      kind: result.plan.kind,
      walletPkr: result.walletPkr,
      grantedDays: result.grantedDays,
      membership: computeMemberSnapshot(result.member, group),
    });
  });

  app.post('/api/auth/signup', (req, res) => {
    const phone = normalizeLoosePhone(String(req.body?.phone || ''));
    const password = String(req.body?.password || '');
    const displayName = String(req.body?.displayName || '').trim().slice(0, 60) || null;

    if (!phone) {
      res.status(400).json({ error: 'Enter your WhatsApp number, e.g. 0345 1234567.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Choose a password of at least 6 characters.' });
      return;
    }

    const { hashHex, saltHex } = hashUserPassword(password);
    const existing = findUserByPhone(phone);
    if (existing && !isUnclaimedAccount(existing)) {
      res.status(409).json({ error: 'That number already has an account. Log in instead.' });
      return;
    }
    if (existing) {
      // Money already credited against this number becomes theirs the moment they set a password.
      setUserPassword(existing.id, hashHex, saltHex);
      if (displayName) db.prepare('UPDATE users SET displayName = ? WHERE id = ?').run(displayName, existing.id);
      touchUserLogin(existing.id);
      const claimed = getUserById(existing.id)!;
      res.status(201).json({ token: signUserToken(claimed.id), user: publicUser(claimed), walletPkr: claimed.walletPkr });
      return;
    }

    const user = createUser(phone, hashHex, saltHex, displayName);
    res.status(201).json({ token: signUserToken(user.id), user: publicUser(user), walletPkr: user.walletPkr });
  });

  app.post('/api/auth/login', (req, res) => {
    const phone = normalizeLoosePhone(String(req.body?.phone || ''));
    const password = String(req.body?.password || '');
    const user = phone ? findUserByPhone(phone) : undefined;
    if (user && isUnclaimedAccount(user)) {
      res.status(409).json({
        error: 'That number has money waiting. Create your account with a password to unlock it.',
        unclaimed: true,
      });
      return;
    }
    if (!user || !verifyUserPassword(user, password)) {
      res.status(401).json({ error: 'Wrong phone number or password.' });
      return;
    }
    touchUserLogin(user.id);
    res.json({ token: signUserToken(user.id), user: publicUser(user) });
  });

  // Legacy token lookup replaced by account sessions: see GET /api/me
  app.get('/api/membership', (_req, res) => {
    res.status(410).json({ error: 'Please sign in with your phone number and password.' });
  });

  // Web Push subscription endpoints
  app.post('/api/push/subscribe', (req, res) => {
    const subscription = req.body?.subscription as
      | { endpoint?: string; keys?: { p256dh?: string; auth?: string } }
      | undefined;
    const membershipToken =
      typeof req.body?.membershipToken === 'string' && req.body.membershipToken.trim()
        ? req.body.membershipToken.trim()
        : null;

    if (!subscription?.endpoint || !subscription.keys?.p256dh || !subscription.keys?.auth) {
      res.status(400).json({ error: 'Invalid push subscription payload.' });
      return;
    }

    const now = Date.now();
    db.prepare(`
      INSERT INTO push_subscriptions (endpoint, keysJson, membershipToken, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(endpoint) DO UPDATE SET
        keysJson = excluded.keysJson,
        membershipToken = COALESCE(excluded.membershipToken, push_subscriptions.membershipToken),
        updatedAt = excluded.updatedAt
    `).run(subscription.endpoint, JSON.stringify(subscription.keys), membershipToken, now, now);

    res.json({ subscribed: true });
  });

  app.post('/api/push/unsubscribe', (req, res) => {
    const endpoint = String(req.body?.endpoint || '').trim();
    if (endpoint) {
      db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint);
    }
    res.json({ unsubscribed: true });
  });

  // -------------------- ADMIN AUTH ROUTES --------------------

  app.get('/api/admin/status', (req, res) => {
    const token = extractBearerToken(req);
    res.json({
      envConfigured: isEnvPasswordConfigured(),
      claimed: isAdminClaimed(),
      authenticated: verifyAdminToken(token),
    });
  });

  app.post('/api/admin/claim', (req, res) => {
    if (isAdminClaimed()) {
      res.status(409).json({ error: 'Admin password has already been configured.' });
      return;
    }
    const password = String(req.body?.password || '');
    if (password.length < 8) {
      res.status(400).json({ error: 'Admin password must be at least 8 characters long.' });
      return;
    }
    const ok = claimAdminPassword(password);
    if (!ok) {
      res.status(409).json({ error: 'Admin password already claimed.' });
      return;
    }
    res.json({ token: signAdminToken() });
  });

  app.post('/api/admin/login', (req, res) => {
    const password = String(req.body?.password || '');
    if (!verifyPassword(password)) {
      res.status(401).json({ error: 'Invalid admin password.' });
      return;
    }
    res.json({ token: signAdminToken() });
  });

  // -------------------- PROTECTED ADMIN ROUTES --------------------

  app.get('/api/admin/dashboard', requireAdmin, (_req, res) => {
    const now = Date.now();
    resumeGraceLapsedTx(now);
    syncExpiredMemberships(now);

    const premiumGroup = getPremiumGroup();
    const demoGroup = getDemoGroup();
    const memberRows = db.prepare('SELECT * FROM memberships ORDER BY id DESC').all() as MembershipRow[];
    const downtimeLogs = db.prepare('SELECT * FROM downtime_logs ORDER BY id DESC LIMIT 30').all();
    const posts = db.prepare('SELECT * FROM posts ORDER BY id DESC').all() as PostRow[];
    const notifications = db.prepare('SELECT * FROM notifications ORDER BY id DESC LIMIT 40').all();
    const pushCountRow = db.prepare('SELECT COUNT(*) as cnt FROM push_subscriptions').get() as { cnt: number };
    const accountByMembership = new Map<number, string>();
    const walletByUser = new Map<number, number>();
    for (const u of db.prepare('SELECT id, phone, walletPkr FROM users').all() as Pick<UserRow, 'id' | 'phone' | 'walletPkr'>[]) {
      accountByMembership.set(u.id, u.phone);
      walletByUser.set(u.id, u.walletPkr);
    }

    const depositRows = db.prepare('SELECT * FROM deposits ORDER BY id DESC LIMIT 120').all() as DepositRow[];
    const walletTotals = db
      .prepare('SELECT COALESCE(SUM(walletPkr), 0) AS held FROM users')
      .get() as { held: number };
    const bankedTotals = db
      .prepare(
        `SELECT COALESCE(SUM(COALESCE(pausedRemainingMs, 0)), 0) AS ms FROM memberships
         WHERE membershipStatus IN ('awaiting', 'paused') AND paymentStatus = 'approved'`
      )
      .get() as { ms: number };

    res.json({
      serverTime: now,
      premiumGroup,
      demoGroup,
      plans: listPlans().map((p) => planView(p, true, true)),
      gallery: listGallery().map(galleryView),
      channels: getWalletConfig().channels,
      currency: getWalletConfig().currency,
      deposits: depositRows.map((d) => ({
        ...depositView(d, getWalletConfig().channels),
        phone: accountByMembership.get(d.userId) ?? null,
      })),
      wallet: {
        totalHeldPkr: walletTotals.held,
        pendingDeposits: depositRows.filter((d) => d.state === 'pending').length,
        bankedDays: Number((bankedTotals.ms / MS_PER_DAY).toFixed(2)),
        inGrace: (db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM memberships
             WHERE membershipStatus = 'paused' AND graceEndsAt IS NOT NULL AND graceEndsAt > ?`
          )
          .get(now) as { cnt: number }).cnt,
      },
      members: memberRows.map((m) => ({
        ...computeMemberSnapshot(m, premiumGroup, now),
        screenshotUrl: m.screenshotFile
          ? `/api/screenshots/${encodeURIComponent(m.screenshotFile)}`
          : null,
        accountPhone: m.userId ? accountByMembership.get(m.userId) ?? null : null,
        walletPkr: m.userId ? walletByUser.get(m.userId) ?? 0 : 0,
      })),
      downtimeLogs,
      posts,
      notifications,
      pushSubscribersCount: pushCountRow.cnt,
    });
  });

  // Forgotten password: the admin sets a new one, the member keeps his banked days
  app.post('/api/admin/members/:id/reset-password', requireAdmin, (req, res) => {
    const memberId = Number(req.params.id);
    const nextPassword = String(req.body?.password || '');
    if (!Number.isFinite(memberId)) {
      res.status(400).json({ error: 'Invalid member ID.' });
      return;
    }
    if (nextPassword.length < 6) {
      res.status(400).json({ error: 'Choose a password of at least 6 characters.' });
      return;
    }

    const row = db.prepare('SELECT * FROM memberships WHERE id = ?').get(memberId) as MembershipRow | undefined;
    if (!row?.userId) {
      res.status(404).json({ error: 'This member has no account to reset. Ask them to sign up with their WhatsApp number.' });
      return;
    }

    const { hashHex, saltHex } = hashUserPassword(nextPassword);
    setUserPassword(row.userId, hashHex, saltHex);
    broadcastSseEvent('admin_members_updated', { membershipId: memberId });
    res.json({ ok: true, phone: row.whatsappNumber });
  });

  // Deposits: the admin records what actually arrived and the wallet bonus is applied
  app.post('/api/admin/deposits/:id/credit', requireAdmin, async (req, res) => {
    const depositId = Number(req.params.id);
    if (!Number.isFinite(depositId)) {
      res.status(400).json({ error: 'Invalid deposit ID.' });
      return;
    }

    try {
      const result = creditDepositTx(depositId, Number(req.body?.amount));
      const member = getMembershipByUserId(result.deposit.userId);
      if (member) {
        await sendNotificationToTokens([member.token], {
          title: 'Wallet Credited',
          body: `${result.channel.name} deposit of ${result.deposit.amountPkr} confirmed — ${result.creditedPkr} added to your wallet.`,
          url: '/wallet',
          tag: `deposit-${depositId}`,
          type: 'approved',
        });
      }
      broadcastSseEvent('membership_updated', { userId: result.deposit.userId, reason: 'deposit' });
      broadcastSseEvent('admin_members_updated', { depositId });
      res.json({ ok: true, deposit: depositView(result.deposit, getWalletConfig().channels), walletPkr: result.walletPkr, creditedPkr: result.creditedPkr });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not credit the deposit.' });
    }
  });

  app.post('/api/admin/deposits/:id/reject', requireAdmin, async (req, res) => {
    const depositId = Number(req.params.id);
    if (!Number.isFinite(depositId)) {
      res.status(400).json({ error: 'Invalid deposit ID.' });
      return;
    }

    try {
      const reason = String(req.body?.reason || 'The transfer could not be verified.').trim();
      const deposit = rejectDepositTx(depositId, reason);
      const member = getMembershipByUserId(deposit.userId);
      if (member) {
        await sendNotificationToTokens([member.token], {
          title: 'Deposit Not Verified',
          body: reason,
          url: '/wallet',
          tag: `deposit-${depositId}`,
          type: 'rejected',
        });
      }
      broadcastSseEvent('admin_members_updated', { depositId });
      res.json({ ok: true, deposit: depositView(deposit, getWalletConfig().channels) });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not reject the deposit.' });
    }
  });

  // Plans: access plans grant days, pack plans unlock one mega link permanently
  app.post('/api/admin/plans', requireAdmin, (req, res) => {
    const now = Date.now();
    const input = normalizePlanInput(req.body);
    const info = db
      .prepare(`
        INSERT INTO plans (kind, name, blurb, tag, valueDays, link, sizeGb, fileCount, description, pricePkr, active, sortOrder, createdAt, updatedAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        input.kind,
        input.name,
        input.blurb,
        input.tag,
        input.valueDays,
        input.link,
        input.sizeGb,
        input.fileCount,
        input.description,
        input.pricePkr,
        input.active,
        input.sortOrder,
        now,
        now
      );
    const created = getPlan(Number(info.lastInsertRowid))!;
    broadcastSseEvent('plans_updated', { planId: created.id });
    res.status(201).json({ plan: planView(created, true, true) });
  });

  app.put('/api/admin/plans/:id', requireAdmin, (req, res) => {
    const planId = Number(req.params.id);
    const existing = getPlan(planId);
    if (!existing) {
      res.status(404).json({ error: 'Plan not found.' });
      return;
    }
    const input = normalizePlanInput(req.body, existing);
    db.prepare(`
      UPDATE plans SET kind = ?, name = ?, blurb = ?, tag = ?, valueDays = ?, link = ?, sizeGb = ?, fileCount = ?, description = ?, pricePkr = ?, active = ?, sortOrder = ?, updatedAt = ?
      WHERE id = ?
    `).run(
      input.kind,
      input.name,
      input.blurb,
      input.tag,
      input.valueDays,
      input.link,
      input.sizeGb,
      input.fileCount,
      input.description,
      input.pricePkr,
      input.active,
      input.sortOrder,
      Date.now(),
      planId
    );
    broadcastSseEvent('plans_updated', { planId });
    res.json({ plan: planView(getPlan(planId)!, true, true) });
  });

  app.delete('/api/admin/plans/:id', requireAdmin, (req, res) => {
    const planId = Number(req.params.id);
    const existing = getPlan(planId);
    if (!existing) {
      res.status(404).json({ error: 'Plan not found.' });
      return;
    }
    const owned = db.prepare('SELECT COUNT(*) AS cnt FROM unlocks WHERE planId = ?').get(planId) as { cnt: number };
    if (owned.cnt > 0) {
      // Somebody paid for this folder: hide it instead of erasing their unlock record.
      db.prepare('UPDATE plans SET active = 0, updatedAt = ? WHERE id = ?').run(Date.now(), planId);
      broadcastSseEvent('plans_updated', { planId });
      res.json({ ok: true, hidden: true });
      return;
    }
    db.prepare('DELETE FROM plans WHERE id = ?').run(planId);
    if (existing.imageUrl) deleteMediaFile(existing.imageUrl);
    for (const url of parseUrlList(existing.imageUrls)) deleteMediaFile(url);
    broadcastSseEvent('plans_updated', { planId });
    res.json({ ok: true, hidden: false });
  });

  // Gallery: portfolio images the admin uploads, shown on the customer Gallery tab
  const deleteMediaFile = (imageUrl: string): void => {
    const name = path.basename(decodeURIComponent(imageUrl.split('/').pop() || ''));
    if (!name) return;
    const resolved = path.resolve(MEDIA_DIR, name);
    if (!resolved.startsWith(MEDIA_DIR + path.sep) || !fs.existsSync(resolved)) return;
    try {
      fs.unlinkSync(resolved);
    } catch {
      // A busy file only costs disk space; the record is already gone.
    }
  };

  function filesFor(req: express.Request, field: string): Express.Multer.File[] {
    const bag = req.files as Record<string, Express.Multer.File[]> | undefined;
    return bag?.[field] ?? [];
  }

  function mediaUrlFor(file: Express.Multer.File): string {
    return `/api/media/${encodeURIComponent(file.filename)}`;
  }

  app.post('/api/admin/gallery', requireAdmin, galleryUpload, (req, res) => {
    const title = String(req.body?.title || '').trim().slice(0, 80);
    const caption = String(req.body?.caption || '').trim().slice(0, 240) || null;
    const active = String(req.body?.active ?? '1') === '0' ? 0 : 1;
    const sortOrder = Math.max(0, Math.round(Number(req.body?.sortOrder) || 0));
    const cover = filesFor(req, 'image')[0];
    const extras = filesFor(req, 'extras');

    const discard = () => {
      if (cover) deleteMediaFile(cover.filename);
      for (const f of extras) deleteMediaFile(f.filename);
    };
    if (!title) {
      discard();
      res.status(400).json({ error: 'Give the image a title.' });
      return;
    }
    if (!cover) {
      discard();
      res.status(400).json({ error: 'Choose an image to upload.' });
      return;
    }

    const now = Date.now();
    const imageUrl = mediaUrlFor(cover);
    const info = db
      .prepare(
        'INSERT INTO gallery_items (title, caption, imageUrl, mediaUrls, active, sortOrder, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(title, caption, imageUrl, extras.length ? JSON.stringify(extras.map(mediaUrlFor)) : null, active, sortOrder, now, now);
    const created = getGallery(Number(info.lastInsertRowid))!;
    broadcastSseEvent('gallery_updated', { itemId: created.id });
    res.status(201).json({ item: galleryView(created) });
  });

  app.put('/api/admin/gallery/:id', requireAdmin, galleryUpload, (req, res) => {
    const itemId = Number(req.params.id);
    const existing = getGallery(itemId);
    if (!existing) {
      res.status(404).json({ error: 'Gallery image not found.' });
      return;
    }

    const title = String(req.body?.title ?? existing.title).trim().slice(0, 80) || existing.title;
    const caption =
      req.body?.caption === undefined ? existing.caption : String(req.body.caption).trim().slice(0, 240) || null;
    const active = req.body?.active === undefined ? existing.active : String(req.body.active) === '0' ? 0 : 1;
    const sortOrder =
      req.body?.sortOrder === undefined ? existing.sortOrder : Math.max(0, Math.round(Number(req.body.sortOrder) || 0));
    const cover = filesFor(req, 'image')[0];
    const extras = filesFor(req, 'extras');
    const imageUrl = cover ? mediaUrlFor(cover) : existing.imageUrl;
    const mediaUrls = [...parseUrlList(existing.mediaUrls), ...extras.map(mediaUrlFor)];

    db.prepare(
      'UPDATE gallery_items SET title = ?, caption = ?, imageUrl = ?, mediaUrls = ?, active = ?, sortOrder = ?, updatedAt = ? WHERE id = ?'
    ).run(
      title,
      caption,
      imageUrl,
      mediaUrls.length ? JSON.stringify(mediaUrls) : null,
      active,
      sortOrder,
      Date.now(),
      itemId
    );
    if (cover) deleteMediaFile(existing.imageUrl);

    const updated = getGallery(itemId)!;
    broadcastSseEvent('gallery_updated', { itemId });
    res.json({ item: galleryView(updated) });
  });

  app.delete('/api/admin/gallery/:id/media', requireAdmin, (req, res) => {
    const itemId = Number(req.params.id);
    const existing = getGallery(itemId);
    if (!existing) {
      res.status(404).json({ error: 'Gallery image not found.' });
      return;
    }
    const url = String(req.body?.url || '');
    const mediaUrls = parseUrlList(existing.mediaUrls);
    if (!mediaUrls.includes(url)) {
      res.status(404).json({ error: 'That photo is not part of this item.' });
      return;
    }
    const next = mediaUrls.filter((u) => u !== url);
    db.prepare('UPDATE gallery_items SET mediaUrls = ?, updatedAt = ? WHERE id = ?').run(
      next.length ? JSON.stringify(next) : null,
      Date.now(),
      itemId
    );
    deleteMediaFile(url);
    broadcastSseEvent('gallery_updated', { itemId });
    res.json({ item: galleryView(getGallery(itemId)!) });
  });

  app.delete('/api/admin/gallery/:id', requireAdmin, (req, res) => {
    const itemId = Number(req.params.id);
    const existing = getGallery(itemId);
    if (!existing) {
      res.status(404).json({ error: 'Gallery image not found.' });
      return;
    }
    db.prepare('DELETE FROM gallery_items WHERE id = ?').run(itemId);
    deleteMediaFile(existing.imageUrl);
    for (const url of parseUrlList(existing.mediaUrls)) deleteMediaFile(url);
    broadcastSseEvent('gallery_updated', { itemId });
    res.json({ ok: true });
  });

  // Folder cover image, uploaded on its own so the JSON plan form keeps working unchanged
  app.post('/api/admin/plans/:id/image', requireAdmin, mediaUpload.single('image'), (req, res) => {
    const planId = Number(req.params.id);
    const existing = getPlan(planId);
    if (!existing) {
      if (req.file) deleteMediaFile(req.file.filename);
      res.status(404).json({ error: 'Plan not found.' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Choose an image to upload.' });
      return;
    }
    const imageUrl = `/api/media/${encodeURIComponent(req.file.filename)}`;
    db.prepare('UPDATE plans SET imageUrl = ?, updatedAt = ? WHERE id = ?').run(imageUrl, Date.now(), planId);
    if (existing.imageUrl) deleteMediaFile(existing.imageUrl);
    broadcastSseEvent('plans_updated', { planId });
    res.json({ plan: planView(getPlan(planId)!, true, true) });
  });

  app.delete('/api/admin/plans/:id/image', requireAdmin, (req, res) => {
    const planId = Number(req.params.id);
    const existing = getPlan(planId);
    if (!existing) {
      res.status(404).json({ error: 'Plan not found.' });
      return;
    }
    db.prepare('UPDATE plans SET imageUrl = NULL, updatedAt = ? WHERE id = ?').run(Date.now(), planId);
    if (existing.imageUrl) deleteMediaFile(existing.imageUrl);
    broadcastSseEvent('plans_updated', { planId });
    res.json({ plan: planView(getPlan(planId)!, true, true) });
  });

  // Extra shots of a folder: what the customer sees when tapping the cover.
  app.post('/api/admin/plans/:id/images', requireAdmin, mediaUpload.array('images', 8), (req, res) => {
    const planId = Number(req.params.id);
    const existing = getPlan(planId);
    if (!existing) {
      for (const f of (req.files as Express.Multer.File[] | undefined) ?? []) deleteMediaFile(f.filename);
      res.status(404).json({ error: 'Plan not found.' });
      return;
    }
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (!files.length) {
      res.status(400).json({ error: 'Choose at least one image to upload.' });
      return;
    }
    const next = [...parseUrlList(existing.imageUrls), ...files.map((f) => `/api/media/${encodeURIComponent(f.filename)}`)].slice(0, 12);
    db.prepare('UPDATE plans SET imageUrls = ?, updatedAt = ? WHERE id = ?').run(JSON.stringify(next), Date.now(), planId);
    broadcastSseEvent('plans_updated', { planId });
    res.json({ plan: planView(getPlan(planId)!, true, true) });
  });

  app.delete('/api/admin/plans/:id/images', requireAdmin, (req, res) => {
    const planId = Number(req.params.id);
    const existing = getPlan(planId);
    if (!existing) {
      res.status(404).json({ error: 'Plan not found.' });
      return;
    }
    const url = String(req.body?.url || '');
    const urls = parseUrlList(existing.imageUrls);
    if (!urls.includes(url)) {
      res.status(404).json({ error: 'That image is not part of this folder.' });
      return;
    }
    const next = urls.filter((u) => u !== url);
    db.prepare('UPDATE plans SET imageUrls = ?, updatedAt = ? WHERE id = ?').run(
      next.length ? JSON.stringify(next) : null,
      Date.now(),
      planId
    );
    deleteMediaFile(url);
    broadcastSseEvent('plans_updated', { planId });
    res.json({ plan: planView(getPlan(planId)!, true, true) });
  });

  app.put('/api/admin/channels', requireAdmin, (req, res) => {
    const current = getWalletConfig();
    const rawChannels = Array.isArray(req.body?.channels) ? (req.body.channels as Partial<DepositChannel>[]) : [];
    const channels: DepositChannel[] = rawChannels.slice(0, 12).map((c, i) => ({
      id: String(c.id || `ch${i + 1}`).trim().slice(0, 24) || `ch${i + 1}`,
      name: String(c.name || `Channel ${i + 1}`).trim().slice(0, 40),
      holder: String(c.holder || '').trim().slice(0, 60),
      number: String(c.number || '').trim().slice(0, 60),
      bonusPct: Math.max(-50, Math.min(50, Number(c.bonusPct) || 0)),
      instructions: (Array.isArray(c.instructions) ? c.instructions : []).slice(0, 6).map((s) => String(s).trim().slice(0, 200)).filter(Boolean),
      active: c.active !== false,
    }));
    if (channels.length === 0) {
      res.status(400).json({ error: 'Keep at least one deposit channel.' });
      return;
    }
    const currency = String(req.body?.currency ?? current.currency).trim().slice(0, 8) || 'Rs';
    const next = { currency, channels };
    setWalletConfig(next);
    broadcastSseEvent('groups_updated', { channels: true });
    res.json({ ok: true, ...next });
  });

  app.post('/api/admin/upload', requireAdmin, mediaUpload.single('file'), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'No media file uploaded.' });
      return;
    }
    res.json({
      url: `/api/media/${encodeURIComponent(req.file.filename)}`,
      mimeType: req.file.mimetype,
    });
  });

  app.post('/api/admin/fetch-whatsapp-meta', requireAdmin, async (req, res) => {
    const rawLink = String(req.body?.inviteLink || '').trim();
    const validInviteUrl = isAllowedWhatsAppInviteUrl(rawLink);
    if (!validInviteUrl) {
      res.status(400).json({
        error: 'Enter a valid WhatsApp group invite link (https://chat.whatsapp.com/...).',
      });
      return;
    }

    try {
      const response = await fetch(validInviteUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
        headers: {
          'User-Agent': 'WhatsApp/2.24.20 A',
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });

      let html = '';
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (location) {
          const redirUrl = new URL(location, validInviteUrl);
          if (
            redirUrl.protocol === 'https:' &&
            (redirUrl.hostname === 'chat.whatsapp.com' || redirUrl.hostname === 'www.whatsapp.com')
          ) {
            const follow = await fetch(redirUrl.toString(), {
              redirect: 'manual',
              signal: AbortSignal.timeout(8000),
              headers: {
                'User-Agent': 'Mozilla/5.0 (compatible; LinkPreview/1.0)',
                Accept: 'text/html',
              },
            });
            html = await follow.text();
          }
        }
      } else {
        html = await response.text();
      }

      const rawTitle =
        extractMetaTag(html, 'property', 'og:title') ||
        extractMetaTag(html, 'name', 'twitter:title') ||
        '';
      const cleanedName =
        rawTitle && !/^whatsapp group invite$/i.test(rawTitle) ? rawTitle : null;

      const rawImage =
        extractMetaTag(html, 'property', 'og:image') ||
        extractMetaTag(html, 'name', 'twitter:image') ||
        null;

      let cachedImageUrl: string | null = null;
      if (rawImage) {
        try {
          const imgUrl = new URL(rawImage);
          if (imgUrl.protocol === 'https:' && isAllowedWhatsAppMediaHost(imgUrl.hostname)) {
            const imgRes = await fetch(imgUrl.toString(), {
              redirect: 'manual',
              signal: AbortSignal.timeout(8000),
            });
            const contentType = imgRes.headers.get('content-type') || '';
            const mime = contentType.split(';')[0].trim().toLowerCase();
            if (imgRes.ok && ALLOWED_IMAGE_MIME.has(mime)) {
              const arrayBuf = await imgRes.arrayBuffer();
              if (arrayBuf.byteLength > 0 && arrayBuf.byteLength <= 5 * 1024 * 1024) {
                const ext = makeExtensionFromMime(mime);
                const filename = `wa_logo_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`;
                const dest = path.resolve(MEDIA_DIR, filename);
                if (dest.startsWith(MEDIA_DIR + path.sep)) {
                  fs.writeFileSync(dest, Buffer.from(arrayBuf));
                  cachedImageUrl = `/api/media/${encodeURIComponent(filename)}`;
                }
              }
            }
          }
        } catch {
          // Ignore image cache error; still return fetched group name if available
        }
      }

      if (!cleanedName && !cachedImageUrl) {
        res.status(422).json({
          error:
            'WhatsApp did not return a group name or logo for this invite link. Check that the link is active or enter details manually.',
        });
        return;
      }

      res.json({
        name: cleanedName,
        imageUrl: cachedImageUrl,
      });
    } catch {
      res.status(502).json({
        error: 'Could not reach WhatsApp to fetch group info right now. You can enter the name and image manually.',
      });
    }
  });

  app.put('/api/admin/groups', requireAdmin, async (req, res) => {
    const currentPremium = getPremiumGroup();
    const currentDemo = getDemoGroup();
    const body = req.body as {
      premiumGroup?: Partial<PremiumGroupConfig>;
      demoGroup?: Partial<DemoGroupConfig>;
      downtimeSince?: number | null;
      confirmNoDowntime?: boolean;
    };

    const nextPremium: PremiumGroupConfig = {
      ...currentPremium,
      name: String(body.premiumGroup?.name ?? currentPremium.name).trim() || currentPremium.name,
      imageUrl: sanitizeHttpUrl(String(body.premiumGroup?.imageUrl ?? currentPremium.imageUrl)) || currentPremium.imageUrl,
      inviteLink: sanitizeHttpUrl(String(body.premiumGroup?.inviteLink ?? currentPremium.inviteLink)) || currentPremium.inviteLink,
      pricePkr: Math.max(0, Number(body.premiumGroup?.pricePkr ?? currentPremium.pricePkr) || 1000),
      durationDays: Math.max(1, Math.min(365, Number(body.premiumGroup?.durationDays ?? currentPremium.durationDays) || 30)),
      easypaisaName: String(body.premiumGroup?.easypaisaName ?? currentPremium.easypaisaName).trim() || currentPremium.easypaisaName,
      easypaisaNumber: String(body.premiumGroup?.easypaisaNumber ?? currentPremium.easypaisaNumber).trim() || currentPremium.easypaisaNumber,
      linkUpdatedAt: currentPremium.linkUpdatedAt,
    };

    const linkChanged = nextPremium.inviteLink !== currentPremium.inviteLink;
    if (linkChanged) {
      nextPremium.linkUpdatedAt = Date.now();
    }

    const nextDemo: DemoGroupConfig = {
      ...currentDemo,
      name: String(body.demoGroup?.name ?? currentDemo.name).trim() || currentDemo.name,
      imageUrl: sanitizeHttpUrl(String(body.demoGroup?.imageUrl ?? currentDemo.imageUrl)) || currentDemo.imageUrl,
      inviteLink: sanitizeHttpUrl(String(body.demoGroup?.inviteLink ?? currentDemo.inviteLink)) || currentDemo.inviteLink,
    };

    setSetting('premium_group', nextPremium);
    setSetting('demo_group', nextDemo);

    let resumedCount = 0;
    let creditedMs = 0;
    let creditedCount = 0;
    let graceCount = 0;
    let downtimeUncounted = false;

    if (linkChanged) {
      if (currentPremium.isDown) {
        // A link saved while the group is marked down closes the downtime window first.
        const resumed = resumeAllPausedMembershipsTx('Replacement group link saved from settings.');
        resumedCount = resumed.affectedCount;
      } else {
        const sinceMs = Number(body.downtimeSince);
        const choseNoDowntime = body.confirmNoDowntime === true;
        if (Number.isFinite(sinceMs) && sinceMs > 0 && sinceMs < Date.now()) {
          const credited = creditDowntimeTx(
            sinceMs,
            'Group link replaced without a prior pause — recorded downtime credited.'
          );
          creditedCount = credited.affectedCount;
          creditedMs = credited.creditedMs;
        } else if (!choseNoDowntime) {
          const open = db
            .prepare(
              `SELECT COUNT(*) AS cnt FROM memberships
               WHERE paymentStatus = 'approved' AND membershipStatus IN ('active', 'paused', 'awaiting')`
            )
            .get() as { cnt: number };
          downtimeUncounted = open.cnt > 0;
        }
      }

      if (!getPremiumGroup().isDown) {
        // Every member now has 48h to open the new link; otherwise the clock restarts on its own.
        const grace = grantLinkGraceTx();
        graceCount = grace.affectedCount;
      }
    }

    if (linkChanged) {
      await notifyLinkUpdated();
    }

    const publishedGroup = getPremiumGroup();
    broadcastSseEvent('groups_updated', { linkChanged });
    broadcastSseEvent('membership_updated', { reason: linkChanged ? 'link_updated' : 'settings_updated' });
    res.json({
      premiumGroup: publishedGroup,
      demoGroup: nextDemo,
      linkChanged,
      resumedCount,
      creditedCount,
      creditedDays: Number((creditedMs / MS_PER_DAY).toFixed(2)),
      graceCount,
      graceHours: Math.round(LINK_GRACE_MS / 3600000),
      downtimeUncounted,
    });
  });

  app.post('/api/admin/groups/pause', requireAdmin, async (req, res) => {
    const note = String(req.body?.note || 'WhatsApp group unavailable — countdown paused by admin.').trim();
    const result = pauseAllActiveMembershipsTx(note);

    if (result.affectedTokens.length > 0) {
      await sendNotificationToTokens(result.affectedTokens, {
        title: 'Group Temporarily Down — Countdown Paused',
        body: 'Your remaining membership days are frozen and safe. No days will be deducted while the group is restored.',
        url: '/',
        tag: 'group-paused',
        type: 'paused',
      });
    }

    broadcastSseEvent('groups_updated', { isDown: true });
    broadcastSseEvent('membership_updated', { reason: 'paused' });
    res.json({ ok: true, ...result });
  });

  app.post('/api/admin/groups/resume', requireAdmin, async (req, res) => {
    const note = String(req.body?.note || 'Replacement WhatsApp group restored — countdown resumed.').trim();
    const newInviteLink = req.body?.inviteLink ? sanitizeHttpUrl(String(req.body.inviteLink)) : '';

    if (newInviteLink) {
      const current = getPremiumGroup();
      const linkChanged = newInviteLink !== current.inviteLink;
      setSetting<PremiumGroupConfig>('premium_group', {
        ...current,
        inviteLink: newInviteLink,
        linkUpdatedAt: Date.now(),
        // A brand new link nobody has opened: keep those members frozen for the 48h window.
        linkSeq: linkChanged ? current.linkSeq + 1 : current.linkSeq,
      });
    }

    const result = resumeAllPausedMembershipsTx(note);
    const updatedGroup = getPremiumGroup();

    if (result.affectedTokens.length > 0) {
      await sendNotificationToTokens(result.affectedTokens, {
        title: 'Group Restored — Tap to Join',
        body: 'Your WhatsApp group link has been updated and your countdown has resumed from where it stopped.',
        url: updatedGroup.inviteLink,
        tag: 'group-resumed',
        type: 'resumed',
      });
    }

    broadcastSseEvent('groups_updated', { isDown: false });
    broadcastSseEvent('membership_updated', { reason: 'resumed' });
    res.json({ ok: true, ...result, premiumGroup: updatedGroup });
  });

  app.post('/api/admin/members/:id/approve', requireAdmin, async (req, res) => {
    const memberId = Number(req.params.id);
    if (!Number.isFinite(memberId)) {
      res.status(400).json({ error: 'Invalid member ID.' });
      return;
    }

    try {
      const { member, wasPaused } = approveMembershipTx(memberId);
      const group = getPremiumGroup();

      await sendNotificationToTokens([member.token], {
        title: 'Membership Approved!',
        body: wasPaused
          ? 'Your payment is approved! Sign in and tap JOIN — your clock is paused until the group link is restored.'
          : 'Your Easypaisa payment is approved. Sign in and tap JOIN — your 30 days start when you join the group.',
        url: '/',
        tag: 'approved',
        type: 'approved',
      });

      broadcastSseEvent('membership_updated', { token: member.token, status: member.membershipStatus });
      res.json({ membership: computeMemberSnapshot(member, group) });
    } catch (err: unknown) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Approval failed.' });
    }
  });

  app.post('/api/admin/members/:id/reject', requireAdmin, async (req, res) => {
    const memberId = Number(req.params.id);
    const reason = String(req.body?.reason || 'Payment screenshot could not be verified.').trim();
    if (!Number.isFinite(memberId)) {
      res.status(400).json({ error: 'Invalid member ID.' });
      return;
    }

    try {
      const member = rejectMembershipTx(memberId, reason);
      await sendNotificationToTokens([member.token], {
        title: 'Payment Verification Update',
        body: `Your payment was not approved: ${reason}`,
        url: '/',
        tag: 'rejected',
        type: 'rejected',
      });
      broadcastSseEvent('membership_updated', { token: member.token, status: 'rejected' });
      res.json({ membership: computeMemberSnapshot(member) });
    } catch (err: unknown) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Rejection failed.' });
    }
  });

  app.post('/api/admin/members/:id/extend', requireAdmin, async (req, res) => {
    const memberId = Number(req.params.id);
    const days = Number(req.body?.days);
    if (!Number.isFinite(memberId) || !Number.isFinite(days) || days < 1 || days > 365) {
      res.status(400).json({ error: 'Provide a valid number of days (1–365).' });
      return;
    }

    try {
      const member = extendMembershipTx(memberId, days);
      await sendNotificationToTokens([member.token], {
        title: `Membership Extended (+${days} Days)`,
        body: `An admin added ${days} active day(s) to your VIP WhatsApp pass.`,
        url: '/',
        tag: 'extended',
        type: 'extended',
      });
      broadcastSseEvent('membership_updated', { token: member.token, status: member.membershipStatus });
      res.json({ membership: computeMemberSnapshot(member) });
    } catch (err: unknown) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Extension failed.' });
    }
  });

  app.post('/api/admin/members/:id/revoke', requireAdmin, async (req, res) => {
    const memberId = Number(req.params.id);
    if (!Number.isFinite(memberId)) {
      res.status(400).json({ error: 'Invalid member ID.' });
      return;
    }

    try {
      const member = revokeMembershipTx(memberId);
      await sendNotificationToTokens([member.token], {
        title: 'Membership Revoked',
        body: 'Your VIP WhatsApp membership access has been revoked by the administrator.',
        url: '/',
        tag: 'revoked',
        type: 'revoked',
      });
      broadcastSseEvent('membership_updated', { token: member.token, status: 'revoked' });
      res.json({ membership: computeMemberSnapshot(member) });
    } catch (err: unknown) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Revocation failed.' });
    }
  });

  app.post('/api/admin/notifications/send', requireAdmin, async (req, res) => {
    const title = String(req.body?.title || '').trim();
    const body = String(req.body?.body || '').trim();
    const target = req.body?.target === 'ALL_SUBSCRIBERS' ? 'ALL_SUBSCRIBERS' : 'ALL_ACTIVE';

    if (!title || !body) {
      res.status(400).json({ error: 'Notification title and message are required.' });
      return;
    }

    const result = await sendNotificationToTokens(target, {
      title,
      body,
      url: '/',
      tag: `broadcast-${Date.now()}`,
      type: 'broadcast',
    });

    res.json({ ok: true, ...result });
  });

  app.post('/api/admin/posts', requireAdmin, async (req, res) => {
    const title = String(req.body?.title || '').trim();
    const body = String(req.body?.body || '').trim();
    const type = ['video', 'tutorial', 'image', 'text'].includes(req.body?.type)
      ? (req.body.type as PostRow['type'])
      : 'text';
    const mediaUrl = req.body?.mediaUrl ? sanitizeHttpUrl(String(req.body.mediaUrl)) : null;
    const scheduledAtRaw = req.body?.scheduledAt ? Number(req.body.scheduledAt) : null;

    if (!title || !body) {
      res.status(400).json({ error: 'Post title and description are required.' });
      return;
    }

    const now = Date.now();
    const isScheduled = Boolean(scheduledAtRaw && scheduledAtRaw > now + 15_000);
    const status = isScheduled ? 'scheduled' : 'published';

    const info = db
      .prepare(`
        INSERT INTO posts (title, body, type, mediaUrl, status, scheduledAt, publishedAt, createdAt, updatedAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(title, body, type, mediaUrl, status, isScheduled ? scheduledAtRaw : null, isScheduled ? null : now, now, now);

    const created = db.prepare('SELECT * FROM posts WHERE id = ?').get(info.lastInsertRowid) as PostRow;

    if (status === 'published') {
      await sendNotificationToTokens('ALL_SUBSCRIBERS', {
        title: `New ${type === 'video' ? 'Video' : type === 'tutorial' ? 'Tutorial' : 'Update'}: ${title}`,
        body: body.slice(0, 120),
        url: '/#updates',
        tag: `post-${created.id}`,
        type: 'content',
      });
    }

    broadcastSseEvent('posts_updated', { postId: created.id });
    res.status(201).json({ post: created });
  });

  app.put('/api/admin/posts/:id', requireAdmin, async (req, res) => {
    const postId = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId) as PostRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }

    const now = Date.now();
    const title = String(req.body?.title ?? existing.title).trim() || existing.title;
    const body = String(req.body?.body ?? existing.body).trim() || existing.body;
    const type = ['video', 'tutorial', 'image', 'text'].includes(req.body?.type)
      ? (req.body.type as PostRow['type'])
      : existing.type;
    const mediaUrl =
      req.body?.mediaUrl !== undefined
        ? req.body.mediaUrl
          ? sanitizeHttpUrl(String(req.body.mediaUrl))
          : null
        : existing.mediaUrl;

    const scheduledAt =
      req.body?.scheduledAt !== undefined
        ? req.body.scheduledAt
          ? Number(req.body.scheduledAt)
          : null
        : existing.scheduledAt;

    const publishNow = req.body?.status === 'published' || (scheduledAt !== null && scheduledAt <= now);
    const nextStatus = publishNow ? 'published' : scheduledAt ? 'scheduled' : existing.status;
    const publishedAt = nextStatus === 'published' ? existing.publishedAt || now : null;

    db.prepare(`
      UPDATE posts
      SET title = ?, body = ?, type = ?, mediaUrl = ?, status = ?, scheduledAt = ?, publishedAt = ?, updatedAt = ?
      WHERE id = ?
    `).run(title, body, type, mediaUrl, nextStatus, nextStatus === 'scheduled' ? scheduledAt : null, publishedAt, now, postId);

    const updated = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId) as PostRow;
    if (existing.status === 'scheduled' && updated.status === 'published') {
      await sendNotificationToTokens('ALL_SUBSCRIBERS', {
        title: `New Update: ${updated.title}`,
        body: updated.body.slice(0, 120),
        url: '/#updates',
        tag: `post-${updated.id}`,
        type: 'content',
      });
    }

    broadcastSseEvent('posts_updated', { postId: updated.id });
    res.json({ post: updated });
  });

  app.delete('/api/admin/posts/:id', requireAdmin, (req, res) => {
    const postId = Number(req.params.id);
    db.prepare('DELETE FROM posts WHERE id = ?').run(postId);
    broadcastSseEvent('posts_updated', { deletedId: postId });
    res.json({ ok: true });
  });

  // Error handler for Multer / JSON errors
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(400).json({ error: err.message || 'Invalid request.' });
  });

  // Vite middleware in dev, static dist in production
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Unknown API endpoint.' });
  });
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`LimeCircle server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
