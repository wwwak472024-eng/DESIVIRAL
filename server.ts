import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import multer from 'multer';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  claimAdminPassword,
  extractBearerToken,
  isAdminClaimed,
  isEnvPasswordConfigured,
  requireAdmin,
  signAdminToken,
  verifyAdminToken,
  verifyPassword,
} from './server/auth.ts';
import {
  approveMembershipTx,
  computeMemberSnapshot,
  extendMembershipTx,
  pauseAllActiveMembershipsTx,
  rejectMembershipTx,
  resumeAllPausedMembershipsTx,
  revokeMembershipTx,
  syncExpiredMemberships,
} from './server/countdown.ts';
import {
  db,
  generateSecureToken,
  getDemoGroup,
  getPremiumGroup,
  MEDIA_DIR,
  SCREENSHOTS_DIR,
  setSetting,
  type DemoGroupConfig,
  type MembershipRow,
  type PostRow,
  type PremiumGroupConfig,
} from './server/db.ts';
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

const mediaUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, MEDIA_DIR),
    filename: (_req, file, cb) => {
      const ext = makeExtensionFromMime(file.mimetype);
      cb(null, `media_${Date.now()}_${crypto.randomBytes(8).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: 30 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MEDIA_MIME.has(file.mimetype)) {
      cb(new Error('Unsupported file format. Upload JPG, PNG, WEBP, GIF, MP4, or WEBM.'));
      return;
    }
    cb(null, true);
  },
});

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

function hashPin(pin: string): string {
  return crypto.createHash('sha256').update(`limecircle_pin:${pin.trim()}`).digest('hex');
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

  // Submit Easypaisa payment + screenshot (guest-friendly, no account required)
  app.post('/api/payments', screenshotUpload.single('screenshot'), (req, res) => {
    const customerName = String(req.body?.customerName || '').trim();
    const whatsappNumber = String(req.body?.whatsappNumber || '').trim();
    const recoveryEmail = String(req.body?.recoveryEmail || '').trim() || null;
    const recoveryPin = String(req.body?.recoveryPin || '').trim();

    if (customerName.length < 2 || customerName.length > 80) {
      if (req.file) fs.unlinkSync(req.file.path);
      res.status(400).json({ error: 'Please enter your full name (2–80 characters).' });
      return;
    }

    if (!/^[0-9+\-\s()]{7,20}$/.test(whatsappNumber)) {
      if (req.file) fs.unlinkSync(req.file.path);
      res.status(400).json({ error: 'Please enter a valid WhatsApp number.' });
      return;
    }

    if (!req.file) {
      res.status(400).json({ error: 'Please upload your Easypaisa payment screenshot.' });
      return;
    }

    const now = Date.now();
    const token = generateSecureToken();
    const pinHash = recoveryPin.length >= 4 ? hashPin(recoveryPin) : null;

    const info = db
      .prepare(`
        INSERT INTO memberships (
          token, customerName, whatsappNumber, recoveryEmail, recoveryPinHash,
          screenshotFile, paymentStatus, membershipStatus, createdAt, updatedAt
        )
        VALUES (?, ?, ?, ?, ?, ?, 'pending', 'pending', ?, ?)
      `)
      .run(token, customerName, whatsappNumber, recoveryEmail, pinHash, req.file.filename, now, now);

    db.prepare(`
      INSERT INTO membership_ledger (membershipId, eventType, deltaMs, note, createdAt)
      VALUES (?, 'submitted', 0, 'Easypaisa payment screenshot submitted for verification.', ?)
    `).run(info.lastInsertRowid, now);

    const created = db
      .prepare('SELECT * FROM memberships WHERE id = ?')
      .get(info.lastInsertRowid) as MembershipRow;

    broadcastSseEvent('admin_members_updated', { membershipId: created.id });

    res.status(201).json({
      token: created.token,
      membership: computeMemberSnapshot(created),
    });
  });

  // Lookup guest/member pass via cryptographic token
  app.get('/api/membership', (req, res) => {
    const token =
      (typeof req.headers['x-membership-token'] === 'string' && req.headers['x-membership-token'].trim()) ||
      (typeof req.query.token === 'string' && req.query.token.trim()) ||
      '';

    if (!token || !/^[a-f0-9]{24,96}$/i.test(token)) {
      res.status(400).json({ error: 'Valid membership access token is required.' });
      return;
    }

    const now = Date.now();
    syncExpiredMemberships(now);

    const row = db.prepare('SELECT * FROM memberships WHERE token = ?').get(token) as MembershipRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Membership pass not found.' });
      return;
    }

    const ledger = db
      .prepare('SELECT id, eventType, deltaMs, note, createdAt FROM membership_ledger WHERE membershipId = ? ORDER BY id DESC LIMIT 20')
      .all(row.id);

    const notifications = db
      .prepare(
        `SELECT id, title, body, url, type, createdAt
         FROM notifications
         WHERE targetToken IS NULL OR targetToken = ?
         ORDER BY id DESC LIMIT 20`
      )
      .all(row.token);

    res.json({
      serverTime: now,
      membership: computeMemberSnapshot(row, getPremiumGroup(), now),
      ledger,
      notifications,
    });
  });

  // Optional multi-device pass recovery via WhatsApp number + PIN or Email
  app.post('/api/membership/recover', (req, res) => {
    const whatsappNumber = String(req.body?.whatsappNumber || '').trim();
    const recoveryPin = String(req.body?.recoveryPin || '').trim();
    const recoveryEmail = String(req.body?.recoveryEmail || '').trim().toLowerCase();

    if (!whatsappNumber || (!recoveryPin && !recoveryEmail)) {
      res.status(400).json({ error: 'Enter your WhatsApp number and either your recovery PIN or email.' });
      return;
    }

    const normalizedDigits = whatsappNumber.replace(/\D/g, '');
    const candidates = db
      .prepare('SELECT * FROM memberships ORDER BY id DESC')
      .all() as MembershipRow[];

    const match = candidates.find((m) => {
      const mDigits = m.whatsappNumber.replace(/\D/g, '');
      if (mDigits !== normalizedDigits) return false;
      if (recoveryPin && m.recoveryPinHash && m.recoveryPinHash === hashPin(recoveryPin)) {
        return true;
      }
      if (recoveryEmail && m.recoveryEmail && m.recoveryEmail.toLowerCase() === recoveryEmail) {
        return true;
      }
      return false;
    });

    if (!match) {
      res.status(404).json({ error: 'No matching membership pass found for those recovery details.' });
      return;
    }

    res.json({
      token: match.token,
      membership: computeMemberSnapshot(match),
    });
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
    syncExpiredMemberships(now);

    const premiumGroup = getPremiumGroup();
    const demoGroup = getDemoGroup();
    const memberRows = db.prepare('SELECT * FROM memberships ORDER BY id DESC').all() as MembershipRow[];
    const downtimeLogs = db.prepare('SELECT * FROM downtime_logs ORDER BY id DESC LIMIT 30').all();
    const posts = db.prepare('SELECT * FROM posts ORDER BY id DESC').all() as PostRow[];
    const notifications = db.prepare('SELECT * FROM notifications ORDER BY id DESC LIMIT 40').all();
    const pushCountRow = db.prepare('SELECT COUNT(*) as cnt FROM push_subscriptions').get() as { cnt: number };

    res.json({
      serverTime: now,
      premiumGroup,
      demoGroup,
      members: memberRows.map((m) => ({
        ...computeMemberSnapshot(m, premiumGroup, now),
        screenshotUrl: `/api/screenshots/${encodeURIComponent(m.screenshotFile)}`,
        recoveryEmail: m.recoveryEmail,
      })),
      downtimeLogs,
      posts,
      notifications,
      pushSubscribersCount: pushCountRow.cnt,
    });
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

    if (linkChanged) {
      await notifyLinkUpdated();
    }

    broadcastSseEvent('groups_updated', { linkChanged });
    res.json({ premiumGroup: nextPremium, demoGroup: nextDemo, linkChanged });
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
      setSetting<PremiumGroupConfig>('premium_group', {
        ...current,
        inviteLink: newInviteLink,
        linkUpdatedAt: Date.now(),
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
          ? 'Your payment is approved! Your 30-day countdown is paused until the group link is restored.'
          : 'Your Easypaisa payment is approved. Tap to open your VIP WhatsApp group pass.',
        url: `/?token=${member.token}`,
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
        url: `/?token=${member.token}`,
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
        url: `/?token=${member.token}`,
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
        url: `/?token=${member.token}`,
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
