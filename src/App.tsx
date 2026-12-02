import { useCallback, useEffect, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { CustomerHome } from './components/CustomerHome.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { PaymentModal } from './components/PaymentModal.tsx';
import { RecoverPassModal } from './components/RecoverPassModal.tsx';
import { TopBar } from './components/TopBar.tsx';
import { usePushNotifications } from './hooks/usePushNotifications.ts';
import type {
  LedgerEntry,
  MemberSnapshot,
  NotificationEntry,
  PublicConfigResponse,
} from './types.ts';

const CLIENT_TOKEN_PREF_KEY = 'limecircle_pass_token_ptr';

export default function App() {
  const [view, setView] = useState<'customer' | 'admin'>(() =>
    window.location.pathname === '/admin' ? 'admin' : 'customer'
  );
  const [publicConfig, setPublicConfig] = useState<PublicConfigResponse | null>(null);
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [membershipToken, setMembershipToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get('token');
    if (urlToken) return urlToken;
    try {
      return localStorage.getItem(CLIENT_TOKEN_PREF_KEY);
    } catch {
      return null;
    }
  });

  const [membership, setMembership] = useState<MemberSnapshot | null>(null);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [notifications, setNotifications] = useState<NotificationEntry[]>([]);

  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showRecoverModal, setShowRecoverModal] = useState(false);

  const pushState = usePushNotifications(
    publicConfig?.vapidPublicKey || null,
    membershipToken
  );

  const persistTokenPointer = useCallback((token: string | null) => {
    setMembershipToken(token);
    try {
      if (token) {
        localStorage.setItem(CLIENT_TOKEN_PREF_KEY, token);
        const url = new URL(window.location.href);
        url.searchParams.set('token', token);
        window.history.replaceState({}, '', url.toString());
      } else {
        localStorage.removeItem(CLIENT_TOKEN_PREF_KEY);
        const url = new URL(window.location.href);
        url.searchParams.delete('token');
        window.history.replaceState({}, '', url.toString());
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const loadPublicConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/public/config');
      if (!res.ok) throw new Error('Unable to load group configuration.');
      const data = (await res.json()) as PublicConfigResponse;
      setPublicConfig(data);
      setServerTimeOffsetMs(data.serverTime - Date.now());
      setLoadError(null);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Network error.');
    }
  }, []);

  const loadMembership = useCallback(async (token: string | null) => {
    if (!token) {
      setMembership(null);
      setLedger([]);
      setNotifications([]);
      return;
    }

    try {
      const res = await fetch(`/api/membership?token=${encodeURIComponent(token)}`);
      if (res.status === 404 || res.status === 400) {
        persistTokenPointer(null);
        setMembership(null);
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      setMembership(data.membership as MemberSnapshot);
      setLedger(data.ledger as LedgerEntry[]);
      setNotifications(data.notifications as NotificationEntry[]);
      if (data.serverTime) {
        setServerTimeOffsetMs(data.serverTime - Date.now());
      }
    } catch {
      // keep last known membership while offline
    }
  }, [persistTokenPointer]);

  useEffect(() => {
    void loadPublicConfig();
  }, [loadPublicConfig]);

  useEffect(() => {
    void loadMembership(membershipToken);
  }, [membershipToken, loadMembership]);

  // Real-time Server-Sent Events subscription so all admin updates appear automatically on customer devices
  useEffect(() => {
    const es = new EventSource('/api/events');

    const handleRefresh = () => {
      void loadPublicConfig();
      if (membershipToken) {
        void loadMembership(membershipToken);
      }
    };

    es.addEventListener('groups_updated', handleRefresh);
    es.addEventListener('posts_updated', handleRefresh);
    es.addEventListener('membership_updated', handleRefresh);
    es.addEventListener('notification', handleRefresh);

    return () => {
      es.close();
    };
  }, [loadPublicConfig, loadMembership, membershipToken]);

  const handleNavigate = (nextView: 'customer' | 'admin', sectionId?: string) => {
    setView(nextView);
    if (nextView === 'admin') {
      window.history.replaceState({}, '', '/admin');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      const url = new URL(window.location.href);
      url.pathname = '/';
      window.history.replaceState({}, '', url.toString());
      if (sectionId) {
        setTimeout(() => {
          document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
        }, 50);
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0C0E] text-zinc-100 flex flex-col">
      <TopBar
        view={view}
        onNavigate={handleNavigate}
        hasToken={Boolean(membershipToken)}
        onOpenRecover={() => setShowRecoverModal(true)}
      />

      {view === 'admin' ? (
        <div className="flex-1">
          <AdminDashboard
            onDataChanged={() => {
              void loadPublicConfig();
              if (membershipToken) void loadMembership(membershipToken);
            }}
          />
        </div>
      ) : (
        <div className="flex-1">
          {loadError && !publicConfig ? (
            <div className="mx-auto max-w-md px-4 py-20 text-center">
              <p className="text-sm text-red-300">{loadError}</p>
              <button
                type="button"
                onClick={() => void loadPublicConfig()}
                className="mt-4 min-h-[44px] rounded-xl bg-lime-400 px-5 py-2 text-xs font-bold text-zinc-950 cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : !publicConfig ? (
            <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="h-[420px] animate-pulse rounded-2xl bg-[#14161A] border border-white/[0.06]" />
              <div className="h-[420px] animate-pulse rounded-2xl bg-[#14161A] border border-white/[0.06]" />
            </div>
          ) : (
            <CustomerHome
              premiumGroup={publicConfig.premiumGroup}
              demoGroup={publicConfig.demoGroup}
              posts={publicConfig.posts}
              membership={membership}
              ledger={ledger}
              notifications={notifications}
              serverTimeOffsetMs={serverTimeOffsetMs}
              pushState={pushState}
              onUnlockClick={() => setShowPaymentModal(true)}
              onRecoverClick={() => setShowRecoverModal(true)}
              onRefreshMembership={() => void loadMembership(membershipToken)}
              onClearPass={() => setShowRecoverModal(true)}
            />
          )}
        </div>
      )}

      <footer className="border-t border-white/[0.06] bg-[#0B0C0E] py-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 sm:px-6 text-xs text-zinc-500">
          <span>LimeCircle Membership</span>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => handleNavigate('customer', 'groups')}
              className="hover:text-zinc-300 cursor-pointer"
            >
              Groups
            </button>
            <button
              type="button"
              onClick={() => setShowRecoverModal(true)}
              className="hover:text-zinc-300 cursor-pointer"
            >
              Restore Pass
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('admin')}
              className="hover:text-zinc-300 cursor-pointer"
            >
              Admin
            </button>
          </div>
        </div>
      </footer>

      {publicConfig && (
        <PaymentModal
          open={showPaymentModal}
          onClose={() => setShowPaymentModal(false)}
          premiumGroup={publicConfig.premiumGroup}
          onSuccess={(token, createdMembership) => {
            persistTokenPointer(token);
            setMembership(createdMembership);
            setTimeout(() => {
              document.getElementById('pass')?.scrollIntoView({ behavior: 'smooth' });
            }, 100);
          }}
        />
      )}

      <RecoverPassModal
        open={showRecoverModal}
        onClose={() => setShowRecoverModal(false)}
        onRecovered={(token, recoveredMembership) => {
          persistTokenPointer(token);
          if (recoveredMembership) setMembership(recoveredMembership);
          setView('customer');
          setTimeout(() => {
            document.getElementById('pass')?.scrollIntoView({ behavior: 'smooth' });
          }, 100);
        }}
      />

      <OfflineIndicator />
    </div>
  );
}
