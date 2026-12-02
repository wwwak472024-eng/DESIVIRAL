import {
  db,
  getPremiumGroup,
  setSetting,
  type MembershipRow,
  type MembershipStatus,
  type PremiumGroupConfig,
} from './db.ts';

export const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface MemberSnapshot {
  id: number;
  token: string;
  customerName: string;
  whatsappNumber: string;
  paymentStatus: string;
  rejectionReason: string | null;
  membershipStatus: MembershipStatus;
  startedAt: number | null;
  expiresAt: number | null;
  pausedRemainingMs: number | null;
  remainingMs: number;
  remainingDaysExact: number;
  remainingDaysDisplay: number;
  totalExtendedMs: number;
  createdAt: number;
  updatedAt: number;
  groupIsDown: boolean;
  premiumInviteLink: string | null;
  linkUpdatedAt: number;
}

export function syncExpiredMemberships(nowMs = Date.now()): number {
  const result = db
    .prepare(
      `UPDATE memberships
       SET membershipStatus = 'expired', updatedAt = ?
       WHERE membershipStatus = 'active' AND expiresAt IS NOT NULL AND expiresAt <= ?`
    )
    .run(nowMs, nowMs);
  return result.changes;
}

export function computeMemberSnapshot(
  row: MembershipRow,
  premiumGroup: PremiumGroupConfig = getPremiumGroup(),
  nowMs = Date.now(),
  includeToken = true
): MemberSnapshot {
  let effectiveStatus: MembershipStatus = row.membershipStatus;
  let remainingMs = 0;

  if (effectiveStatus === 'active') {
    if (row.expiresAt !== null) {
      remainingMs = Math.max(0, row.expiresAt - nowMs);
      if (remainingMs <= 0) {
        effectiveStatus = 'expired';
      }
    }
  } else if (effectiveStatus === 'paused') {
    remainingMs = Math.max(0, row.pausedRemainingMs ?? 0);
  }

  const remainingDaysExact = remainingMs / MS_PER_DAY;
  const remainingDaysDisplay = remainingMs > 0 ? Math.ceil(remainingDaysExact) : 0;

  const canRevealLink =
    effectiveStatus === 'active' &&
    row.paymentStatus === 'approved' &&
    !premiumGroup.isDown &&
    remainingMs > 0;

  return {
    id: row.id,
    token: includeToken ? row.token : '',
    customerName: row.customerName,
    whatsappNumber: row.whatsappNumber,
    paymentStatus: row.paymentStatus,
    rejectionReason: row.rejectionReason,
    membershipStatus: effectiveStatus,
    startedAt: row.startedAt,
    expiresAt: effectiveStatus === 'paused' ? null : row.expiresAt,
    pausedRemainingMs: row.pausedRemainingMs,
    remainingMs,
    remainingDaysExact: Number(remainingDaysExact.toFixed(2)),
    remainingDaysDisplay,
    totalExtendedMs: row.totalExtendedMs,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    groupIsDown: premiumGroup.isDown,
    premiumInviteLink: canRevealLink ? premiumGroup.inviteLink : null,
    linkUpdatedAt: premiumGroup.linkUpdatedAt,
  };
}

export function approveMembershipTx(memberId: number): { member: MembershipRow; wasPaused: boolean } {
  const now = Date.now();
  const group = getPremiumGroup();
  const durationMs = Math.max(1, group.durationDays) * MS_PER_DAY;

  const tx = db.transaction(() => {
    const existing = db.prepare('SELECT * FROM memberships WHERE id = ?').get(memberId) as MembershipRow | undefined;
    if (!existing) {
      throw new Error('Membership record not found.');
    }

    if (group.isDown) {
      // Group is currently paused — grant full 30 days in paused state so no unavailable days are lost
      db.prepare(`
        UPDATE memberships
        SET paymentStatus = 'approved',
            rejectionReason = NULL,
            membershipStatus = 'paused',
            startedAt = ?,
            expiresAt = NULL,
            pausedRemainingMs = ?,
            updatedAt = ?
        WHERE id = ?
      `).run(now, durationMs, now, memberId);
    } else {
      db.prepare(`
        UPDATE memberships
        SET paymentStatus = 'approved',
            rejectionReason = NULL,
            membershipStatus = 'active',
            startedAt = ?,
            expiresAt = ?,
            pausedRemainingMs = NULL,
            updatedAt = ?
        WHERE id = ?
      `).run(now, now + durationMs, now, memberId);
    }

    db.prepare(`
      INSERT INTO membership_ledger (membershipId, eventType, deltaMs, note, createdAt)
      VALUES (?, 'approved', ?, ?, ?)
    `).run(
      memberId,
      durationMs,
      group.isDown
        ? `Payment approved (${group.durationDays} days granted, paused until group restored)`
        : `Payment approved (${group.durationDays} active days started)`,
      now
    );

    const updated = db.prepare('SELECT * FROM memberships WHERE id = ?').get(memberId) as MembershipRow;
    return { member: updated, wasPaused: group.isDown };
  });

  return tx();
}

