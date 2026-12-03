import React from 'react';
import {
  Bell,
  BellRing,
  ChevronRight,
  Download,
  Headphones,
  KeyRound,
  Layers,
  LogOut,
  ShieldCheck,
  Wallet as WalletIcon,
} from 'lucide-react';
import { GroupCard, KV, Pill } from '../components/ui.tsx';
import { describePass, formatCountdown, formatDate, formatDateTime, type Route } from '../lib/state.ts';
import type {
  AccountUser,
  MemberSnapshot,
  NotificationEntry,
  PublicConfigResponse,
  WalletSnapshot,
} from '../types.ts';

interface Props {
  config: PublicConfigResponse | null;
  membership: MemberSnapshot | null;
  wallet: WalletSnapshot | null;
  notifications: NotificationEntry[];
  user: AccountUser | null;
  now: number;
  push: { supported: boolean; subscribed: boolean; busy: boolean; error: string | null; subscribe: () => Promise<boolean> };
  install: { isInstallable: boolean; isInstalled: boolean; isIOS: boolean; install: () => Promise<boolean> };
  onNavigate: (route: Route) => void;
  onJoin: () => void;
  onLogout: () => void;
}

export const AccountPage: React.FC<Props> = ({
  config,
  membership,
  wallet,
  notifications,
  user,
  now,
  push,
  install,
  onNavigate,
  onJoin,
  onLogout,
}) => {
  const currency = config?.currency ?? 'Rs';
  const pass = describePass(membership, config, Boolean(user), now);
  const unlocked = wallet?.unlocks ?? [];

  return (
    <div className="page">
      <div className="card">
        <div className="row" style={{ gap: 12 }}>
          <span className="thumb" style={{ width: 52, height: 52, borderRadius: 16, fontSize: 16 }}>
            {(user?.displayName ?? user?.phone ?? '?').slice(0, 2).toUpperCase()}
          </span>
          <div>
            <div style={{ fontSize: 16, fontWeight: 800 }}>{user?.displayName ?? 'Your account'}</div>
            <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{user?.phone ?? 'Not signed in'}</div>
          </div>
          <span style={{ marginLeft: 'auto' }}>
            <Pill tone={user ? 'ok' : 'flat'}>{user ? 'Signed in' : 'Guest'}</Pill>
          </span>
        </div>
      </div>

      <div className="hero">
        <div className="lbl">Active membership</div>
        <div className="big">{pass.showClock ? formatCountdown(pass.remainingMs) : 'No pass yet'}</div>
        <div style={{ marginTop: 12 }}>
          <button
            type="button"
            className="btn dark"
            onClick={() => {
              if (pass.href) onJoin();
              else onNavigate('home');
            }}
          >
            {pass.ctaLabel}
          </button>
        </div>
        <p style={{ fontSize: 11.5, opacity: 0.9, marginTop: 10 }}>{pass.note}</p>
      </div>

      <div className="card">
        <KV label="Status" value={<Pill tone={pass.tone}>{pass.label}</Pill>} />
        <KV label="Days left" value={`${membership?.remainingDaysDisplay ?? 0} days`} />
        <KV label="Banked (not started)" value={membership?.pausedRemainingMs ? formatCountdown(membership.pausedRemainingMs) : '—'} />
        <KV label="Expires" value={formatDate(membership?.expiresAt ?? null)} />
        <KV label="Wallet" value={`${currency} ${(wallet?.walletPkr ?? 0).toLocaleString()}`} />
        <KV label="Started on JOIN" value={membership?.joinedAt ? formatDateTime(membership.joinedAt) : 'Not joined yet'} />
      </div>

      {pass.href && (
        <GroupCard
          tag="PAID GROUP"
          name={config?.premiumGroup.name ?? 'Paid group'}
          imageUrl={config?.premiumGroup.imageUrl}
          meta="Your current WhatsApp invite link."
          cta={{ label: 'OPEN GROUP', href: pass.href, variant: 'dark' }}
          note={`Link updated ${formatDate(config?.premiumGroup.linkUpdatedAt ?? null)}`}
        />
      )}

      {unlocked.length > 0 && (
        <div className="card">
          <div className="sec-h" style={{ marginTop: 0 }}>
            <h2 style={{ fontSize: 14 }}>My folders</h2>
          </div>
          {unlocked.map((u) => (
            <div className="list-item" key={u.planId}>
              <span className="thumb dark">
                <Layers size={17} />
              </span>
              <div>
                <div className="t">{u.name}</div>
                <div className="s">Unlocked {formatDate(u.createdAt)}</div>
              </div>
              <a
                className="btn sm"
                style={{ marginLeft: 'auto' }}
                href={u.link || undefined}
                target="_blank"
                rel="noopener noreferrer"
              >
                OPEN
              </a>
            </div>
          ))}
        </div>
      )}

      <div className="card" style={{ padding: '4px 16px' }}>
        <button type="button" className="list-item" onClick={() => onNavigate('folders')}>
          <span className="thumb">
            <Layers size={17} />
          </span>
          <div>
            <div className="t">Video folders</div>
            <div className="s">Mega links with the full collection, yours to keep</div>
          </div>
          <ChevronRight className="chev" size={18} />
        </button>
        <button type="button" className="list-item" onClick={() => onNavigate('wallet')}>
          <span className="thumb">
            <WalletIcon size={17} />
          </span>
          <div>
            <div className="t">Wallet &amp; deposits</div>
            <div className="s">{currency} {(wallet?.walletPkr ?? 0).toLocaleString()} available</div>
          </div>
          <ChevronRight className="chev" size={18} />
        </button>
        <div className="list-item">
          <span className="thumb">
            {push.subscribed ? <BellRing size={17} /> : <Bell size={17} />}
          </span>
          <div>
            <div className="t">Push notifications</div>
            <div className="s">
              {push.subscribed
                ? 'You get the new link the moment it is published'
                : push.supported
                  ? 'Off — turn on to hear about a new group link instantly'
                  : 'Not supported in this browser'}
            </div>
          </div>
          <button
            type="button"
            className="btn sm"
            style={{ marginLeft: 'auto' }}
            disabled={push.subscribed || push.busy || !push.supported}
            onClick={() => void push.subscribe()}
          >
            {push.subscribed ? 'On' : push.busy ? 'Saving…' : 'Enable'}
          </button>
        </div>
        {install.isInstallable && !install.isInstalled && (
          <button type="button" className="list-item" onClick={() => void install.install()}>
            <span className="thumb">
              <Download size={17} />
            </span>
            <div>
              <div className="t">Install this app</div>
              <div className="s">Add it to your home screen</div>
            </div>
            <ChevronRight className="chev" size={18} />
          </button>
        )}
        <a
          className="list-item"
          href="https://wa.me/"
          target="_blank"
          rel="noopener noreferrer"
          style={{ textDecoration: 'none', color: 'inherit' }}
        >
          <span className="thumb">
            <Headphones size={17} />
          </span>
          <div>
            <div className="t">Support on WhatsApp</div>
            <div className="s">Payment problems, missing days, questions</div>
          </div>
          <ChevronRight className="chev" size={18} />
        </a>
        <button type="button" className="list-item" onClick={() => onNavigate('admin')}>
          <span className="thumb">
            <ShieldCheck size={17} />
          </span>
          <div>
            <div className="t">Admin panel</div>
            <div className="s">Group link, plans, deposits, members</div>
          </div>
          <ChevronRight className="chev" size={18} />
        </button>
        {!user && (
          <button type="button" className="list-item" onClick={() => onNavigate('home')}>
            <span className="thumb">
              <KeyRound size={17} />
            </span>
            <div>
              <div className="t">Sign in</div>
              <div className="s">Use your phone number and password</div>
            </div>
            <ChevronRight className="chev" size={18} />
          </button>
        )}
      </div>

      {notifications.length > 0 && (
        <div className="card">
          <div className="sec-h" style={{ marginTop: 0 }}>
            <h2 style={{ fontSize: 14 }}>Recent notices</h2>
          </div>
          {notifications.slice(0, 5).map((n) => (
            <div className="list-item" key={n.id}>
              <div>
                <div className="t">{n.title}</div>
                <div className="s">{n.body}</div>
                <div className="s">{formatDateTime(n.createdAt)}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {user && (
        <button type="button" className="btn ghost" onClick={onLogout}>
          <LogOut size={16} /> Sign out
        </button>
      )}
    </div>
  );
};
