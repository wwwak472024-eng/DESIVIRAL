import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { TabBar } from './components/TabBar.tsx';
import { TopBar } from './components/TopBar.tsx';
import { AccountPage } from './pages/AccountPage.tsx';
import { GalleryPage } from './pages/GalleryPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { FoldersPage } from './pages/FoldersPage.tsx';
import { WalletPage } from './pages/WalletPage.tsx';
import { useAccount } from './hooks/useAccount.ts';
import { usePushNotifications } from './hooks/usePushNotifications.ts';
import { usePWAInstall } from './hooks/usePWAInstall.ts';
import { ROUTE_PATH, routeFromPath, type Route } from './lib/state.ts';
import type {
  DepositSubmission,
  LedgerEntry,
  MemberSnapshot,
  NotificationEntry,
  PlanView,
  PublicConfigResponse,
  WalletSnapshot,
} from './types.ts';

const NOTICE_SEEN_KEY = 'limecircle.noticesSeenId';

const PAGE_TITLE: Record<Route, string> = {
  home: 'Groups',
  folders: 'Folders',
  gallery: 'Gallery',
  wallet: 'Wallet',
  account: 'My account',
  admin: 'Admin',
};

export default function App() {
  const [route, setRoute] = useState<Route>(() => routeFromPath(window.location.pathname));
  const [config, setConfig] = useState<PublicConfigResponse | null>(null);
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [membership, setMembership] = useState<MemberSnapshot | null>(null);
  const [wallet, setWallet] = useState<WalletSnapshot | null>(null);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [notifications, setNotifications] = useState<NotificationEntry[]>([]);

  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [toast, setToast] = useState<string | null>(null);
  const [busyPlanId, setBusyPlanId] = useState<number | null>(null);
  const [depositPreset, setDepositPreset] = useState<number | null>(null);
  const toastTimer = useRef<number | null>(null);

  const account = useAccount(() => {
    setMembership(null);
    setWallet(null);
    setLedger([]);
    setNotifications([]);
  });

  const pushState = usePushNotifications(config?.vapidPublicKey || null, membership?.token || null);
  const install = usePWAInstall();

  const notify = useCallback((text: string) => {
    setToast(text);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

  const loadPublicConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/public/config');
      if (!res.ok) throw new Error('Unable to load the group configuration.');
      const data = (await res.json()) as PublicConfigResponse;
      setConfig(data);
      setServerTimeOffsetMs(data.serverTime - Date.now());
      setLoadError(null);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Network error.');
    }
  }, []);

  const fetchMe = account.fetchMe;
  const hasSession = Boolean(account.sessionToken);

  const loadMembership = useCallback(async () => {
    const data = await fetchMe();
    if (!data) {
      if (!hasSession) {
        setMembership(null);
        setWallet(null);
        setLedger([]);
        setNotifications([]);
      }
      return;
    }
    setMembership(data.membership);
    setWallet(data.wallet ?? null);
    setLedger(data.ledger);
    setNotifications(data.notifications);
    setServerTimeOffsetMs(data.serverTime - Date.now());
  }, [fetchMe, hasSession]);

  useEffect(() => {
    void loadPublicConfig();
  }, [loadPublicConfig]);

  useEffect(() => {
    void loadMembership();
  }, [loadMembership]);

  useEffect(() => {
    const onPop = () => setRoute(routeFromPath(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Real-time Server-Sent Events so every admin change lands on customer devices at once
  useEffect(() => {
    const es = new EventSource('/api/events');
    const refresh = () => {
      void loadPublicConfig();
      if (hasSession) void loadMembership();
    };
    for (const event of ['groups_updated', 'posts_updated', 'gallery_updated', 'membership_updated', 'plans_updated', 'notification']) {
      es.addEventListener(event, refresh);
    }
    return () => es.close();
  }, [loadPublicConfig, loadMembership, hasSession]);

  const [, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, []);
  const now = Date.now() + serverTimeOffsetMs;

  const handleNavigate = useCallback((next: Route) => {
    setRoute(next);
    window.history.replaceState({}, '', ROUTE_PATH[next]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // The pinned action bar sits on the tab bar, whose height is content-driven, so measure it instead of guessing.
  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      const bar = document.querySelector('.tabbar');
      if (bar) {
        document.documentElement.style.setProperty('--tabbar-h', `${Math.round(bar.getBoundingClientRect().height)}px`);
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [route]);

  // Bell dot: only notices newer than the last time the account page was opened
  const [seenNoticeId, setSeenNoticeId] = useState<number>(() => Number(localStorage.getItem(NOTICE_SEEN_KEY) || 0));
  useEffect(() => {
    if (route !== 'account' || notifications.length === 0) return;
    const newest = Math.max(...notifications.map((n) => n.id));
    if (newest > seenNoticeId) {
      localStorage.setItem(NOTICE_SEEN_KEY, String(newest));
      setSeenNoticeId(newest);
    }
  }, [route, notifications, seenNoticeId]);

  const handleJoin = useCallback(async () => {
    try {
      const res = await fetch('/api/membership/join', {
        method: 'POST',
        headers: { Authorization: `Bearer ${account.sessionToken || ''}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify(data?.error || 'Could not start your access.');
        return;
      }
      setMembership(data.membership as MemberSnapshot);
      notify(data.action === 'activated' ? 'Your countdown has started — enjoy the group.' : 'Link opened, days frozen no longer.');
    } catch {
      notify('Network error — your days are still banked. Try again.');
    }
  }, [account.sessionToken, notify]);

  const handleBuy = useCallback(
    async (plan: PlanView) => {
      if (!account.user) {
        setDepositPreset(plan.pricePkr);
        notify('No account needed to pay — deposit first, sign up afterwards.');
        handleNavigate('wallet');
        return;
      }
      if (plan.kind === 'pack' && plan.unlocked && plan.link) {
        window.open(plan.link, '_blank', 'noopener');
        return;
      }
      setBusyPlanId(plan.id);
      try {
        const res = await fetch('/api/purchases', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${account.sessionToken || ''}` },
          body: JSON.stringify({ planId: plan.id }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (String(data?.error || '').startsWith('Wallet short')) {
            notify(data.error);
            handleNavigate('wallet');
          } else {
            notify(data?.error || 'Purchase failed.');
          }
          return;
        }
        if (data.membership) setMembership(data.membership as MemberSnapshot);
        void loadMembership();
        notify(
          plan.kind === 'pack'
            ? `${plan.name} unlocked — the folder link is in your library.`
            : `${data.grantedDays} day(s) banked. Tap JOIN on the group when you are ready.`
        );
      } catch {
        notify('Network error — nothing was spent.');
      } finally {
        setBusyPlanId(null);
      }
    },
    [account.sessionToken, account.user, handleNavigate, loadMembership, notify]
  );

  // The homepage CTA: spend the wallet when it covers the plan, otherwise send them straight to the deposit page.
  const handleContinue = useCallback(
    (plan: PlanView) => {
      const balance = wallet?.walletPkr ?? 0;
      if (account.user && balance >= plan.pricePkr) {
        void handleBuy(plan);
        return;
      }
      setDepositPreset(account.user ? plan.pricePkr - balance : plan.pricePkr);
      handleNavigate('wallet');
    },
    [account.user, handleBuy, handleNavigate, wallet]
  );

  const handleDeposit = useCallback(
    async (sub: DepositSubmission): Promise<{ ok: boolean; id: number | null }> => {
      const form = new FormData();
      form.append('channel', sub.channelId);
      form.append('amount', String(sub.amountPkr));
      if (sub.tid) form.append('tid', sub.tid);
      if (sub.groupPhone) form.append('groupPhone', sub.groupPhone);
      if (sub.file) form.append('screenshot', sub.file);
      if (!account.sessionToken && sub.phone) form.append('phone', sub.phone);
      try {
        const res = await fetch('/api/deposits', { method: 'POST', headers: account.authHeader(), body: form });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          notify(data?.error || 'Could not send your proof of payment.');
          return { ok: false, id: null };
        }
        const id: number | null = data?.deposit?.id ?? null;
        if (account.sessionToken) void loadMembership();
        notify(
          account.sessionToken
            ? 'Sent to the admin — your wallet is credited after verification.'
            : `Sent to the admin — reference #${id}. Create an account with ${sub.phone} to claim it.`
        );
        return { ok: true, id };
      } catch {
        notify('Network error — the deposit was not sent.');
        return { ok: false, id: null };
      }
    },
    [account.authHeader, account.sessionToken, loadMembership, notify]
  );

  const customerPages = (
    <>
      {route === 'home' && (
        <HomePage
          config={config}
          membership={membership}
          wallet={wallet}
          signedIn={Boolean(account.user)}
          now={now}
          busyPlanId={busyPlanId}
          onNavigate={handleNavigate}
          onJoin={() => void handleJoin()}
          onContinue={handleContinue}
        />
      )}
      {route === 'folders' && (
        <FoldersPage
          config={config}
          membership={membership}
          wallet={wallet}
          signedIn={Boolean(account.user)}
          now={now}
          busyPlanId={busyPlanId}
          onNavigate={handleNavigate}
          onBuy={(plan) => void handleBuy(plan)}
        />
      )}
      {route === 'gallery' && <GalleryPage items={config?.gallery ?? []} onNavigate={handleNavigate} />}
      {route === 'wallet' && (
        <WalletPage
          currency={config?.currency ?? 'Rs'}
          channels={config?.channels ?? []}
          wallet={wallet}
          signedIn={Boolean(account.user)}
          phone={account.user?.phone ?? null}
          initialAmount={depositPreset}
          onDeposit={handleDeposit}
          onNavigate={handleNavigate}
          onSignIn={(mode) => {
            setAuthMode(mode);
            setShowAuthModal(true);
          }}
        />
      )}
      {route === 'account' && (
        <AccountPage
          config={config}
          membership={membership}
          wallet={wallet}
          notifications={notifications}
          user={account.user}
          now={now}
          push={pushState}
          install={install}
          onNavigate={handleNavigate}
          onJoin={() => void handleJoin()}
          onLogout={account.logout}
        />
      )}
    </>
  );

  return (
    <div className={`shell${route === 'admin' ? ' wide' : ''}`}>
      <TopBar
        route={route}
        title={PAGE_TITLE[route]}
        accountPhone={account.user?.phone ?? null}
        hasUnread={notifications.some((n) => n.id > seenNoticeId)}
        onNavigate={handleNavigate}
        onOpenAuth={() => {
          setAuthMode('login');
          setShowAuthModal(true);
        }}
      />

      {route === 'admin' ? (
        <div className="page" style={{ width: 'min(1180px, 100%)', margin: '0 auto', padding: '18px 16px 40px' }}>
          <AdminDashboard
            onDataChanged={() => {
              void loadPublicConfig();
              if (account.sessionToken) void loadMembership();
            }}
          />
        </div>
      ) : loadError && !config ? (
        <div className="page" style={{ textAlign: 'center', paddingTop: 60 }}>
          <p style={{ fontSize: 13, color: 'var(--red)' }}>{loadError}</p>
          <button type="button" className="btn" style={{ marginTop: 16 }} onClick={() => void loadPublicConfig()}>
            Retry
          </button>
        </div>
      ) : !config ? (
        <div className="page">
          <div className="skel" style={{ height: 260, marginBottom: 14 }} />
          <div className="skel" style={{ height: 120 }} />
        </div>
      ) : route === 'wallet' ? (
        <div className="pageflush">{customerPages}</div>
      ) : (
        customerPages
      )}

      {route !== 'admin' && <TabBar route={route} onNavigate={handleNavigate} />}

      {toast && <div className="toast">{toast}</div>}

      <AuthModal open={showAuthModal} onClose={() => setShowAuthModal(false)} account={account} mode={authMode} />

      <OfflineIndicator />
    </div>
  );
}
