import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  FileText,
  Image as ImageIcon,
  Layers,
  Lock,
  LogOut,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Send,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Video,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AdminMemberItem,
  AdminPremiumGroup,
  DemoGroup,
  DowntimeLog,
  NotificationEntry,
  PostItem,
} from '../types.ts';
import { DeploymentGuideModal } from './DeploymentGuideModal.tsx';

interface AdminDashboardProps {
  onDataChanged: () => void;
}

type AdminTab = 'groups' | 'members' | 'content';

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

function formatDuration(ms: number | null): string {
  if (!ms || ms <= 0) return '0m';
  const hrs = Math.floor(ms / 3_600_000);
  const mins = Math.floor((ms % 3_600_000) / 60_000);
  if (hrs >= 24) {
    const days = Math.floor(hrs / 24);
    return `${days}d ${hrs % 24}h`;
  }
  return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ onDataChanged }) => {
  // Auth state held strictly in React memory (never localStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<{
    loaded: boolean;
    claimed: boolean;
    envConfigured: boolean;
  }>({ loaded: false, claimed: true, envConfigured: false });
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  // Dashboard data
  const [activeTab, setActiveTab] = useState<AdminTab>('groups');
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showDeployGuide, setShowDeployGuide] = useState(false);

  const [premiumForm, setPremiumForm] = useState<AdminPremiumGroup>({
    name: '',
    imageUrl: '',
    inviteLink: '',
    pricePkr: 1000,
    durationDays: 30,
    isDown: false,
    pausedAt: null,
    easypaisaName: '',
    easypaisaNumber: '',
    linkUpdatedAt: 0,
  });

  const [demoForm, setDemoForm] = useState<DemoGroup>({
    name: '',
    imageUrl: '',
    inviteLink: '',
  });

  const [members, setMembers] = useState<AdminMemberItem[]>([]);
  const [downtimeLogs, setDowntimeLogs] = useState<DowntimeLog[]>([]);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationEntry[]>([]);
  const [pushSubscribersCount, setPushSubscribersCount] = useState(0);

  // Group resume modal / quick replacement link
  const [resumeLinkInput, setResumeLinkInput] = useState('');
  const [savingGroups, setSavingGroups] = useState(false);
  const [togglingPause, setTogglingPause] = useState(false);
  const [fetchingWaTarget, setFetchingWaTarget] = useState<'premium' | 'demo' | 'resume' | null>(null);

  // Member search & filter
  const [memberSearch, setMemberSearch] = useState('');
  const [memberFilter, setMemberFilter] = useState<string>('all');
  const [inspectScreenshotUrl, setInspectScreenshotUrl] = useState<string | null>(null);
  const [inspectBlobUrl, setInspectBlobUrl] = useState<string | null>(null);
  const [extendTarget, setExtendTarget] = useState<AdminMemberItem | null>(null);
  const [extendDays, setExtendDays] = useState(30);
  const [rejectTarget, setRejectTarget] = useState<AdminMemberItem | null>(null);
  const [rejectReason, setRejectReason] = useState('Screenshot unreadable or amount mismatch.');

  // Push notification composer
  const [notifTitle, setNotifTitle] = useState('');
  const [notifBody, setNotifBody] = useState('');
  const [notifTarget, setNotifTarget] = useState<'ALL_ACTIVE' | 'ALL_SUBSCRIBERS'>('ALL_ACTIVE');
  const [sendingNotif, setSendingNotif] = useState(false);

  // Post composer
  const [editingPostId, setEditingPostId] = useState<number | null>(null);
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');
  const [postType, setPostType] = useState<PostItem['type']>('tutorial');
  const [postMediaUrl, setPostMediaUrl] = useState('');
  const [postSchedule, setPostSchedule] = useState('');
  const [savingPost, setSavingPost] = useState(false);

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    fetch('/api/admin/status')
      .then((r) => r.json())
      .then((data) => {
        setAuthStatus({
          loaded: true,
          claimed: Boolean(data.claimed),
          envConfigured: Boolean(data.envConfigured),
        });
      })
      .catch(() => {
        setAuthStatus({ loaded: true, claimed: true, envConfigured: false });
      });
  }, []);

  const fetchDashboard = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/dashboard', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        setAdminToken(null);
        return;
      }
      const data = await res.json();
      setPremiumForm(data.premiumGroup);
      setResumeLinkInput(data.premiumGroup.inviteLink);
      setDemoForm(data.demoGroup);
      setMembers(data.members);
      setDowntimeLogs(data.downtimeLogs);
      setPosts(data.posts);
      setNotifications(data.notifications);
      setPushSubscribersCount(data.pushSubscribersCount);
    } catch {
      showNotice('err', 'Failed to refresh admin data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (adminToken) {
      void fetchDashboard(adminToken);
    }
  }, [adminToken, fetchDashboard]);

  // Securely fetch payment screenshot with Bearer header into Blob URL for lightbox
  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    if (inspectScreenshotUrl && adminToken) {
      fetch(inspectScreenshotUrl, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
        .then((r) => {
          if (!r.ok) throw new Error('Unable to load screenshot');
          return r.blob();
        })
        .then((blob) => {
          if (!active) return;
          createdUrl = URL.createObjectURL(blob);
          setInspectBlobUrl(createdUrl);
        })
        .catch(() => {
          if (active) setInspectBlobUrl(null);
        });
    } else {
      setInspectBlobUrl(null);
    }

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [inspectScreenshotUrl, adminToken]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);

    try {
      if (!authStatus.claimed) {
        if (passwordInput.length < 8) {
          throw new Error('Password must be at least 8 characters.');
        }
        if (passwordInput !== confirmPasswordInput) {
          throw new Error('Passwords do not match.');
        }
        const res = await fetch('/api/admin/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: passwordInput }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not claim admin password.');
        setAuthStatus((prev) => ({ ...prev, claimed: true }));
        setAdminToken(data.token as string);
      } else {
        const res = await fetch('/api/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: passwordInput }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Invalid password.');
        setAdminToken(data.token as string);
      }
      setPasswordInput('');
      setConfirmPasswordInput('');
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleMediaUpload = async (file: File): Promise<string | null> => {
    if (!adminToken) return null;
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch('/api/admin/upload', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: formData,
    });
    const data = await res.json();
    if (!res.ok) {
      showNotice('err', data.error || 'Upload failed.');
      return null;
    }
    return data.url as string;
  };

  const handleAutoFetchWhatsApp = async (
    inviteLink: string,
    target: 'premium' | 'demo' | 'resume'
  ) => {
    if (!adminToken) return;
    const trimmed = inviteLink.trim();
    if (!trimmed.startsWith('https://chat.whatsapp.com/')) {
      showNotice('err', 'Paste a valid WhatsApp link starting with https://chat.whatsapp.com/');
      return;
    }

    setFetchingWaTarget(target);
    try {
      const res = await fetch('/api/admin/fetch-whatsapp-meta', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ inviteLink: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not fetch WhatsApp group info.');

      if (target === 'demo') {
        setDemoForm((prev) => ({
          ...prev,
          inviteLink: trimmed,
          name: data.name || prev.name,
          imageUrl: data.imageUrl || prev.imageUrl,
        }));
      } else {
        setPremiumForm((prev) => ({
          ...prev,
          inviteLink: trimmed,
          name: data.name || prev.name,
          imageUrl: data.imageUrl || prev.imageUrl,
        }));
        if (target === 'resume') {
          setResumeLinkInput(trimmed);
        }
      }

      const fetchedParts = [data.name ? 'name' : null, data.imageUrl ? 'logo' : null].filter(Boolean);
      showNotice(
        'ok',
        `Auto-fetched WhatsApp group ${fetchedParts.join(' & ')}. Click Save All Changes to publish.`
      );
    } catch (err: unknown) {
      showNotice('err', err instanceof Error ? err.message : 'Auto-fetch failed.');
    } finally {
      setFetchingWaTarget(null);
    }
  };

  const handleSaveGroups = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setSavingGroups(true);
    try {
      const res = await fetch('/api/admin/groups', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ premiumGroup: premiumForm, demoGroup: demoForm }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Save failed.');
      setPremiumForm(data.premiumGroup);
      setDemoForm(data.demoGroup);
      onDataChanged();
      showNotice(
        'ok',
        data.linkChanged
          ? 'Groups saved and push alerts sent for updated WhatsApp link.'
          : 'Group settings updated.'
      );
    } catch (err: unknown) {
      showNotice('err', err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSavingGroups(false);
    }
  };

  const handleGroupPause = async () => {
    if (!adminToken) return;
    setTogglingPause(true);
    try {
      const res = await fetch('/api/admin/groups/pause', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ note: 'WhatsApp group unavailable — countdown paused.' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Pause failed.');
      await fetchDashboard(adminToken);
      onDataChanged();
      showNotice('ok', `Countdown paused for ${data.affectedCount} active member(s).`);
    } catch (err: unknown) {
      showNotice('err', err instanceof Error ? err.message : 'Pause failed.');
    } finally {
      setTogglingPause(false);
    }
  };

  const handleGroupResume = async () => {
    if (!adminToken) return;
    setTogglingPause(true);
    try {
      const res = await fetch('/api/admin/groups/resume', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          inviteLink: resumeLinkInput.trim() || premiumForm.inviteLink,
          note: 'Replacement WhatsApp group restored — countdown resumed.',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Resume failed.');
      await fetchDashboard(adminToken);
      onDataChanged();
      showNotice('ok', `Group restored & countdown resumed for ${data.affectedCount} member(s).`);
    } catch (err: unknown) {
      showNotice('err', err instanceof Error ? err.message : 'Resume failed.');
    } finally {
      setTogglingPause(false);
    }
  };

  const handleMemberAction = async (
    url: string,
    body?: Record<string, unknown>,
    successMsg?: string
  ) => {
    if (!adminToken) return;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Action failed.');
      await fetchDashboard(adminToken);
      onDataChanged();
      if (successMsg) showNotice('ok', successMsg);
    } catch (err: unknown) {
      showNotice('err', err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setSendingNotif(true);
    try {
      const res = await fetch('/api/admin/notifications/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          title: notifTitle,
          body: notifBody,
          target: notifTarget,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Notification failed.');
      setNotifTitle('');
      setNotifBody('');
      await fetchDashboard(adminToken);
      showNotice('ok', `Notification sent (${data.delivered} push delivery / ${data.logged} logged).`);
    } catch (err: unknown) {
      showNotice('err', err instanceof Error ? err.message : 'Notification failed.');
    } finally {
      setSendingNotif(false);
    }
  };

  const handleSavePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setSavingPost(true);
    try {
      const scheduledAt = postSchedule ? new Date(postSchedule).getTime() : null;
      const endpoint = editingPostId ? `/api/admin/posts/${editingPostId}` : '/api/admin/posts';
      const method = editingPostId ? 'PUT' : 'POST';

      const res = await fetch(endpoint, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          title: postTitle,
          body: postBody,
          type: postType,
          mediaUrl: postMediaUrl.trim() || null,
          scheduledAt,
          status: scheduledAt && scheduledAt > Date.now() ? 'scheduled' : 'published',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save post.');

      setEditingPostId(null);
      setPostTitle('');
      setPostBody('');
      setPostMediaUrl('');
      setPostSchedule('');
      await fetchDashboard(adminToken);
      onDataChanged();
      showNotice('ok', editingPostId ? 'Post updated.' : 'Post saved.');
    } catch (err: unknown) {
      showNotice('err', err instanceof Error ? err.message : 'Post save failed.');
    } finally {
      setSavingPost(false);
    }
  };

  const handleDeletePost = async (id: number) => {
    if (!adminToken) return;
    const res = await fetch(`/api/admin/posts/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    if (res.ok) {
      await fetchDashboard(adminToken);
      onDataChanged();
      showNotice('ok', 'Post deleted.');
    }
  };

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return members.filter((m) => {
      if (memberFilter !== 'all' && m.membershipStatus !== memberFilter) return false;
      if (!q) return true;
      return (
        m.customerName.toLowerCase().includes(q) ||
        m.whatsappNumber.toLowerCase().includes(q) ||
        m.token.toLowerCase().includes(q)
      );
    });
  }, [members, memberFilter, memberSearch]);

  const counts = useMemo(() => {
    return {
      pending: members.filter((m) => m.membershipStatus === 'pending').length,
      active: members.filter((m) => m.membershipStatus === 'active').length,
      paused: members.filter((m) => m.membershipStatus === 'paused').length,
    };
  }, [members]);

  // -------------------- ADMIN LOGIN / FIRST-RUN CLAIM GATE --------------------
  if (!adminToken) {
    return (
      <main className="mx-auto flex min-h-[75vh] max-w-md items-center px-4 py-12">
        <div className="w-full rounded-2xl border border-white/10 bg-[#14161A] p-6 sm:p-8 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-lime-400/15 text-lime-400">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold text-white">
                {!authStatus.loaded
                  ? 'Admin Console'
                  : authStatus.claimed
                  ? 'Admin Sign In'
                  : 'Create Admin Password'}
              </h1>
              <p className="text-xs text-zinc-400">
                {authStatus.claimed
                  ? 'Protected dashboard for group & payment management.'
                  : 'First-run setup: set the password to claim admin control.'}
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handleAuthSubmit(e)} className="mt-6 space-y-4">
            <div>
              <label htmlFor="admin-pass" className="block text-xs font-medium text-zinc-300">
                {authStatus.claimed ? 'Admin Password' : 'Choose Admin Password (min. 8 chars)'}
              </label>
              <input
                id="admin-pass"
                type="password"
                required
                minLength={authStatus.claimed ? 1 : 8}
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="Enter password"
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2.5 text-sm text-white focus:border-lime-400 focus:outline-none"
              />
            </div>

            {!authStatus.claimed && (
              <div>
                <label htmlFor="admin-pass-confirm" className="block text-xs font-medium text-zinc-300">
                  Confirm Password
                </label>
                <input
                  id="admin-pass-confirm"
                  type="password"
                  required
                  minLength={8}
                  value={confirmPasswordInput}
                  onChange={(e) => setConfirmPasswordInput(e.target.value)}
                  placeholder="Re-enter password"
                  className="mt-1.5 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2.5 text-sm text-white focus:border-lime-400 focus:outline-none"
                />
              </div>
            )}

            {authError && (
              <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
                {authError}
              </p>
            )}

            <button
              type="submit"
              disabled={authBusy || !authStatus.loaded}
              className="min-h-[48px] w-full rounded-xl bg-lime-400 px-4 py-3 text-sm font-bold text-zinc-950 hover:bg-lime-300 disabled:opacity-50 cursor-pointer"
            >
              {authBusy ? 'Verifying...' : authStatus.claimed ? 'Unlock Admin Dashboard' : 'Claim Admin Access'}
            </button>

            <p className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
              <ShieldCheck className="h-3.5 w-3.5 text-lime-400" />
              Verified on server · Sessions stored in memory only
            </p>
          </form>
        </div>
      </main>
    );
  }

  // -------------------- AUTHENTICATED ADMIN DASHBOARD --------------------
  return (
    <main className="mx-auto w-full max-w-7xl px-4 sm:px-6 py-6 sm:py-8">
      {/* Top Admin Summary & Actions */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white">Admin Console</h1>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-zinc-400 tabular-nums">
            <span>Pending: <strong className="text-white">{counts.pending}</strong></span>
            <span aria-hidden="true">·</span>
            <span>Active: <strong className="text-lime-400">{counts.active}</strong></span>
            <span aria-hidden="true">·</span>
            <span>Paused: <strong className="text-amber-300">{counts.paused}</strong></span>
            <span aria-hidden="true">·</span>
            <span>Push Subscribers: <strong className="text-white">{pushSubscribersCount}</strong></span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowDeployGuide(true)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/10 bg-[#14161A] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:border-lime-400/50 hover:text-lime-300 cursor-pointer"
          >
            <Server className="h-3.5 w-3.5" />
            Deployment Guide
          </button>
          <button
            type="button"
            onClick={() => setAdminToken(null)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/10 bg-[#14161A] px-3.5 py-2 text-xs font-medium text-zinc-400 hover:text-white cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {toast && (
        <div
          role="status"
          className={`mb-6 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm ${
            toast.type === 'ok'
              ? 'border-lime-400/30 bg-lime-400/10 text-lime-200'
              : 'border-red-500/30 bg-red-500/10 text-red-200'
          }`}
        >
          {toast.type === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Workspace Layout: Sidebar on Desktop, Segmented Tabs on Mobile */}
      <div className="flex flex-col lg:flex-row gap-6">
        <aside className="lg:w-60 shrink-0">
          <div className="grid grid-cols-3 lg:grid-cols-1 gap-1.5 rounded-2xl border border-white/[0.08] bg-[#14161A] p-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('groups')}
              className={`flex min-h-[44px] items-center justify-center lg:justify-start gap-2.5 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                activeTab === 'groups'
                  ? 'bg-lime-400 text-zinc-950'
                  : 'text-zinc-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Layers className="h-4 w-4 shrink-0" />
              <span className="truncate">Groups</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('members')}
              className={`flex min-h-[44px] items-center justify-center lg:justify-start gap-2.5 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                activeTab === 'members'
                  ? 'bg-lime-400 text-zinc-950'
                  : 'text-zinc-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Users className="h-4 w-4 shrink-0" />
              <span className="truncate">Members ({counts.pending})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('content')}
              className={`flex min-h-[44px] items-center justify-center lg:justify-start gap-2.5 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                activeTab === 'content'
                  ? 'bg-lime-400 text-zinc-950'
                  : 'text-zinc-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Bell className="h-4 w-4 shrink-0" />
              <span className="truncate">Alerts & Posts</span>
            </button>
          </div>
        </aside>

        <div className="flex-1 min-w-0 space-y-6">
          {/* TAB 1: GROUP MANAGEMENT & COUNTDOWN PAUSE/RESUME */}
          {activeTab === 'groups' && (
            <>
              {/* Emergency Countdown Pause / Restore Control */}
              <section
                className={`rounded-2xl border p-5 sm:p-6 ${
                  premiumForm.isDown
                    ? 'border-amber-400/40 bg-[#19150C]'
                    : 'border-white/[0.08] bg-[#14161A]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      {premiumForm.isDown ? (
                        <PauseCircle className="h-5 w-5 text-amber-400" />
                      ) : (
                        <PlayCircle className="h-5 w-5 text-lime-400" />
                      )}
                      <h2 className="font-display text-lg font-bold text-white">
                        {premiumForm.isDown
                          ? 'Group Status: DOWN (All Countdowns Paused)'
                          : 'Group Status: LIVE (Countdowns Running)'}
                      </h2>
                    </div>
                    <p className="mt-1.5 text-xs sm:text-sm text-zinc-400 max-w-2xl">
                      {premiumForm.isDown
                        ? `Paused since ${formatDateTime(premiumForm.pausedAt)}. Paste your new WhatsApp group invite link below to auto-fetch its logo & name, then restore access so paid members never lose days.`
                        : 'If your WhatsApp account gets banned or the group stops working, pause all countdowns immediately so unavailable days are never deducted from paid members.'}
                    </p>
                  </div>

                  {!premiumForm.isDown ? (
                    <button
                      type="button"
                      disabled={togglingPause}
                      onClick={() => void handleGroupPause()}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-amber-400/50 bg-amber-400/15 px-4 py-2.5 text-xs font-extrabold text-amber-200 hover:bg-amber-400 hover:text-zinc-950 transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <PauseCircle className="h-4 w-4" />
                      <span>GROUP DOWN / PAUSE COUNTDOWN</span>
                    </button>
                  ) : (
                    <div className="w-full sm:w-auto flex flex-col sm:flex-row gap-2.5">
                      <input
                        type="url"
                        value={resumeLinkInput}
                        onChange={(e) => setResumeLinkInput(e.target.value)}
                        onPaste={(e) => {
                          const pasted = e.clipboardData.getData('text').trim();
                          if (pasted.startsWith('https://chat.whatsapp.com/')) {
                            void handleAutoFetchWhatsApp(pasted, 'resume');
                          }
                        }}
                        placeholder="https://chat.whatsapp.com/..."
                        className="min-h-[44px] sm:w-72 rounded-xl border border-white/15 bg-[#0B0C0E] px-3.5 py-2 text-xs text-white focus:border-lime-400 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={fetchingWaTarget === 'resume'}
                        onClick={() => void handleAutoFetchWhatsApp(resumeLinkInput, 'resume')}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-[#0B0C0E] px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-lime-400/50 hover:text-lime-300 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${fetchingWaTarget === 'resume' ? 'animate-spin' : ''}`} />
                        <span>Auto-Fetch</span>
                      </button>
                      <button
                        type="button"
                        disabled={togglingPause}
                        onClick={() => void handleGroupResume()}
                        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-lime-400 px-4 py-2.5 text-xs font-extrabold text-zinc-950 hover:bg-lime-300 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <PlayCircle className="h-4 w-4" />
                        <span>RESTORE GROUP / RESUME COUNTDOWN</span>
                      </button>
                    </div>
                  )}
                </div>
              </section>

              {/* Group Settings Form */}
              <form
                onSubmit={(e) => void handleSaveGroups(e)}
                className="rounded-2xl border border-white/[0.08] bg-[#14161A] p-5 sm:p-6 space-y-6"
              >
                <div className="flex items-center justify-between border-b border-white/[0.06] pb-4">
                  <h2 className="font-display text-lg font-bold text-white">Group Settings & Easypaisa</h2>
                  <button
                    type="submit"
                    disabled={savingGroups}
                    className="min-h-[44px] rounded-xl bg-lime-400 px-5 py-2 text-xs font-extrabold text-zinc-950 hover:bg-lime-300 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {savingGroups ? 'Saving...' : 'Save All Changes'}
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Premium Group */}
                  <div className="space-y-4">
                    <h3 className="text-xs font-bold tracking-wide text-lime-400">
                      PREMIUM WHATSAPP GROUP
                    </h3>
                    <div>
                      <label className="block text-xs text-zinc-400">Group Name</label>
                      <input
                        type="text"
                        required
                        value={premiumForm.name}
                        onChange={(e) => setPremiumForm({ ...premiumForm, name: e.target.value })}
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 text-sm text-white focus:border-lime-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-zinc-400">Private WhatsApp Invite Link</label>
                      <div className="mt-1 flex gap-2">
                        <input
                          type="url"
                          required
                          value={premiumForm.inviteLink}
                          onChange={(e) => setPremiumForm({ ...premiumForm, inviteLink: e.target.value })}
                          onPaste={(e) => {
                            const pasted = e.clipboardData.getData('text').trim();
                            if (pasted.startsWith('https://chat.whatsapp.com/')) {
                              void handleAutoFetchWhatsApp(pasted, 'premium');
                            }
                          }}
                          className="min-h-[44px] flex-1 rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 font-mono text-xs text-white focus:border-lime-400 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={fetchingWaTarget === 'premium'}
                          onClick={() => void handleAutoFetchWhatsApp(premiumForm.inviteLink, 'premium')}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-lime-400/30 bg-lime-400/10 px-3 text-xs font-semibold text-lime-300 hover:bg-lime-400/20 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>{fetchingWaTarget === 'premium' ? 'Fetching...' : 'Auto-Fetch'}</span>
                        </button>
                      </div>
                      <p className="mt-1 text-[11px] text-zinc-500">
                        Paste a WhatsApp invite link to auto-fetch group name & logo. Saving a new link pushes alerts to active members.
                      </p>
                    </div>
                    <div>
                      <label className="block text-xs text-zinc-400">Group Logo / Image URL or Upload</label>
                      <div className="mt-1 flex items-center gap-2">
                        {premiumForm.imageUrl && (
                          <img
                            src={premiumForm.imageUrl}
                            alt="Premium group logo preview"
                            className="h-11 w-11 rounded-xl border border-white/10 object-cover shrink-0 bg-zinc-900"
                          />
                        )}
                        <input
                          type="text"
                          value={premiumForm.imageUrl}
                          onChange={(e) => setPremiumForm({ ...premiumForm, imageUrl: e.target.value })}
                          className="min-h-[44px] flex-1 rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 text-xs text-white focus:border-lime-400 focus:outline-none"
                        />
                        <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-[#0B0C0E] px-3 text-xs text-zinc-300 hover:border-lime-400/50">
                          <Upload className="h-3.5 w-3.5" />
                          <span>Upload</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="sr-only"
                            onChange={async (e) => {
                              const f = e.target.files?.[0];
                              if (f) {
                                const url = await handleMediaUpload(f);
                                if (url) setPremiumForm((p) => ({ ...p, imageUrl: url }));
                              }
                            }}
                          />
                        </label>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-zinc-400">Price (Rs.)</label>
                        <input
                          type="number"
                          min={0}
                          value={premiumForm.pricePkr}
                          onChange={(e) => setPremiumForm({ ...premiumForm, pricePkr: Number(e.target.value) })}
                          className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 font-mono text-sm text-white focus:border-lime-400 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-zinc-400">Duration (Days)</label>
                        <input
                          type="number"
                          min={1}
                          max={365}
                          value={premiumForm.durationDays}
                          onChange={(e) => setPremiumForm({ ...premiumForm, durationDays: Number(e.target.value) })}
                          className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 font-mono text-sm text-white focus:border-lime-400 focus:outline-none"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-zinc-400">Easypaisa Account Name</label>
                        <input
                          type="text"
                          required
                          value={premiumForm.easypaisaName}
                          onChange={(e) => setPremiumForm({ ...premiumForm, easypaisaName: e.target.value })}
                          className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 text-sm text-white focus:border-lime-400 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-zinc-400">Easypaisa Number</label>
                        <input
                          type="text"
                          required
                          value={premiumForm.easypaisaNumber}
                          onChange={(e) => setPremiumForm({ ...premiumForm, easypaisaNumber: e.target.value })}
                          className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 font-mono text-sm text-white focus:border-lime-400 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Free Demo Group */}
                  <div className="space-y-4">
                    <h3 className="text-xs font-bold tracking-wide text-zinc-300">
                      FREE DEMO WHATSAPP GROUP
                    </h3>
                    <div>
                      <label className="block text-xs text-zinc-400">Demo Group Name</label>
                      <input
                        type="text"
                        required
                        value={demoForm.name}
                        onChange={(e) => setDemoForm({ ...demoForm, name: e.target.value })}
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 text-sm text-white focus:border-lime-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-zinc-400">Free Demo Invite Link</label>
                      <div className="mt-1 flex gap-2">
                        <input
                          type="url"
                          required
                          value={demoForm.inviteLink}
                          onChange={(e) => setDemoForm({ ...demoForm, inviteLink: e.target.value })}
                          onPaste={(e) => {
                            const pasted = e.clipboardData.getData('text').trim();
                            if (pasted.startsWith('https://chat.whatsapp.com/')) {
                              void handleAutoFetchWhatsApp(pasted, 'demo');
                            }
                          }}
                          className="min-h-[44px] flex-1 rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 font-mono text-xs text-white focus:border-lime-400 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={fetchingWaTarget === 'demo'}
                          onClick={() => void handleAutoFetchWhatsApp(demoForm.inviteLink, 'demo')}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-lime-400/30 bg-lime-400/10 px-3 text-xs font-semibold text-lime-300 hover:bg-lime-400/20 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>{fetchingWaTarget === 'demo' ? 'Fetching...' : 'Auto-Fetch'}</span>
                        </button>
                      </div>
                      <p className="mt-1 text-[11px] text-zinc-500">
                        Automatically pulls the WhatsApp demo group name & logo when you paste a link.
                      </p>
                    </div>
                    <div>
                      <label className="block text-xs text-zinc-400">Demo Logo / Image URL or Upload</label>
                      <div className="mt-1 flex items-center gap-2">
                        {demoForm.imageUrl && (
                          <img
                            src={demoForm.imageUrl}
                            alt="Demo group logo preview"
                            className="h-11 w-11 rounded-xl border border-white/10 object-cover shrink-0 bg-zinc-900"
                          />
                        )}
                        <input
                          type="text"
                          value={demoForm.imageUrl}
                          onChange={(e) => setDemoForm({ ...demoForm, imageUrl: e.target.value })}
                          className="min-h-[44px] flex-1 rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 text-xs text-white focus:border-lime-400 focus:outline-none"
                        />
                        <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-[#0B0C0E] px-3 text-xs text-zinc-300 hover:border-lime-400/50">
                          <Upload className="h-3.5 w-3.5" />
                          <span>Upload</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="sr-only"
                            onChange={async (e) => {
                              const f = e.target.files?.[0];
                              if (f) {
                                const url = await handleMediaUpload(f);
                                if (url) setDemoForm((d) => ({ ...d, imageUrl: url }));
                              }
                            }}
                          />
                        </label>
                      </div>
                    </div>
                  </div>
                </div>
              </form>

              {/* Downtime History */}
              {downtimeLogs.length > 0 && (
                <section className="rounded-2xl border border-white/[0.08] bg-[#14161A] p-5 sm:p-6">
                  <h2 className="font-display text-base font-bold text-white mb-4">Downtime & Pause Ledger</h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-white/[0.08] text-zinc-400">
                          <th className="py-2.5 pr-4 font-medium">Paused At</th>
                          <th className="py-2.5 pr-4 font-medium">Resumed At</th>
                          <th className="py-2.5 pr-4 font-medium">Downtime Excluded</th>
                          <th className="py-2.5 pr-4 font-medium">Members Protected</th>
                          <th className="py-2.5 font-medium">Note</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.05]">
                        {downtimeLogs.map((log) => (
                          <tr key={log.id} className="text-zinc-300">
                            <td className="py-2.5 pr-4 tabular-nums">{formatDateTime(log.pausedAt)}</td>
                            <td className="py-2.5 pr-4 tabular-nums">{log.resumedAt ? formatDateTime(log.resumedAt) : 'Ongoing'}</td>
                            <td className="py-2.5 pr-4 font-mono text-amber-300 tabular-nums">
                              {log.durationMs ? formatDuration(log.durationMs) : 'Paused now'}
                            </td>
                            <td className="py-2.5 pr-4 tabular-nums">{log.affectedCount}</td>
                            <td className="py-2.5 text-zinc-400">{log.note}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </>
          )}

          {/* TAB 2: MEMBER & PAYMENT MANAGEMENT */}
          {activeTab === 'members' && (
            <section className="rounded-2xl border border-white/[0.08] bg-[#14161A] p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="search"
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder="Search name, WhatsApp number, or token..."
                    className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] pl-10 pr-4 text-sm text-white placeholder:text-zinc-500 focus:border-lime-400 focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[#0B0C0E] p-1 border border-white/[0.06]">
                  {(['all', 'pending', 'active', 'paused', 'expired', 'rejected'] as const).map((status) => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => setMemberFilter(status)}
                      className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition-colors cursor-pointer ${
                        memberFilter === status
                          ? 'bg-zinc-800 text-white'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {status}
                    </button>
                  ))}
                </div>
              </div>

              {loading && members.length === 0 ? (
                <div className="py-12 text-center text-sm text-zinc-400">Loading members...</div>
              ) : filteredMembers.length === 0 ? (
                <div className="rounded-xl border border-white/[0.06] bg-[#0B0C0E] p-8 text-center text-sm text-zinc-400">
                  No members match the current search or filter.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/[0.08] text-zinc-400">
                        <th className="py-3 pr-4 font-medium">Member</th>
                        <th className="py-3 pr-4 font-medium">Payment</th>
                        <th className="py-3 pr-4 font-medium">Start / Expiry</th>
                        <th className="py-3 pr-4 font-medium">Remaining</th>
                        <th className="py-3 text-right font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06]">
                      {filteredMembers.map((m) => (
                        <tr key={m.id} className="hover:bg-white/[0.02]">
                          <td className="py-3.5 pr-4">
                            <p className="font-semibold text-white">{m.customerName}</p>
                            <p className="font-mono text-zinc-400 tabular-nums">{m.whatsappNumber}</p>
                          </td>
                          <td className="py-3.5 pr-4">
                            <div className="flex items-center gap-2">
                              <span
                                className={`font-semibold capitalize ${
                                  m.membershipStatus === 'active'
                                    ? 'text-lime-400'
                                    : m.membershipStatus === 'paused'
                                    ? 'text-amber-300'
                                    : m.membershipStatus === 'rejected' || m.membershipStatus === 'revoked'
                                    ? 'text-red-400'
                                    : 'text-zinc-300'
                                }`}
                              >
                                {m.membershipStatus}
                              </span>
                              <button
                                type="button"
                                onClick={() => setInspectScreenshotUrl(m.screenshotUrl)}
                                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-white/10 bg-[#0B0C0E] px-2.5 py-1 text-[11px] text-zinc-300 hover:border-lime-400/50 hover:text-lime-300 cursor-pointer"
                              >
                                <Eye className="h-3 w-3" />
                                Receipt
                              </button>
                            </div>
                          </td>
                          <td className="py-3.5 pr-4 text-zinc-300 tabular-nums">
                            <div>Start: {formatDate(m.startedAt)}</div>
                            <div className="text-zinc-500">
                              {m.membershipStatus === 'paused' ? 'Paused' : `Exp: ${formatDate(m.expiresAt)}`}
                            </div>
                          </td>
                          <td className="py-3.5 pr-4 font-mono font-semibold text-white tabular-nums">
                            {m.membershipStatus === 'pending'
                              ? '—'
                              : `${m.remainingDaysExact.toFixed(1)}d`}
                          </td>
                          <td className="py-3.5 text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              {m.paymentStatus === 'pending' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleMemberAction(
                                        `/api/admin/members/${m.id}/approve`,
                                        undefined,
                                        `Approved ${m.customerName}.`
                                      )
                                    }
                                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-lime-400 px-3 py-1.5 text-xs font-bold text-zinc-950 hover:bg-lime-300 cursor-pointer"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setRejectTarget(m)}
                                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/20 cursor-pointer"
                                  >
                                    <XCircle className="h-3.5 w-3.5" />
                                    Reject
                                  </button>
                                </>
                              )}
                              {m.paymentStatus !== 'pending' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setExtendTarget(m);
                                      setExtendDays(30);
                                    }}
                                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/10 bg-[#0B0C0E] px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-lime-400/50 hover:text-lime-300 cursor-pointer"
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                    Extend
                                  </button>
                                  {m.membershipStatus !== 'revoked' && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleMemberAction(
                                          `/api/admin/members/${m.id}/revoke`,
                                          undefined,
                                          `Revoked ${m.customerName}.`
                                        )
                                      }
                                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-500/30 px-2.5 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/10 cursor-pointer"
                                    >
                                      Revoke
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* TAB 3: NOTIFICATIONS & OPTIONAL CONTENT */}
          {activeTab === 'content' && (
            <div className="space-y-6">
              {/* Push Notification Broadcaster */}
              <section className="rounded-2xl border border-white/[0.08] bg-[#14161A] p-5 sm:p-6">
                <h2 className="font-display text-lg font-bold text-white">Send Push Notification</h2>
                <p className="mt-1 text-xs text-zinc-400">
                  Deliver real Web Push alerts directly to members&apos; phones and desktops.
                </p>

                <form onSubmit={(e) => void handleSendNotification(e)} className="mt-4 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs text-zinc-400">Notification Title</label>
                      <input
                        type="text"
                        required
                        value={notifTitle}
                        onChange={(e) => setNotifTitle(e.target.value)}
                        placeholder="e.g. Important Group Announcement"
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 text-sm text-white focus:border-lime-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-zinc-400">Audience</label>
                      <select
                        value={notifTarget}
                        onChange={(e) => setNotifTarget(e.target.value as 'ALL_ACTIVE' | 'ALL_SUBSCRIBERS')}
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 text-sm text-white focus:border-lime-400 focus:outline-none"
                      >
                        <option value="ALL_ACTIVE">Active & Paused Premium Members</option>
                        <option value="ALL_SUBSCRIBERS">All Push Subscribers (Including Guests)</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400">Message</label>
                    <textarea
                      required
                      rows={2}
                      value={notifBody}
                      onChange={(e) => setNotifBody(e.target.value)}
                      placeholder="Write your push notification message..."
                      className="mt-1 w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2.5 text-sm text-white focus:border-lime-400 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-xs text-zinc-500 tabular-nums">
                      {pushSubscribersCount} device(s) subscribed
                    </span>
                    <button
                      type="submit"
                      disabled={sendingNotif}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-lime-400 px-5 py-2 text-xs font-extrabold text-zinc-950 hover:bg-lime-300 disabled:opacity-50 cursor-pointer"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {sendingNotif ? 'Sending...' : 'Send Push Notification'}
                    </button>
                  </div>
                </form>

                {notifications.length > 0 && (
                  <div className="mt-5 border-t border-white/[0.06] pt-4">
                    <h3 className="text-xs font-semibold text-zinc-400 mb-2">Recent Sent Notifications</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {notifications.slice(0, 4).map((n) => (
                        <div key={n.id} className="rounded-xl border border-white/[0.05] bg-[#0B0C0E] p-3">
                          <div className="flex justify-between gap-2 text-xs">
                            <span className="font-semibold text-white truncate">{n.title}</span>
                            <span className="text-zinc-500 tabular-nums shrink-0">{formatDateTime(n.createdAt)}</span>
                          </div>
                          <p className="mt-1 text-xs text-zinc-400 line-clamp-2">{n.body}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>

              {/* Content Publisher (Videos, Tutorials, Images, Text) */}
              <section className="rounded-2xl border border-white/[0.08] bg-[#14161A] p-5 sm:p-6">
                <h2 className="font-display text-lg font-bold text-white">
                  {editingPostId ? 'Edit Post' : 'Publish or Schedule Content'}
                </h2>
                <p className="mt-1 text-xs text-zinc-400">
                  Publish videos, tutorials, images, or text posts immediately or schedule for later.
                </p>

                <form onSubmit={(e) => void handleSavePost(e)} className="mt-4 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="sm:col-span-2">
                      <label className="block text-xs text-zinc-400">Title</label>
                      <input
                        type="text"
                        required
                        value={postTitle}
                        onChange={(e) => setPostTitle(e.target.value)}
                        placeholder="e.g. Setup Video Tutorial"
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 text-sm text-white focus:border-lime-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-zinc-400">Content Type</label>
                      <select
                        value={postType}
                        onChange={(e) => setPostType(e.target.value as PostItem['type'])}
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 text-sm text-white focus:border-lime-400 focus:outline-none"
                      >
                        <option value="tutorial">Tutorial</option>
                        <option value="video">Video</option>
                        <option value="image">Image</option>
                        <option value="text">Text Post</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-zinc-400">Description / Post Body</label>
                    <textarea
                      required
                      rows={3}
                      value={postBody}
                      onChange={(e) => setPostBody(e.target.value)}
                      placeholder="Write tutorial steps or post details..."
                      className="mt-1 w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2.5 text-sm text-white focus:border-lime-400 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs text-zinc-400">Upload Image / Video (optional)</label>
                      <div className="mt-1 flex gap-2">
                        <input
                          type="text"
                          value={postMediaUrl}
                          onChange={(e) => setPostMediaUrl(e.target.value)}
                          placeholder="Paste media URL or upload ->"
                          className="min-h-[44px] flex-1 rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 text-xs text-white focus:border-lime-400 focus:outline-none"
                        />
                        <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-[#0B0C0E] px-3 text-xs text-zinc-300 hover:border-lime-400/50">
                          <Upload className="h-3.5 w-3.5" />
                          <span>File</span>
                          <input
                            type="file"
                            accept="image/*,video/mp4,video/webm,video/quicktime"
                            className="sr-only"
                            onChange={async (e) => {
                              const f = e.target.files?.[0];
                              if (f) {
                                const url = await handleMediaUpload(f);
                                if (url) setPostMediaUrl(url);
                              }
                            }}
                          />
                        </label>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs text-zinc-400">
                        Schedule for Later (leave empty to publish now)
                      </label>
                      <input
                        type="datetime-local"
                        value={postSchedule}
                        onChange={(e) => setPostSchedule(e.target.value)}
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 text-xs text-white focus:border-lime-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    {editingPostId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPostId(null);
                          setPostTitle('');
                          setPostBody('');
                          setPostMediaUrl('');
                          setPostSchedule('');
                        }}
                        className="min-h-[44px] rounded-xl border border-white/10 px-4 py-2 text-xs font-medium text-zinc-300 hover:text-white cursor-pointer"
                      >
                        Cancel Edit
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={savingPost}
                      className="min-h-[44px] rounded-xl bg-lime-400 px-5 py-2 text-xs font-extrabold text-zinc-950 hover:bg-lime-300 disabled:opacity-50 cursor-pointer"
                    >
                      {savingPost
                        ? 'Saving...'
                        : postSchedule
                        ? 'Schedule Post'
                        : editingPostId
                        ? 'Update Post'
                        : 'Publish Immediately'}
                    </button>
                  </div>
                </form>

                {/* Existing Posts List */}
                <div className="mt-6 space-y-2.5 border-t border-white/[0.06] pt-5">
                  {posts.map((p) => (
                    <div
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#0B0C0E] p-3.5"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="mt-0.5 text-lime-400 shrink-0">
                          {p.type === 'video' ? (
                            <Video className="h-4 w-4" />
                          ) : p.type === 'image' ? (
                            <ImageIcon className="h-4 w-4" />
                          ) : (
                            <FileText className="h-4 w-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate">{p.title}</p>
                          <p className="text-xs text-zinc-400 tabular-nums">
                            {p.type} ·{' '}
                            {p.status === 'scheduled'
                              ? `Scheduled for ${formatDateTime(p.scheduledAt)}`
                              : `Published ${formatDateTime(p.publishedAt)}`}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPostId(p.id);
                            setPostTitle(p.title);
                            setPostBody(p.body);
                            setPostType(p.type);
                            setPostMediaUrl(p.mediaUrl || '');
                            setPostSchedule(
                              p.scheduledAt ? new Date(p.scheduledAt).toISOString().slice(0, 16) : ''
                            );
                          }}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 text-xs text-zinc-300 hover:text-white cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeletePost(p.id)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-500/30 px-2.5 py-1 text-xs text-red-300 hover:bg-red-500/10 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>

      {/* Payment Screenshot Lightbox */}
      {inspectScreenshotUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="relative max-w-lg w-full rounded-2xl border border-white/10 bg-[#14161A] p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-semibold text-white">Easypaisa Payment Screenshot</span>
              <button
                type="button"
                onClick={() => setInspectScreenshotUrl(null)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-white/10 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {inspectBlobUrl ? (
              <img
                src={inspectBlobUrl}
                alt="Payment proof"
                className="max-h-[70vh] w-full rounded-xl object-contain bg-black"
              />
            ) : (
              <div className="flex h-64 items-center justify-center text-xs text-zinc-400">
                Loading verified screenshot...
              </div>
            )}
          </div>
        </div>
      )}

      {/* Extend Membership Modal */}
      {extendTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#14161A] p-6">
            <h3 className="font-display text-lg font-bold text-white">
              Extend {extendTarget.customerName}
            </h3>
            <p className="mt-1 text-xs text-zinc-400">Add active days to their membership ledger.</p>
            <div className="mt-4 flex gap-2">
              {[7, 15, 30].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setExtendDays(d)}
                  className={`flex-1 min-h-[40px] rounded-xl text-xs font-semibold border cursor-pointer ${
                    extendDays === d
                      ? 'border-lime-400 bg-lime-400/15 text-lime-300'
                      : 'border-white/10 bg-[#0B0C0E] text-zinc-300'
                  }`}
                >
                  +{d}d
                </button>
              ))}
            </div>
            <input
              type="number"
              min={1}
              max={365}
              value={extendDays}
              onChange={(e) => setExtendDays(Number(e.target.value))}
              className="mt-3 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 font-mono text-sm text-white focus:border-lime-400 focus:outline-none"
            />
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setExtendTarget(null)}
                className="flex-1 min-h-[44px] rounded-xl border border-white/10 text-xs font-medium text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = extendTarget;
                  setExtendTarget(null);
                  void handleMemberAction(
                    `/api/admin/members/${target.id}/extend`,
                    { days: extendDays },
                    `Extended ${target.customerName} by ${extendDays} days.`
                  );
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-lime-400 text-xs font-extrabold text-zinc-950 hover:bg-lime-300 cursor-pointer"
              >
                Apply Extension
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Payment Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#14161A] p-6">
            <h3 className="font-display text-lg font-bold text-white">
              Reject {rejectTarget.customerName}
            </h3>
            <label className="mt-3 block text-xs text-zinc-400">Reason shown to customer</label>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 text-sm text-white focus:border-lime-400 focus:outline-none"
            />
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="flex-1 min-h-[44px] rounded-xl border border-white/10 text-xs font-medium text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = rejectTarget;
                  setRejectTarget(null);
                  void handleMemberAction(
                    `/api/admin/members/${target.id}/reject`,
                    { reason: rejectReason },
                    `Rejected ${target.customerName}.`
                  );
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-red-500 text-xs font-bold text-white hover:bg-red-400 cursor-pointer"
              >
                Confirm Reject
              </button>
            </div>
          </div>
        </div>
      )}

      <DeploymentGuideModal open={showDeployGuide} onClose={() => setShowDeployGuide(false)} />
    </main>
  );
};