export function rejectMembershipTx(memberId: number, reason: string): MembershipRow {
  const now = Date.now();
  const tx = db.transaction(() => {
    const existing = db.prepare('SELECT * FROM memberships WHERE id = ?').get(memberId) as MembershipRow | undefined;
    if (!existing) throw new Error('Membership record not found.');

    db.prepare(`
      UPDATE memberships
      SET paymentStatus = 'rejected',
          rejectionReason = ?,
          membershipStatus = 'rejected',
          expiresAt = NULL,
          pausedRemainingMs = NULL,
          updatedAt = ?
      WHERE id = ?
    `).run(reason || 'Payment could not be verified.', now, memberId);

    db.prepare(`
      INSERT INTO membership_ledger (membershipId, eventType, deltaMs, note, createdAt)
      VALUES (?, 'rejected', 0, ?, ?)
    `).run(memberId, reason || 'Payment rejected by admin.', now);

    return db.prepare('SELECT * FROM memberships WHERE id = ?').get(memberId) as MembershipRow;
  });
  return tx();
}

export function extendMembershipTx(memberId: number, extraDays: number): MembershipRow {
  const now = Date.now();
  const deltaMs = extraDays * MS_PER_DAY;
  const group = getPremiumGroup();

  const tx = db.transaction(() => {
    const existing = db.prepare('SELECT * FROM memberships WHERE id = ?').get(memberId) as MembershipRow | undefined;
    if (!existing) throw new Error('Membership record not found.');

    let newStatus: MembershipStatus = existing.membershipStatus;
    let newExpiresAt = existing.expiresAt;
    let newPausedMs = existing.pausedRemainingMs;

    if (existing.membershipStatus === 'paused') {
      newPausedMs = Math.max(0, (existing.pausedRemainingMs ?? 0) + deltaMs);
    } else if (existing.membershipStatus === 'active' && existing.expiresAt && existing.expiresAt > now) {
      newExpiresAt = existing.expiresAt + deltaMs;
    } else {
      // Revoked, expired, or pending -> reactivate/extend from now
      if (group.isDown) {
        newStatus = 'paused';
        newPausedMs = Math.max(0, deltaMs);
        newExpiresAt = null;
      } else {
        newStatus = 'active';
        newExpiresAt = now + deltaMs;
        newPausedMs = null;
      }
    }

    db.prepare(`
      UPDATE memberships
      SET paymentStatus = 'approved',
          membershipStatus = ?,
          startedAt = COALESCE(startedAt, ?),
          expiresAt = ?,
          pausedRemainingMs = ?,
          totalExtendedMs = totalExtendedMs + ?,
          expiryWarningSentAt = NULL,
          updatedAt = ?
      WHERE id = ?
    `).run(newStatus, now, newExpiresAt, newPausedMs, deltaMs, now, memberId);

    db.prepare(`
      INSERT INTO membership_ledger (membershipId, eventType, deltaMs, note, createdAt)
      VALUES (?, 'extended', ?, ?, ?)
    `).run(memberId, deltaMs, `Membership extended by ${extraDays} day(s) by admin.`, now);

    return db.prepare('SELECT * FROM memberships WHERE id = ?').get(memberId) as MembershipRow;
  });

  return tx();
}

export function revokeMembershipTx(memberId: number): MembershipRow {
  const now = Date.now();
  const tx = db.transaction(() => {
    const existing = db.prepare('SELECT * FROM memberships WHERE id = ?').get(memberId) as MembershipRow | undefined;
    if (!existing) throw new Error('Membership record not found.');

    db.prepare(`
      UPDATE memberships
      SET membershipStatus = 'revoked',
          expiresAt = NULL,
          pausedRemainingMs = NULL,
          updatedAt = ?
      WHERE id = ?
    `).run(now, memberId);

    db.prepare(`
      INSERT INTO membership_ledger (membershipId, eventType, deltaMs, note, createdAt)
      VALUES (?, 'revoked', 0, 'Membership manually revoked by admin.', ?)
    `).run(memberId, now);

    return db.prepare('SELECT * FROM memberships WHERE id = ?').get(memberId) as MembershipRow;
  });
  return tx();
}

