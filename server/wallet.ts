import {
  db,
  findChannel,
  generateSecureToken,
  getMembershipByUserId,
  getPlan,
  getUserById,
  getWalletConfig,
  parseUrlList,
  type DepositChannel,
  type DepositRow,
  type MembershipRow,
  type PlanRow,
} from './db.ts';
import { MS_PER_DAY, syncExpiredMemberships } from './countdown.ts';

export interface PlanView {
  id: number;
  kind: 'access' | 'pack';
  name: string;
  blurb: string | null;
  tag: string | null;
  valueDays: number | null;
  pricePkr: number;
  active: boolean;
  sortOrder: number;
  /** Folder (pack) details the customer sees before buying. */
  sizeGb: number | null;
  fileCount: number | null;
  description: string | null;
  /** Cover image for a folder, shown on the Folders page. */
  imageUrl: string | null;
  /** Extra shots of what the folder contains, opened from the cover. */
  imageUrls: string[];
  /** Only sent to the account that already owns the pack. */
  link?: string;
  unlocked?: boolean;
}

export function planView(plan: PlanRow, unlocked: boolean, revealLink: boolean): PlanView {
  const view: PlanView = {
    id: plan.id,
    kind: plan.kind,
    name: plan.name,
    blurb: plan.blurb,
    tag: plan.tag,
    valueDays: plan.valueDays,
    pricePkr: plan.pricePkr,
    active: plan.active === 1,
    sortOrder: plan.sortOrder,
    sizeGb: plan.sizeGb,
    fileCount: plan.fileCount,
    description: plan.description,
    imageUrl: plan.imageUrl,
    imageUrls: parseUrlList(plan.imageUrls),
    unlocked,
  };
  if (unlocked && revealLink && plan.link) view.link = plan.link;
  return view;
}

/** A wallet purchase needs a membership row even when the customer never uploaded a screenshot. */
function ensureMembershipForUserTx(userId: number, now: number): MembershipRow {
  const existing = getMembershipByUserId(userId);
  if (existing) return existing;

  const user = getUserById(userId);
  const info = db
    .prepare(`
      INSERT INTO memberships (
        token, userId, customerName, whatsappNumber,
        screenshotFile, paymentStatus, membershipStatus, createdAt, updatedAt
      )
      VALUES (?, ?, ?, ?, '', 'approved', 'awaiting', ?, ?)
    `)
    .run(generateSecureToken(), userId, user?.phone ?? String(userId), user?.phone ?? '', now, now);
  return db.prepare('SELECT * FROM memberships WHERE id = ?').get(info.lastInsertRowid) as MembershipRow;
}

function ledgerNote(memberId: number, eventType: string, deltaMs: number, note: string, now: number): void {
  db.prepare(`
    INSERT INTO membership_ledger (membershipId, eventType, deltaMs, note, createdAt)
    VALUES (?, ?, ?, ?, ?)
  `).run(memberId, eventType, deltaMs, note, now);
}

/** Adds days to the pass without starting the clock any earlier than the member's own JOIN tap. */
function grantDaysTx(member: MembershipRow, days: number, note: string, now: number): MembershipRow {
  const deltaMs = Math.max(0, Math.round(days * MS_PER_DAY));

  let status = member.membershipStatus;
  let expiresAt = member.expiresAt;
  let bankedMs = member.pausedRemainingMs;

  if (status === 'active' && expiresAt !== null && expiresAt > now) {
    expiresAt = expiresAt + deltaMs;
    bankedMs = null;
  } else if (status === 'paused' || status === 'awaiting') {
    bankedMs = Math.max(0, (bankedMs ?? 0) + deltaMs);
  } else {
    status = 'awaiting';
    bankedMs = deltaMs;
    expiresAt = null;
  }

  db.prepare(`
    UPDATE memberships
    SET paymentStatus = 'approved', membershipStatus = ?, startedAt = COALESCE(startedAt, ?),
        expiresAt = ?, pausedRemainingMs = ?, graceEndsAt = CASE WHEN ? = 'paused' THEN graceEndsAt ELSE NULL END,
        totalExtendedMs = totalExtendedMs + ?, expiryWarningSentAt = NULL, updatedAt = ?
    WHERE id = ?
  `).run(status, now, expiresAt, bankedMs, status, deltaMs, now, member.id);

  ledgerNote(member.id, 'extended', deltaMs, note, now);
  return db.prepare('SELECT * FROM memberships WHERE id = ?').get(member.id) as MembershipRow;
}

export interface PurchaseResult {
  plan: PlanRow;
  member: MembershipRow;
  walletPkr: number;
  grantedDays: number;
  unlocked: boolean;
}

