import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  Check,
  ExternalLink,
  Lock,
  PauseCircle,
  Play,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import type {
  DemoGroup,
  LedgerEntry,
  MemberSnapshot,
  NotificationEntry,
  PostItem,
  PublicPremiumGroup,
} from '../types.ts';

interface CustomerHomeProps {
  premiumGroup: PublicPremiumGroup;
  demoGroup: DemoGroup;
  posts: PostItem[];
  membership: MemberSnapshot | null;
  ledger: LedgerEntry[];
  notifications: NotificationEntry[];
  serverTimeOffsetMs: number;
  pushState: {
    supported: boolean;
    permission: NotificationPermission;
    subscribed: boolean;
    busy: boolean;
    error: string | null;
    subscribe: () => Promise<boolean>;
  };
  onUnlockClick: () => void;
  onRecoverClick: () => void;
  onRefreshMembership: () => void;
  onClearPass: () => void;
}

function formatDate(ms: number | null): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatDateTime(ms: number | null): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatCountdown(ms: number): { days: number; hours: number; mins: number } {
  const totalMins = Math.max(0, Math.floor(ms / 60_000));
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  return { days, hours, mins };
}

const GroupArtwork: React.FC<{ src: string; alt: string; label: string }> = ({ src, alt, label }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (failed || !src) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-zinc-900 via-[#141812] to-zinc-950 p-6">
        <span className="font-display text-xl font-bold text-lime-400/80">{label}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.02]"
    />
  );
};

