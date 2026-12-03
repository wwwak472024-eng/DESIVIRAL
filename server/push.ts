import type { Response } from 'express';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof import('web-push');
import {
  MS_PER_DAY,
  resumeGraceLapsedTx,
  syncExpiredMemberships,
} from './countdown.ts';
import {
  db,
  getPremiumGroup,
  getSetting,
  type MembershipRow,
  type PostRow,
  type VapidConfig,
} from './db.ts';

const vapid = getSetting<VapidConfig>('vapid_keys')!;
webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);

export function getPublicVapidKey(): string {
  return vapid.publicKey;
}

// SSE connected client registry for instant cross-device updates
const sseClients = new Set<Response>();

export function registerSseClient(res: Response): void {
  sseClients.add(res);
  res.on('close', () => {
    sseClients.delete(res);
  });
}

export function broadcastSseEvent(event: string, data: Record<string, unknown> = {}): void {
  const payload = `event: ${event}\ndata: ${JSON.stringify({ ...data, serverTime: Date.now() })}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

interface PushSubRow {
  id: number;
  endpoint: string;
  keysJson: string;
  membershipToken: string | null;
}

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  type?: string;
}

export async function sendNotificationToTokens(
  tokens: string[] | 'ALL_ACTIVE' | 'ALL_SUBSCRIBERS',
  payload: PushPayload
): Promise<{ delivered: number; logged: number }> {
  const now = Date.now();
  let subs: PushSubRow[] = [];

  if (tokens === 'ALL_SUBSCRIBERS') {
    subs = db.prepare('SELECT * FROM push_subscriptions').all() as PushSubRow[];
    db.prepare(`
      INSERT INTO notifications (targetToken, title, body, url, type, createdAt)
      VALUES (NULL, ?, ?, ?, ?, ?)
    `).run(payload.title, payload.body, payload.url || '/', payload.type || 'info', now);
  } else if (tokens === 'ALL_ACTIVE') {
    const activeMembers = db
      .prepare("SELECT token FROM memberships WHERE membershipStatus IN ('active', 'paused')")
      .all() as { token: string }[];
    const activeSet = activeMembers.map((m) => m.token);

    if (activeSet.length > 0) {
      const placeholders = activeSet.map(() => '?').join(',');
      subs = db
        .prepare(`SELECT * FROM push_subscriptions WHERE membershipToken IN (${placeholders})`)
        .all(...activeSet) as PushSubRow[];

      const insertNotif = db.prepare(`
        INSERT INTO notifications (targetToken, title, body, url, type, createdAt)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (const t of activeSet) {
        insertNotif.run(t, payload.title, payload.body, payload.url || '/', payload.type || 'info', now);
      }
    }
  } else if (tokens.length > 0) {
    const placeholders = tokens.map(() => '?').join(',');
    subs = db
      .prepare(`SELECT * FROM push_subscriptions WHERE membershipToken IN (${placeholders})`)
      .all(...tokens) as PushSubRow[];

    const insertNotif = db.prepare(`
      INSERT INTO notifications (targetToken, title, body, url, type, createdAt)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const t of tokens) {
      insertNotif.run(t, payload.title, payload.body, payload.url || '/', payload.type || 'info', now);
    }
  }

  let delivered = 0;
  const serialized = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url || '/',
    tag: payload.tag || 'limecircle-update',
  });

  await Promise.all(
    subs.map(async (sub) => {
      try {
        const keys = JSON.parse(sub.keysJson) as { p256dh: string; auth: string };
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys,
          },
          serialized
        );
        delivered += 1;
      } catch (err: unknown) {
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(sub.id);
        }
      }
    })
  );

  broadcastSseEvent('notification', { title: payload.title, body: payload.body });
  return { delivered, logged: subs.length };
}

export async function notifyLinkUpdated(): Promise<void> {
  const group = getPremiumGroup();
  const approved = db
    .prepare("SELECT token FROM memberships WHERE paymentStatus = 'approved'")
    .all() as { token: string }[];
  if (approved.length === 0) return;

  await sendNotificationToTokens(approved.map((m) => m.token), {
    title: `${group.name} — New Group Link`,
    body: 'Open the new link within 48 hours to keep your countdown frozen. After that the clock resumes automatically.',
    url: '/',
    tag: 'link-updated',
    type: 'link_updated',
  });
}

let schedulerStarted = false;

export function startBackgroundScheduler(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;

  setInterval(async () => {
    const now = Date.now();

    // 1. Publish due scheduled posts
    const duePosts = db
      .prepare("SELECT * FROM posts WHERE status = 'scheduled' AND scheduledAt IS NOT NULL AND scheduledAt <= ?")
      .all(now) as PostRow[];

    for (const post of duePosts) {
      db.prepare(`
        UPDATE posts
        SET status = 'published', publishedAt = ?, updatedAt = ?
        WHERE id = ?
      `).run(now, now, post.id);

      await sendNotificationToTokens('ALL_SUBSCRIBERS', {
        title: `New Update: ${post.title}`,
        body: post.body.slice(0, 120),
        url: '/#updates',
        tag: `post-${post.id}`,
        type: 'content',
      });
      broadcastSseEvent('posts_updated', { postId: post.id });
    }

    // 2. Sync expired memberships & send near-expiry alerts (<= 3 days remaining)
    const expiredChanges = syncExpiredMemberships(now);
    if (expiredChanges > 0) {
      broadcastSseEvent('membership_updated', { reason: 'expired' });
    }

    const nearExpiryThreshold = now + 3 * MS_PER_DAY;
    const nearExpiryMembers = db
      .prepare(
        `SELECT * FROM memberships
         WHERE membershipStatus = 'active'
           AND expiresAt IS NOT NULL
           AND expiresAt > ?
           AND expiresAt <= ?
           AND expiryWarningSentAt IS NULL`
      )
      .all(now, nearExpiryThreshold) as MembershipRow[];

    for (const member of nearExpiryMembers) {
      db.prepare('UPDATE memberships SET expiryWarningSentAt = ? WHERE id = ?').run(now, member.id);
      const daysLeft = Math.max(1, Math.ceil(((member.expiresAt ?? now) - now) / MS_PER_DAY));
      await sendNotificationToTokens([member.token], {
        title: 'Membership Expiring Soon',
        body: `Your premium WhatsApp pass expires in ${daysLeft} day${daysLeft === 1 ? '' : 's'}. Renew anytime to keep access.`,
        url: '/',
        tag: 'expiry-warning',
        type: 'expiry_warning',
      });
    }
    // 3. Close 48h join windows that ran out while the member ignored the new link
    const lapsed = resumeGraceLapsedTx(now);
    if (lapsed.affectedCount > 0) {
      broadcastSseEvent('membership_updated', { reason: 'grace_lapsed' });
      await sendNotificationToTokens(lapsed.affectedTokens, {
        title: 'Join Window Closed — Countdown Resumed',
        body: 'You did not open the new group link within 48 hours, so your remaining days are counting again.',
        url: '/',
        tag: 'grace-lapsed',
        type: 'grace_lapsed',
      });
    }
  }, 30_000);
}