/** Spends wallet balance on an access plan (banked days) or a mega-links pack (permanent unlock). */
export function purchasePlanTx(userId: number, planId: number): PurchaseResult {
  const now = Date.now();
  syncExpiredMemberships(now);

  const plan = db.prepare('SELECT * FROM plans WHERE id = ?').get(planId) as PlanRow | undefined;
  if (!plan || plan.active !== 1) throw new Error('That plan is no longer on sale.');

  const user = getUserById(userId);
  if (!user) throw new Error('Sign in again to continue.');

  const alreadyUnlocked = Boolean(
    db.prepare('SELECT id FROM unlocks WHERE userId = ? AND planId = ?').get(userId, plan.id)
  );
  if (plan.kind === 'pack' && alreadyUnlocked) {
    return { plan, member: ensureMembershipForUserTx(userId, now), walletPkr: user.walletPkr, grantedDays: 0, unlocked: true };
  }
  if (user.walletPkr < plan.pricePkr) {
    throw new Error(`Wallet short by ${plan.pricePkr - user.walletPkr} — deposit that amount first.`);
  }

  const tx = db.transaction(() => {
    const spent = db
      .prepare('UPDATE users SET walletPkr = walletPkr - ? WHERE id = ? AND walletPkr >= ?')
      .run(plan.pricePkr, userId, plan.pricePkr);
    if (spent.changes !== 1) throw new Error('Your wallet balance changed. Refresh and try again.');
    const balance = db.prepare('SELECT walletPkr FROM users WHERE id = ?').get(userId) as { walletPkr: number };

    db.prepare(`
      INSERT INTO wallet_txns (userId, kind, label, amountPkr, balanceAfter, refType, refId, createdAt)
      VALUES (?, 'out', ?, ?, ?, 'plan', ?, ?)
    `).run(userId, plan.name, -plan.pricePkr, balance.walletPkr, plan.id, now);

    let member: MembershipRow;
    let grantedDays = 0;

    if (plan.kind === 'access') {
      member = grantDaysTx(ensureMembershipForUserTx(userId, now), Number(plan.valueDays) || 1, `Bought "${plan.name}" with wallet balance`, now);
      grantedDays = Number(plan.valueDays) || 1;
    } else {
      member = ensureMembershipForUserTx(userId, now);
      db.prepare('INSERT OR IGNORE INTO unlocks (userId, planId, pricePaid, createdAt) VALUES (?, ?, ?, ?)')
        .run(userId, plan.id, plan.pricePkr, now);
    }

    return { plan, member, walletPkr: balance.walletPkr, grantedDays, unlocked: plan.kind === 'pack' };
  });

  return tx();
}

export interface DepositInput {
  amountPkr: number;
  tid: string | null;
  groupPhone: string | null;
  screenshotFile: string | null;
}

/** The customer declares the amount and proves it with a TID, a screenshot, or both. */
export function createDepositTx(userId: number, channelId: string, input: DepositInput): DepositRow {
  const now = Date.now();
  const channel = findChannel(channelId);
  if (!channel) throw new Error('Choose a payment channel.');
  const amount = Math.round(Number(input.amountPkr) || 0);
  if (amount <= 0) throw new Error('Enter the amount you sent.');
  if (!input.tid && !input.screenshotFile) throw new Error('Add the transaction ID or attach the screenshot.');

  const tx = db.transaction(() => {
    const info = db
      .prepare(`
        INSERT INTO deposits (userId, channel, screenshotFile, amountPkr, tid, groupPhone, state, createdAt, updatedAt)
        VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)
      `)
      .run(userId, channel.id, input.screenshotFile ?? '', amount, input.tid, input.groupPhone, now, now);
    const membership = getMembershipByUserId(userId);
    if (membership) {
      ledgerNote(membership.id, 'deposit', 0, `Deposit of ${amount} sent via ${channel.name}.`, now);
    }
    return db.prepare('SELECT * FROM deposits WHERE id = ?').get(info.lastInsertRowid) as DepositRow;
  });

  return tx();
}

export interface CreditResult {
  deposit: DepositRow;
  walletPkr: number;
  creditedPkr: number;
  channel: DepositChannel;
}

