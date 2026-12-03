import {
  db,
  getPremiumGroup,
  LINK_GRACE_MS,
  setSetting,
  type MembershipRow,
  type MembershipStatus,
  type PremiumGroupConfig,
} from './db.ts';

export const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface MemberSnapshot {
  id: number;
  token: string;
  userId: number | null;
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
  /** Approved but he has never tapped JOIN, so his clock has not started. */
  mustJoin: boolean;
  /** The published link is newer than the last one he opened. */
  joinPending: boolean;
  /** Deadline of the 48h window to open the new link, or null when no window is running. */
  graceEndsAt: number | null;
  joinedAt: number | null;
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
  } else if (effectiveStatus === 'paused' || effectiveStatus === 'awaiting') {
    remainingMs = Math.max(0, row.pausedRemainingMs ?? 0);
  }

  // A paused member only keeps a visible link when the pause is the 48h join window,
  // not when the group itself is down.
  const graceEndsAt = effectiveStatus === 'paused' && !premiumGroup.isDown ? row.graceEndsAt : null;
  const joinPending =
    row.paymentStatus === 'approved' && premiumGroup.linkSeq > row.ackLinkSeq && effectiveStatus !== 'revoked';

  const canRevealLink =
    row.paymentStatus === 'approved' &&
    !premiumGroup.isDown &&
    remainingMs > 0 &&
    (effectiveStatus === 'active' || effectiveStatus === 'awaiting' || graceEndsAt !== null);

  const remainingDaysExact = remainingMs / MS_PER_DAY;
  const remainingDaysDisplay = remainingMs > 0 ? Math.ceil(remainingDaysExact) : 0;

  return {
    id: row.id,
    token: includeToken ? row.token : '',
    userId: row.userId,
    customerName: row.customerName,
    whatsappNumber: row.whatsappNumber,
    paymentStatus: row.paymentStatus,
    rejectionReason: row.rejectionReason,
    membershipStatus: effectiveStatus,
    startedAt: row.startedAt,
    expiresAt: effectiveStatus === 'active' ? row.expiresAt : null,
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
    mustJoin: effectiveStatus === 'awaiting',
    joinPending,
    graceEndsAt,
    joinedAt: row.joinedAt,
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

    // Unused days from the previous period carry over into the new banked balance.
    const carryMs =
      existing.membershipStatus === 'active'
        ? Math.max(0, (existing.expiresAt ?? now) - now)
        : existing.membershipStatus === 'paused' || existing.membershipStatus === 'awaiting'
          ? Math.max(0, existing.pausedRemainingMs ?? 0)
          : 0;
    const bankedMs = durationMs + carryMs;

    // The clock is banked, not started: it begins when he taps JOIN.
    db.prepare(`
      UPDATE memberships
      SET paymentStatus = 'approved',
          rejectionReason = NULL,
          membershipStatus = 'awaiting',
          startedAt = COALESCE(startedAt, ?),
          expiresAt = NULL,
          pausedRemainingMs = ?,
          graceEndsAt = NULL,
          updatedAt = ?
      WHERE id = ?
    `).run(now, bankedMs, now, memberId);

    db.prepare(`
      INSERT INTO membership_ledger (membershipId, eventType, deltaMs, note, createdAt)
      VALUES (?, 'approved', ?, ?, ?)
    `).run(
      memberId,
      bankedMs,
      `Payment approved (${(bankedMs / MS_PER_DAY).toFixed(2)} days banked${
        carryMs > 0 ? `, includes ${(carryMs / MS_PER_DAY).toFixed(2)} unused` : ''
      } — clock starts when he joins the group${group.isDown ? '; group is currently down' : ''})`,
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

  const tx = db.transaction(() => {
    const existing = db.prepare('SELECT * FROM memberships WHERE id = ?').get(memberId) as MembershipRow | undefined;
    if (!existing) throw new Error('Membership record not found.');

    let newStatus: MembershipStatus = existing.membershipStatus;
    let newExpiresAt = existing.expiresAt;
    let newPausedMs = existing.pausedRemainingMs;

    if (existing.membershipStatus === 'paused' || existing.membershipStatus === 'awaiting') {
      newStatus = existing.membershipStatus;
      newPausedMs = Math.max(0, (existing.pausedRemainingMs ?? 0) + deltaMs);
    } else if (existing.membershipStatus === 'active' && existing.expiresAt && existing.expiresAt > now) {
      newExpiresAt = existing.expiresAt + deltaMs;
    } else {
      // Revoked, expired or pending renewal: bank the days, they start when he joins again.
      newStatus = 'awaiting';
      newPausedMs = Math.max(0, deltaMs);
      newExpiresAt = null;
    }

    db.prepare(`
      UPDATE memberships
      SET paymentStatus = 'approved',
          membershipStatus = ?,
          startedAt = COALESCE(startedAt, ?),
          expiresAt = ?,
          pausedRemainingMs = ?,
          graceEndsAt = NULL,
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

// Credits time during which the group was unavailable but no pause was recorded.
// A member whose pass lapsed inside that window keeps only the days the dead group consumed.
export function creditDowntimeTx(
  sinceMs: number,
  note = 'WhatsApp group downtime credited — days added back.'
): { affectedCount: number; affectedTokens: string[]; creditedMs: number } {
  const now = Date.now();
  const startMs = Math.max(0, Math.min(Math.floor(sinceMs), now));
  const downtimeMs = now - startMs;
  if (downtimeMs <= 0) return { affectedCount: 0, affectedTokens: [], creditedMs: 0 };

  syncExpiredMemberships(now);

  const tx = db.transaction(() => {
    const rows = db
      .prepare(
        `SELECT * FROM memberships
         WHERE paymentStatus = 'approved'
           AND membershipStatus IN ('active', 'expired')
           AND expiresAt IS NOT NULL AND expiresAt > ?`
      )
      .all(startMs) as MembershipRow[];

    const updateStmt = db.prepare(`
      UPDATE memberships
      SET membershipStatus = 'active', expiresAt = ?, pausedRemainingMs = NULL,
          totalExtendedMs = totalExtendedMs + ?, expiryWarningSentAt = NULL, updatedAt = ?
      WHERE id = ?
    `);
    const ledgerStmt = db.prepare(`
      INSERT INTO membership_ledger (membershipId, eventType, deltaMs, note, createdAt)
      VALUES (?, 'extended', ?, ?, ?)
    `);

    const affectedTokens: string[] = [];
    for (const m of rows) {
      const expiresAt = m.expiresAt ?? now;
      const newExpiresAt = expiresAt > now ? expiresAt + downtimeMs : now + (expiresAt - startMs);
      const delta = newExpiresAt - expiresAt;
      updateStmt.run(newExpiresAt, delta, now, m.id);
      ledgerStmt.run(m.id, delta, `${note} (${(delta / MS_PER_DAY).toFixed(2)} days added)`, now);
      affectedTokens.push(m.token);
    }

    db.prepare(`
      INSERT INTO downtime_logs (pausedAt, resumedAt, durationMs, affectedCount, note)
      VALUES (?, ?, ?, ?, ?)
    `).run(startMs, now, downtimeMs, rows.length, note);

    return { affectedCount: rows.length, affectedTokens, creditedMs: downtimeMs };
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
          graceEndsAt = NULL,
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
      SET membershipStatus = ?, expiresAt = ?, pausedRemainingMs = ?, graceEndsAt = ?, updatedAt = ?
      WHERE id = ?
    `);

    const ledgerStmt = db.prepare(`
      INSERT INTO membership_ledger (membershipId, eventType, deltaMs, note, createdAt)
      VALUES (?, 'resumed', 0, ?, ?)
    `);

    const affectedTokens: string[] = [];
    for (const m of pausedRows) {
      const rem = Math.max(0, m.pausedRemainingMs ?? 0);
      if (m.ackLinkSeq < group.linkSeq) {
        // He has not opened the replacement link yet: keep him frozen for one more grace window.
        updateStmt.run('paused', null, rem, now + LINK_GRACE_MS, now, m.id);
        ledgerStmt.run(m.id, `${note} — new link not opened yet, 48h window started (${(rem / MS_PER_DAY).toFixed(2)} days held)`, now);
      } else {
        updateStmt.run('active', now + rem, null, null, now, m.id);
        ledgerStmt.run(m.id, `${note} (${(rem / MS_PER_DAY).toFixed(2)} active days resumed)`, now);
      }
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

export interface JoinResult {
  member: MembershipRow;
  action: 'activated' | 'resumed' | 'acknowledged';
  expiresAt: number | null;
}

/** Runs when the member actually opens the group: banked days start counting from this instant. */
export function joinMembershipTx(memberId: number): JoinResult {
  const now = Date.now();
  const group = getPremiumGroup();
  if (group.isDown) {
    throw new Error('The group link is temporarily unavailable. Your days stay banked until it is restored.');
  }

  const tx = db.transaction(() => {
    const row = db.prepare('SELECT * FROM memberships WHERE id = ?').get(memberId) as MembershipRow | undefined;
    if (!row) throw new Error('Membership record not found.');
    if (row.paymentStatus !== 'approved') throw new Error('Your payment is still awaiting verification.');
    if (row.membershipStatus === 'revoked' || row.membershipStatus === 'rejected') {
      throw new Error('This membership is not active.');
    }
    if (row.membershipStatus === 'expired') throw new Error('Your membership period has ended. Renew to continue.');

    const banked = Math.max(0, row.pausedRemainingMs ?? group.durationDays * MS_PER_DAY);
    let action: JoinResult['action'];
    let expiresAt: number | null;

    if (row.membershipStatus === 'awaiting') {
      action = 'activated';
      expiresAt = now + (banked > 0 ? banked : group.durationDays * MS_PER_DAY);
      db.prepare(`
        UPDATE memberships
        SET membershipStatus = 'active', startedAt = ?, expiresAt = ?, pausedRemainingMs = NULL,
            graceEndsAt = NULL, joinedAt = ?, ackLinkSeq = ?, expiryWarningSentAt = NULL, updatedAt = ?
        WHERE id = ?
      `).run(now, expiresAt, row.joinedAt ?? now, group.linkSeq, now, memberId);
    } else if (row.membershipStatus === 'paused') {
      action = 'resumed';
      expiresAt = now + banked;
      db.prepare(`
        UPDATE memberships
        SET membershipStatus = 'active', expiresAt = ?, pausedRemainingMs = NULL,
            graceEndsAt = NULL, joinedAt = ?, ackLinkSeq = ?, updatedAt = ?
        WHERE id = ?
      `).run(expiresAt, now, group.linkSeq, now, memberId);
    } else {
      action = 'acknowledged';
      expiresAt = row.expiresAt;
      db.prepare('UPDATE memberships SET graceEndsAt = NULL, joinedAt = ?, ackLinkSeq = ?, updatedAt = ? WHERE id = ?')
        .run(row.joinedAt ?? now, group.linkSeq, now, memberId);
    }

    db.prepare(`
      INSERT INTO membership_ledger (membershipId, eventType, deltaMs, note, createdAt)
      VALUES (?, ?, 0, ?, ?)
    `).run(
      memberId,
      action === 'activated' ? 'activated' : 'link_opened',
      action === 'activated'
        ? `Opened the group — ${(banked / MS_PER_DAY).toFixed(0)}-day clock started`
        : 'Opened the current group link',
      now
    );

    return { member: db.prepare('SELECT * FROM memberships WHERE id = ?').get(memberId) as MembershipRow, action, expiresAt };
  });

  return tx();
}

/** Publishes a new invite link: members freeze for a 48h window and resume automatically if they ignore it. */
export function grantLinkGraceTx(): { affectedCount: number; affectedTokens: string[]; graceEndsAt: number } {
  const now = Date.now();
  const graceEndsAt = now + LINK_GRACE_MS;

  const tx = db.transaction(() => {
    syncExpiredMemberships(now);
    const group = getPremiumGroup();
    setSetting<PremiumGroupConfig>('premium_group', { ...group, linkSeq: group.linkSeq + 1, linkUpdatedAt: now });

    const rows = db
      .prepare(
        `SELECT * FROM memberships
         WHERE paymentStatus = 'approved' AND membershipStatus IN ('active', 'paused')`
      )
      .all() as MembershipRow[];

    const updateStmt = db.prepare(`
      UPDATE memberships
      SET membershipStatus = 'paused', pausedRemainingMs = ?, expiresAt = NULL, graceEndsAt = ?, updatedAt = ?
      WHERE id = ?
    `);
    const ledgerStmt = db.prepare(`
      INSERT INTO membership_ledger (membershipId, eventType, deltaMs, note, createdAt)
      VALUES (?, 'grace', 0, ?, ?)
    `);

    const affectedTokens: string[] = [];
    for (const m of rows) {
      const held =
        m.membershipStatus === 'paused'
          ? Math.max(0, m.pausedRemainingMs ?? 0)
          : Math.max(0, (m.expiresAt ?? now) - now);
      updateStmt.run(held, graceEndsAt, now, m.id);
      ledgerStmt.run(m.id, 'New group link published — open it within 48 hours or the countdown resumes', now);
      affectedTokens.push(m.token);
    }

    return { affectedCount: rows.length, affectedTokens, graceEndsAt };
  });

  return tx();
}

/** Scheduler hook: closes grace windows that ran out without the member opening the new link. */
export function resumeGraceLapsedTx(now = Date.now()): { affectedCount: number; affectedTokens: string[] } {
  const tx = db.transaction(() => {
    const group = getPremiumGroup();
    if (group.isDown) return { affectedCount: 0, affectedTokens: [] as string[] };

    syncExpiredMemberships(now);
    const rows = db
      .prepare("SELECT * FROM memberships WHERE membershipStatus = 'paused' AND graceEndsAt IS NOT NULL AND graceEndsAt <= ?")
      .all(now) as MembershipRow[];

    const affectedTokens: string[] = [];
    for (const m of rows) {
      const rem = Math.max(0, m.pausedRemainingMs ?? 0);
      if (rem <= 0) {
        db.prepare("UPDATE memberships SET membershipStatus = 'expired', expiresAt = NULL, pausedRemainingMs = NULL, graceEndsAt = NULL, updatedAt = ? WHERE id = ?")
          .run(now, m.id);
      } else {
        db.prepare(`
          UPDATE memberships
          SET membershipStatus = 'active', expiresAt = ?, pausedRemainingMs = NULL, graceEndsAt = NULL, updatedAt = ?
          WHERE id = ?
        `).run(now + rem, now, m.id);
      }
      db.prepare(`
        INSERT INTO membership_ledger (membershipId, eventType, deltaMs, note, createdAt)
        VALUES (?, 'grace_lapsed', 0, ?, ?)
      `).run(m.id, '48h join window ended — countdown resumed without opening the new link', now);
      affectedTokens.push(m.token);
    }

    return { affectedCount: rows.length, affectedTokens };
  });

  return tx();
}
