import type { MemberSnapshot, PublicConfigResponse } from '../types.ts';

export type Route = 'home' | 'folders' | 'gallery' | 'wallet' | 'account' | 'admin';

export const ROUTE_PATH: Record<Route, string> = {
  home: '/',
  folders: '/folders',
  gallery: '/gallery',
  wallet: '/wallet',
  account: '/account',
  admin: '/admin',
};

export function routeFromPath(pathname: string): Route {
  if (pathname.startsWith('/admin')) return 'admin';
  if (pathname.startsWith('/folders')) return 'folders';
  if (pathname.startsWith('/gallery')) return 'gallery';
  if (pathname.startsWith('/wallet')) return 'wallet';
  if (pathname.startsWith('/account')) return 'account';
  return 'home';
}

const HOUR = 3600000;

export function formatCountdown(ms: number): string {
  if (ms <= 0) return '0d 0h';
  const days = Math.floor(ms / (24 * HOUR));
  const hours = Math.floor((ms % (24 * HOUR)) / HOUR);
  return days > 0 ? `${days}d ${hours}h` : `${hours}h ${Math.floor((ms % HOUR) / 60000)}m`;
}

export function formatDate(ms: number | null): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatDateTime(ms: number | null): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function graceHoursLeft(graceEndsAt: number, now: number): number {
  return Math.max(0, Math.ceil((graceEndsAt - now) / HOUR));
}

export interface PassState {
  /** Short label shown above the countdown. */
  label: string;
  tone: 'ok' | 'wait' | 'bad' | 'flat';
  /** Whether the countdown hero should be rendered at all. */
  showClock: boolean;
  remainingMs: number;
  ctaLabel: string;
  /** The group link is only revealed by the server when the member is allowed to open it. */
  href: string | null;
  note: string;
}

export function describePass(
  membership: MemberSnapshot | null,
  config: PublicConfigResponse | null,
  signedIn: boolean,
  now: number
): PassState {
  const days = config?.premiumGroup.durationDays ?? 30;

  if (!signedIn) {
    return {
      label: 'Not signed in',
      tone: 'flat',
      showClock: false,
      remainingMs: 0,
      ctaLabel: 'UNLOCK NOW',
      href: null,
      note: 'Pay first — no account needed. Create one with the same WhatsApp number and your wallet is already there.',
    };
  }

  if (!membership || membership.membershipStatus === 'pending') {
    return {
      label: 'No active pass',
      tone: 'flat',
      showClock: false,
      remainingMs: 0,
      ctaLabel: 'CHOOSE YOUR DAYS',
      href: null,
      note: 'Deposit into the app and buy the plan that suits you.',
    };
  }

  if (membership.membershipStatus === 'rejected' || membership.membershipStatus === 'revoked') {
    return {
      label: membership.membershipStatus === 'revoked' ? 'Access revoked' : 'Not verified',
      tone: 'bad',
      showClock: false,
      remainingMs: 0,
      ctaLabel: 'CHOOSE YOUR DAYS',
      href: null,
      note: membership.rejectionReason ?? 'Buy a plan from your wallet to restore access.',
    };
  }

  if (membership.membershipStatus === 'awaiting') {
    return {
      label: 'Days banked — not started',
      tone: 'wait',
      showClock: true,
      remainingMs: membership.remainingMs,
      ctaLabel: 'JOIN NOW',
      href: membership.premiumInviteLink,
      note: `Your ${membership.remainingDaysDisplay} days start the moment you tap JOIN — not before.`,
    };
  }

  if (membership.membershipStatus === 'expired') {
    return {
      label: 'Period ended',
      tone: 'bad',
      showClock: false,
      remainingMs: 0,
      ctaLabel: 'RENEW — PICK A PLAN',
      href: null,
      note: `The ${days}-day period finished on ${formatDate(membership.expiresAt)}.`,
    };
  }

  if (membership.membershipStatus === 'paused') {
    if (membership.graceEndsAt) {
      return {
        label: 'Frozen — new link waiting',
        tone: 'wait',
        showClock: true,
        remainingMs: membership.remainingMs,
        ctaLabel: 'OPEN NEW LINK',
        href: membership.premiumInviteLink,
        note: `Countdown frozen · open within ${graceHoursLeft(membership.graceEndsAt, now)}h or it resumes on its own.`,
      };
    }
    return {
      label: 'Paused — group down',
      tone: 'wait',
      showClock: true,
      remainingMs: membership.remainingMs,
      ctaLabel: 'WAITING FOR NEW LINK',
      href: null,
      note: 'No days are being deducted while the group is unavailable.',
    };
  }

  return {
    label: membership.joinPending ? 'Active — new link waiting' : 'Active membership',
    tone: 'ok',
    showClock: true,
    remainingMs: membership.remainingMs,
    ctaLabel: membership.joinPending ? 'OPEN NEW LINK' : 'OPEN GROUP',
    href: membership.premiumInviteLink,
    note: `${membership.remainingDaysDisplay} day${membership.remainingDaysDisplay === 1 ? '' : 's'} left · expires ${formatDate(membership.expiresAt)}.`,
  };
}