export function pauseAllActiveMembershipsTx(note = 'WhatsApp group unavailable — countdown paused'): {
  affectedCount: number;
  affectedTokens: string[];
  pausedAt: number;
} {
  const now = Date.now();
  syncExpiredMemberships(now);

  const tx = db.transaction(() => {
    const group = getPremiumGroup();
    if (group.isDown) {
      return { affectedCount: 0, affectedTokens: [] as string[], pausedAt: group.pausedAt ?? now };
    }

    const activeRows = db
      .prepare("SELECT * FROM memberships WHERE membershipStatus = 'active' AND expiresAt > ?")
      .all(now) as MembershipRow[];

    const updateStmt = db.prepare(`
      UPDATE memberships
      SET membershipStatus = 'paused',
          pausedRemainingMs = ?,
          expiresAt = NULL,
          updatedAt = ?
      WHERE id = ?
    `);

    const ledgerStmt = db.prepare(`
      INSERT INTO membership_ledger (membershipId, eventType, deltaMs, note, createdAt)
      VALUES (?, 'paused', 0, ?, ?)
    `);

    const affectedTokens: string[] = [];
    for (const m of activeRows) {
      const rem = Math.max(0, (m.expiresAt ?? now) - now);
      updateStmt.run(rem, now, m.id);
      ledgerStmt.run(m.id, `${note} (${(rem / MS_PER_DAY).toFixed(2)} days preserved)`, now);
      affectedTokens.push(m.token);
    }

    db.prepare(`
      INSERT INTO downtime_logs (pausedAt, resumedAt, durationMs, affectedCount, note)
      VALUES (?, NULL, NULL, ?, ?)
    `).run(now, activeRows.length, note);

    setSetting<PremiumGroupConfig>('premium_group', {
      ...group,
      isDown: true,
      pausedAt: now,
    });

    return { affectedCount: activeRows.length, affectedTokens, pausedAt: now };
  });

  return tx();
}

export function resumeAllPausedMembershipsTx(note = 'Replacement WhatsApp group restored — countdown resumed'): {
  affectedCount: number;
  affectedTokens: string[];
  downtimeDurationMs: number;
} {
  const now = Date.now();

  const tx = db.transaction(() => {
    const group = getPremiumGroup();
    if (!group.isDown) {
      return { affectedCount: 0, affectedTokens: [] as string[], downtimeDurationMs: 0 };
    }

    const pausedRows = db
      .prepare("SELECT * FROM memberships WHERE membershipStatus = 'paused'")
      .all() as MembershipRow[];

    const updateStmt = db.prepare(`
      UPDATE memberships
      SET membershipStatus = 'active',
          expiresAt = ?,
          pausedRemainingMs = NULL,
          updatedAt = ?
      WHERE id = ?
    `);

    const ledgerStmt = db.prepare(`
      INSERT INTO membership_ledger (membershipId, eventType, deltaMs, note, createdAt)
      VALUES (?, 'resumed', 0, ?, ?)
    `);

    const affectedTokens: string[] = [];
    for (const m of pausedRows) {
      const rem = Math.max(0, m.pausedRemainingMs ?? 0);
      const newExpiresAt = now + rem;
      updateStmt.run(newExpiresAt, now, m.id);
      ledgerStmt.run(m.id, `${note} (${(rem / MS_PER_DAY).toFixed(2)} active days resumed)`, now);
      affectedTokens.push(m.token);
    }

    const openDowntime = db
      .prepare('SELECT * FROM downtime_logs WHERE resumedAt IS NULL ORDER BY id DESC LIMIT 1')
      .get() as { id: number; pausedAt: number } | undefined;

    const downtimeDurationMs = openDowntime ? Math.max(0, now - openDowntime.pausedAt) : 0;
    if (openDowntime) {
      db.prepare(`
        UPDATE downtime_logs
        SET resumedAt = ?, durationMs = ?, affectedCount = ?
        WHERE id = ?
      `).run(now, downtimeDurationMs, pausedRows.length, openDowntime.id);
    }

    setSetting<PremiumGroupConfig>('premium_group', {
      ...group,
      isDown: false,
      pausedAt: null,
    });

    return { affectedCount: pausedRows.length, affectedTokens, downtimeDurationMs };
  });

  return tx();
}