export const CustomerHome: React.FC<CustomerHomeProps> = ({
  premiumGroup,
  demoGroup,
  posts,
  membership,
  ledger,
  notifications,
  serverTimeOffsetMs,
  pushState,
  onUnlockClick,
  onRecoverClick,
  onRefreshMembership,
  onClearPass,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now() + serverTimeOffsetMs);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  // Tick local display smoothly using server-synchronized clock offset
  useEffect(() => {
    const id = setInterval(() => {
      setNowMs(Date.now() + serverTimeOffsetMs);
    }, 15_000);
    return () => clearInterval(id);
  }, [serverTimeOffsetMs]);

  const liveRemainingMs = (() => {
    if (!membership) return 0;
    if (membership.membershipStatus === 'paused') {
      return membership.pausedRemainingMs ?? membership.remainingMs;
    }
    if (membership.membershipStatus === 'active' && membership.expiresAt) {
      return Math.max(0, membership.expiresAt - nowMs);
    }
    return 0;
  })();

  const countdown = formatCountdown(liveRemainingMs);
  const publishedPosts = posts.filter((p) => p.status === 'published');
  const scheduledPosts = posts.filter((p) => p.status === 'scheduled');

  const handleCopyPassLink = async () => {
    if (!membership?.token) return;
    const url = `${window.location.origin}/?token=${membership.token}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setCopiedLink(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-6xl px-4 sm:px-6 pb-20 pt-6 sm:pt-10 space-y-12">
      {/* Global Group Downtime Notice (if group is paused) */}
      {premiumGroup.isDown && (
        <section
          aria-live="polite"
          className="rounded-2xl border border-amber-400/30 bg-[#17140D] p-4 sm:p-5 flex items-start gap-3.5"
        >
          <PauseCircle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-display text-sm font-bold text-amber-200">
              Premium Group Temporarily Paused
            </p>
            <p className="mt-1 text-xs sm:text-sm text-amber-100/80">
              All active member countdowns are frozen right now. No membership days are being deducted while the replacement WhatsApp link is prepared.
            </p>
          </div>
        </section>
      )}

      {/* SECTION 1: TWO MAIN GROUP CARDS IN EXACT ORDER */}
      <section id="groups" aria-label="WhatsApp Groups">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-white text-balance">
              WhatsApp Membership Access
            </h1>
            <p className="mt-1.5 text-sm text-zinc-400">
              Unlock private access in seconds or join our open community group.
            </p>
          </div>

          {!membership && (
            <button
              type="button"
              onClick={onRecoverClick}
              className="text-xs font-medium text-zinc-400 underline underline-offset-4 hover:text-lime-300 transition-colors cursor-pointer"
            >
              Already paid? Open your pass
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
          {/* A. PREMIUM WHATSAPP GROUP (FIRST) */}
          <article className="group flex flex-col overflow-hidden rounded-2xl border border-lime-400/25 bg-[#14161A]">
            <div className="relative aspect-[16/9] w-full overflow-hidden bg-zinc-900">
              <GroupArtwork
                src={premiumGroup.imageUrl}
                alt={premiumGroup.name}
                label={premiumGroup.name}
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#14161A] via-[#14161A]/20 to-transparent" />
            </div>

            <div className="flex flex-1 flex-col justify-between p-5 sm:p-6">
              <div>
                <div className="flex items-center gap-2 text-xs font-medium text-lime-400">
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  <span>Premium WhatsApp Group</span>
                </div>

                <h2 className="mt-2 font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  {premiumGroup.name}
                </h2>

                <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-zinc-300 tabular-nums">
                  <span className="font-mono text-lg font-bold text-lime-400">
                    Rs. {premiumGroup.pricePkr.toLocaleString()}
                  </span>
                  <span aria-hidden="true" className="text-zinc-600">·</span>
                  <span>{premiumGroup.durationDays} active days</span>
                </div>
              </div>

              <div className="mt-6">
                {membership && membership.membershipStatus === 'active' && membership.premiumInviteLink ? (
                  <div className="space-y-2.5">
                    <a
                      href={membership.premiumInviteLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-lime-400 px-5 py-3 text-sm font-bold text-zinc-950 transition-colors hover:bg-lime-300"
                    >
                      <ExternalLink className="h-4 w-4 shrink-0" />
                      <span>UPDATE GROUP LINK</span>
                    </a>
                    <p className="text-center text-xs text-zinc-400 tabular-nums">
                      {countdown.days}d {countdown.hours}h remaining · Expires {formatDate(membership.expiresAt)}
                    </p>
                  </div>
                ) : membership && membership.membershipStatus === 'paused' ? (
                  <div className="rounded-xl border border-amber-400/25 bg-amber-400/10 px-4 py-3 text-center text-xs font-medium text-amber-200 tabular-nums">
                    Membership Paused · {countdown.days}d {countdown.hours}h preserved safely
                  </div>
                ) : membership && membership.membershipStatus === 'pending' ? (
                  <button
                    type="button"
                    onClick={() => document.getElementById('pass')?.scrollIntoView({ behavior: 'smooth' })}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-lime-400/40 bg-lime-400/10 px-5 py-3 text-sm font-semibold text-lime-300 transition-colors hover:bg-lime-400/20 cursor-pointer"
                  >
                    <Clock className="h-4 w-4 shrink-0" />
                    <span>Payment Pending Verification</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onUnlockClick}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-lime-400 px-5 py-3.5 text-sm font-extrabold tracking-wide text-zinc-950 transition-colors hover:bg-lime-300 active:scale-[0.99] cursor-pointer"
                  >
                    <span>UNLOCK NOW</span>
                  </button>
                )}
              </div>
            </div>
          </article>

          {/* B. FREE DEMO WHATSAPP GROUP (SECOND) */}
          <article className="group flex flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#14161A]">
            <div className="relative aspect-[16/9] w-full overflow-hidden bg-zinc-900">
              <GroupArtwork
                src={demoGroup.imageUrl}
                alt={demoGroup.name}
                label={demoGroup.name}
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#14161A] via-[#14161A]/20 to-transparent" />
            </div>

            <div className="flex flex-1 flex-col justify-between p-5 sm:p-6">
              <div>
                <div className="flex items-center gap-2 text-xs font-medium text-zinc-400">
                  <Sparkles className="h-3.5 w-3.5 text-lime-400 shrink-0" />
                  <span>Free Demo WhatsApp Group</span>
                </div>

                <h2 className="mt-2 font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  {demoGroup.name}
                </h2>

                <div className="mt-3 flex items-center gap-3 text-sm text-zinc-400">
                  <span className="font-semibold text-zinc-200">Free Access</span>
                  <span aria-hidden="true" className="text-zinc-600">·</span>
                  <span>Instant WhatsApp invite</span>
                </div>
              </div>

              <div className="mt-6">
                <a
                  href={demoGroup.inviteLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-lime-400/50 bg-[#1A2014] px-5 py-3.5 text-sm font-extrabold tracking-wide text-lime-300 transition-colors hover:bg-lime-400 hover:text-zinc-950"
                >
                  <span>JOIN NOW</span>
                  <ExternalLink className="h-4 w-4 shrink-0" />
                </a>
              </div>
            </div>
          </article>
        </div>

        {/* Phone Install Strip (Hidden when already installed as standalone app) */}
        {!isInstalled && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/[0.08] bg-[#14161A] px-5 py-4">
            <div className="flex items-center gap-3">
              <Smartphone className="h-5 w-5 text-lime-400 shrink-0" />
              <div>
                <p className="text-sm font-semibold text-white">Install LimeCircle on Your Phone</p>
                <p className="text-xs text-zinc-400">
                  Keep one-tap access and push alerts if our WhatsApp group link ever updates.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (isInstallable) {
                  void install();
                } else {
                  setShowInstallHelp((v) => !v);
                }
              }}
              className="min-h-[44px] rounded-xl border border-lime-400/40 bg-lime-400/10 px-4 py-2 text-xs font-bold text-lime-300 hover:bg-lime-400 hover:text-zinc-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isInstallable ? 'Install App Now' : isIOS ? 'Add to Home Screen' : 'How to Install'}
            </button>
            {showInstallHelp && !isInstallable && (
              <p className="w-full border-t border-white/[0.06] pt-3 text-xs text-zinc-300">
                {isIOS
                  ? 'In Safari, tap the Share button at the bottom and choose "Add to Home Screen".'
                  : 'In Chrome on Android, open the browser menu (⋮) and tap "Install app" or "Add to Home screen".'}
              </p>
            )}
          </div>
        )}
      </section>

      {/* SECTION 2: MEMBER PASS & LIVE SERVER COUNTDOWN */}
      {membership && (
        <section id="pass" aria-label="Your Membership Pass" className="rounded-2xl border border-white/[0.08] bg-[#14161A] p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.06] pb-5">
            <div>
              <p className="text-xs font-medium text-zinc-400">
                Membership Pass · {membership.customerName} · {membership.whatsappNumber}
              </p>
              <div className="mt-2 flex items-center gap-2.5">
                {membership.membershipStatus === 'active' && (
                  <>
                    <CheckCircle2 className="h-5 w-5 text-lime-400 shrink-0" />
                    <h3 className="font-display text-xl font-bold text-white">Active Membership</h3>
                  </>
                )}
                {membership.membershipStatus === 'paused' && (
                  <>
                    <PauseCircle className="h-5 w-5 text-amber-400 shrink-0" />
                    <h3 className="font-display text-xl font-bold text-amber-200">
                      Paused — Group Maintenance
                    </h3>
                  </>
                )}
                {membership.membershipStatus === 'pending' && (
                  <>
                    <Clock className="h-5 w-5 text-zinc-300 shrink-0" />
                    <h3 className="font-display text-xl font-bold text-white">
                      Payment Pending Verification
                    </h3>
                  </>
                )}
                {(membership.membershipStatus === 'rejected' || membership.membershipStatus === 'revoked') && (
                  <>
                    <XCircle className="h-5 w-5 text-red-400 shrink-0" />
                    <h3 className="font-display text-xl font-bold text-red-300">
                      {membership.membershipStatus === 'rejected' ? 'Payment Rejected' : 'Membership Revoked'}
                    </h3>
                  </>
                )}
                {membership.membershipStatus === 'expired' && (
                  <>
                    <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0" />
                    <h3 className="font-display text-xl font-bold text-amber-200">Membership Expired</h3>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onRefreshMembership}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/10 bg-[#0B0C0E] px-3 py-2 text-xs font-medium text-zinc-300 hover:text-white cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Sync
              </button>
              <button
                type="button"
                onClick={() => void handleCopyPassLink()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/10 bg-[#0B0C0E] px-3 py-2 text-xs font-medium text-zinc-300 hover:border-lime-400/50 hover:text-lime-300 cursor-pointer"
              >
                {copiedLink ? <Check className="h-3.5 w-3.5 text-lime-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedLink ? 'Access Link Copied' : 'Copy Access Link'}
              </button>
              <button
                type="button"
                onClick={onClearPass}
                className="inline-flex min-h-[40px] items-center rounded-xl border border-white/10 px-3 py-2 text-xs text-zinc-400 hover:text-white cursor-pointer"
              >
                Switch Pass
              </button>
            </div>
          </div>

          {/* Metrics Row */}
          <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-xl border border-white/[0.06] bg-[#0B0C0E] p-4">
              <p className="text-xs text-zinc-400">Remaining Time</p>
              <p className="mt-1 font-mono text-2xl font-bold text-lime-400 tabular-nums">
                {membership.membershipStatus === 'pending'
                  ? `${premiumGroup.durationDays}d 0h`
                  : `${countdown.days}d ${countdown.hours}h ${countdown.mins}m`}
              </p>
              <p className="mt-1 text-[11px] text-zinc-500">
                {membership.membershipStatus === 'paused'
                  ? 'Frozen — unavailable days excluded'
                  : 'Server-verified active countdown'}
              </p>
            </div>

            <div className="rounded-xl border border-white/[0.06] bg-[#0B0C0E] p-4">
              <p className="text-xs text-zinc-400">Expiry Date</p>
              <p className="mt-1 font-mono text-lg font-semibold text-white tabular-nums">
                {membership.membershipStatus === 'paused'
                  ? 'Paused (Preserved)'
                  : formatDate(membership.expiresAt)}
              </p>
              <p className="mt-1 text-[11px] text-zinc-500">
                Started {formatDate(membership.startedAt)}
              </p>
            </div>

            <div className="rounded-xl border border-white/[0.06] bg-[#0B0C0E] p-4 flex flex-col justify-between">
              <div>
                <p className="text-xs text-zinc-400">WhatsApp Group Access</p>
                <p className="mt-1 text-xs text-zinc-300">
                  {membership.premiumInviteLink
                    ? 'Private invite link unlocked'
                    : membership.membershipStatus === 'paused'
                    ? 'Waiting for replacement link'
                    : 'Locked until approved & active'}
                </p>
              </div>
              {membership.premiumInviteLink ? (
                <a
                  href={membership.premiumInviteLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-lime-400 px-4 py-2 text-xs font-extrabold text-zinc-950 hover:bg-lime-300 transition-colors"
                >
                  <span>UPDATE GROUP LINK</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : (
                <div className="mt-3 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/10 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-400">
                  <Lock className="h-3.5 w-3.5" />
                  <span>Link Hidden</span>
                </div>
              )}
            </div>
          </div>

          {membership.rejectionReason && (
            <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-200 flex items-start gap-2.5">
              <ShieldAlert className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold">Admin Note:</span> {membership.rejectionReason}
              </div>
            </div>
          )}

          {/* Push Notifications Opt-In */}
          {pushState.supported && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/[0.08] bg-[#0B0C0E] p-4">
              <div className="flex items-start gap-3">
                {pushState.subscribed ? (
                  <BellRing className="h-5 w-5 text-lime-400 shrink-0 mt-0.5" />
                ) : (
                  <Bell className="h-5 w-5 text-zinc-400 shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="text-sm font-semibold text-white">
                    {pushState.subscribed ? 'Push Notifications Active' : 'Enable Link Update Push Alerts'}
                  </p>
                  <p className="text-xs text-zinc-400">
                    Get notified instantly when your payment is approved or when the WhatsApp invite link changes.
                  </p>
                  {pushState.error && <p className="mt-1 text-xs text-red-400">{pushState.error}</p>}
                </div>
              </div>
              {!pushState.subscribed && (
                <button
                  type="button"
                  disabled={pushState.busy}
                  onClick={() => void pushState.subscribe()}
                  className="min-h-[44px] rounded-xl bg-lime-400 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-lime-300 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {pushState.busy ? 'Enabling...' : 'Enable Push Alerts'}
                </button>
              )}
            </div>
          )}

          {/* Recent Alerts & Membership Ledger */}
          {(notifications.length > 0 || ledger.length > 0) && (
            <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-white/[0.06]">
              <div>
                <h4 className="text-xs font-semibold text-zinc-400 mb-2.5">Recent Notifications</h4>
                {notifications.length === 0 ? (
                  <p className="text-xs text-zinc-500">No notifications yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {notifications.slice(0, 4).map((n) => (
                      <li key={n.id} className="rounded-xl border border-white/[0.05] bg-[#0B0C0E] p-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-white">{n.title}</p>
                          <span className="text-[11px] text-zinc-500 tabular-nums shrink-0">
                            {formatDateTime(n.createdAt)}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-zinc-400">{n.body}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h4 className="text-xs font-semibold text-zinc-400 mb-2.5">Membership Ledger</h4>
                <ul className="space-y-2">
                  {ledger.slice(0, 4).map((entry) => (
                    <li key={entry.id} className="rounded-xl border border-white/[0.05] bg-[#0B0C0E] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium capitalize text-lime-300">{entry.eventType}</span>
                        <span className="text-[11px] text-zinc-500 tabular-nums shrink-0">
                          {formatDateTime(entry.createdAt)}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-zinc-400">{entry.note}</p>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </section>
      )}

      {/* SECTION 3: OPTIONAL CONTENT & TUTORIALS */}
      <section id="updates" aria-label="Latest Posts and Scheduled Content" className="pt-2">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white">Updates & Tutorials</h2>
            <p className="mt-1 text-xs sm:text-sm text-zinc-400">
              Latest guides, videos, and upcoming releases for members.
            </p>
          </div>
          {!membership && pushState.supported && !pushState.subscribed && (
            <button
              type="button"
              disabled={pushState.busy}
              onClick={() => void pushState.subscribe()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-white/10 bg-[#14161A] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:border-lime-400/50 hover:text-lime-300 cursor-pointer"
            >
              <Bell className="h-3.5 w-3.5 text-lime-400" />
              Notify me of new posts
            </button>
          )}
        </div>

        {publishedPosts.length === 0 && scheduledPosts.length === 0 ? (
          <div className="rounded-2xl border border-white/[0.08] bg-[#14161A] p-8 text-center text-sm text-zinc-400">
            No tutorials or updates have been published yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {publishedPosts.map((post) => (
              <article
                key={post.id}
                className="flex flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#14161A]"
              >
                {post.mediaUrl && post.type === 'video' && (
                  <div className="aspect-video w-full bg-black">
                    <video
                      src={post.mediaUrl}
                      controls
                      preload="metadata"
                      className="h-full w-full object-cover"
                    />
                  </div>
                )}
                {post.mediaUrl && post.type !== 'video' && (
                  <div className="aspect-video w-full overflow-hidden bg-zinc-900">
                    <img
                      src={post.mediaUrl}
                      alt={post.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </div>
                )}
                <div className="flex flex-1 flex-col p-5">
                  <div className="flex items-center gap-2 text-xs text-zinc-400">
                    <span className="capitalize font-medium text-lime-400">{post.type}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatDate(post.publishedAt || post.createdAt)}</span>
                  </div>
                  <h3 className="mt-2 font-display text-lg font-bold text-white leading-snug">
                    {post.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-400 line-clamp-3">
                    {post.body}
                  </p>
                </div>
              </article>
            ))}

            {scheduledPosts.map((post) => (
              <article
                key={post.id}
                className="flex flex-col justify-between rounded-2xl border border-dashed border-white/15 bg-[#111317] p-5"
              >
                <div>
                  <div className="flex items-center gap-2 text-xs text-amber-300">
                    <Calendar className="h-3.5 w-3.5 shrink-0" />
                    <span>Scheduled</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatDateTime(post.scheduledAt)}</span>
                  </div>
                  <h3 className="mt-2.5 font-display text-lg font-bold text-zinc-200 leading-snug">
                    {post.title}
                  </h3>
                  <p className="mt-2 text-sm text-zinc-400 line-clamp-3">{post.body}</p>
                </div>
                <div className="mt-4 flex items-center gap-1.5 text-xs text-zinc-500">
                  <Play className="h-3.5 w-3.5" />
                  <span>Coming soon for members</span>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
};