/** The admin types what actually arrived; the channel bonus is applied on top of it. */
export function creditDepositTx(depositId: number, amountPkr: number): CreditResult {
  const now = Date.now();
  const deposit = db.prepare('SELECT * FROM deposits WHERE id = ?').get(depositId) as DepositRow | undefined;
  if (!deposit) throw new Error('Deposit not found.');
  if (deposit.state !== 'pending') throw new Error('That deposit was already reviewed.');
  const amount = Math.round(amountPkr);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter the amount received.');

  const channel = findChannel(deposit.channel);
  if (!channel) throw new Error('The deposit channel was removed — restore it before crediting.');

  const credited = Math.round(amount * (1 + channel.bonusPct / 100));

  const tx = db.transaction(() => {
    const user = getUserById(deposit.userId);
    if (!user) throw new Error('That account no longer exists.');
    db.prepare('UPDATE users SET walletPkr = walletPkr + ? WHERE id = ?').run(credited, deposit.userId);
    const balance = db.prepare('SELECT walletPkr FROM users WHERE id = ?').get(deposit.userId) as { walletPkr: number };

    db.prepare(`
      INSERT INTO wallet_txns (userId, kind, label, amountPkr, balanceAfter, refType, refId, createdAt)
      VALUES (?, 'in', ?, ?, ?, 'deposit', ?, ?)
    `).run(deposit.userId, depositLabel(amount, channel), credited, balance.walletPkr, deposit.id, now);

    db.prepare(`
      UPDATE deposits SET amountPkr = ?, state = 'credited', updatedAt = ? WHERE id = ?
    `).run(amount, now, depositId);

    return {
      deposit: db.prepare('SELECT * FROM deposits WHERE id = ?').get(depositId) as DepositRow,
      walletPkr: balance.walletPkr,
      creditedPkr: credited,
      channel,
    };
  });

  return tx();
}

export function rejectDepositTx(depositId: number, reason: string): DepositRow {
  const now = Date.now();
  const tx = db.transaction(() => {
    const deposit = db.prepare('SELECT * FROM deposits WHERE id = ?').get(depositId) as DepositRow | undefined;
    if (!deposit) throw new Error('Deposit not found.');
    if (deposit.state !== 'pending') throw new Error('That deposit was already reviewed.');
    db.prepare(`
      UPDATE deposits SET state = 'rejected', note = ?, updatedAt = ? WHERE id = ?
    `).run(reason.trim() || 'The transfer could not be verified.', now, depositId);
    return db.prepare('SELECT * FROM deposits WHERE id = ?').get(depositId) as DepositRow;
  });
  return tx();
}

export function depositLabel(amountPkr: number, channel: DepositChannel): string {
  const bonus = channel.bonusPct;
  const suffix = bonus === 0 ? '' : bonus > 0 ? ` (+${bonus}%)` : ` (−${Math.abs(bonus)}%)`;
  return `Deposit · ${channel.name} · ${amountPkr}${suffix}`;
}

export function depositView(deposit: DepositRow, channels: DepositChannel[]) {
  const channel = channels.find((c) => c.id === deposit.channel);
  return {
    id: deposit.id,
    userId: deposit.userId,
    channel: deposit.channel,
    channelName: channel?.name ?? deposit.channel,
    bonusPct: channel?.bonusPct ?? 0,
    amountPkr: deposit.amountPkr,
    state: deposit.state,
    note: deposit.note,
    tid: deposit.tid,
    groupPhone: deposit.groupPhone,
    screenshotUrl: deposit.screenshotFile
      ? `/api/screenshots/${encodeURIComponent(deposit.screenshotFile)}`
      : null,
    createdAt: deposit.createdAt,
  };
}

export function creditedWithBonus(amountPkr: number, channel: DepositChannel | undefined): number {
  if (!channel) return Math.round(amountPkr);
  return Math.round(amountPkr * (1 + channel.bonusPct / 100));
}

export function walletSnapshotForUser(userId: number) {
  const user = getUserById(userId);
  const channels = getWalletConfig().channels;
  const txns = db
    .prepare('SELECT id, kind, label, amountPkr, balanceAfter, refType, refId, createdAt FROM wallet_txns WHERE userId = ? ORDER BY id DESC LIMIT 40')
    .all(userId);
  const deposits = db
    .prepare('SELECT * FROM deposits WHERE userId = ? ORDER BY id DESC LIMIT 20')
    .all(userId) as DepositRow[];
  const unlocks = db
    .prepare('SELECT id, planId, pricePaid, createdAt FROM unlocks WHERE userId = ?')
    .all(userId) as { id: number; planId: number; pricePaid: number; createdAt: number }[];

  const unlockedIds = new Set(unlocks.map((u) => u.planId));
  const plans = db
    .prepare('SELECT * FROM plans WHERE active = 1 ORDER BY sortOrder, id')
    .all() as PlanRow[];

  return {
    walletPkr: user?.walletPkr ?? 0,
    txns,
    deposits: deposits.map((d) => depositView(d, channels)),
    unlocks: unlocks.map((u) => {
      const plan = plans.find((p) => p.id === u.planId) ?? getPlan(u.planId);
      return {
        planId: u.planId,
        name: plan?.name ?? 'Mega links',
        link: plan?.link ?? '',
        pricePaid: u.pricePaid,
        createdAt: u.createdAt,
      };
    }),
    plans: plans.map((p) => planView(p, unlockedIds.has(p.id), true)),
  };
}
