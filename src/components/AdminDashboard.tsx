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
  KeyRound,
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
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AdminDepositChannel,
  AdminGalleryItem,
  AdminMemberItem,
  AdminPremiumGroup,
  AdminWalletStats,
  DemoGroup,
  DepositView,
  DowntimeLog,
  NotificationEntry,
  PlanKind,
  PlanView,
  PostItem,
} from '../types.ts';
import { DeploymentGuideModal } from './DeploymentGuideModal.tsx';

interface AdminDashboardProps {
  onDataChanged: () => void;
}

type AdminTab = 'groups' | 'members' | 'wallet' | 'content';

const EMPTY_PLAN: PlanDraft = {
  id: null,
  kind: 'access',
  name: '',
  days: '',
  price: '',
  link: '',
  sizeGb: '',
  fileCount: '',
  description: '',
  imageUrl: '',
  imageUrls: [],
  tag: '',
  blurb: '',
  active: true,
};

interface PlanDraft {
  id: number | null;
  kind: PlanKind;
  name: string;
  days: string;
  price: string;
  link: string;
  /** Folder size shown to customers as "N GB". */
  sizeGb: string;
  fileCount: string;
  description: string;
  /** Cover image already saved on the server, shown when editing an existing folder. */
  imageUrl: string;
  /** Extra shots already saved, opened from the cover on the Folders page. */
  imageUrls: string[];
  tag: string;
  blurb: string;
  active: boolean;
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

function toLocalInputValue(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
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

  // Wallet / plans / deposits
  const [plans, setPlans] = useState<PlanView[]>([]);
  const [deposits, setDeposits] = useState<DepositView[]>([]);
  const [channels, setChannels] = useState<AdminDepositChannel[]>([]);
  const [currency, setCurrency] = useState('Rs');
  const [walletStats, setWalletStats] = useState<AdminWalletStats>({
    totalHeldPkr: 0,
    pendingDeposits: 0,
    bankedDays: 0,
    inGrace: 0,
  });
  const [depositAmounts, setDepositAmounts] = useState<Record<string, string>>({});
  const [planDraft, setPlanDraft] = useState<PlanDraft>(EMPTY_PLAN);
  const [planBusy, setPlanBusy] = useState(false);
  const [planImageFile, setPlanImageFile] = useState<File | null>(null);
  const [planExtraFiles, setPlanExtraFiles] = useState<File[]>([]);
  const [planImagePreview, setPlanImagePreview] = useState<string | null>(null);
  const [channelDraft, setChannelDraft] = useState<AdminDepositChannel[]>([]);
  const [currencyDraft, setCurrencyDraft] = useState('Rs');
  const [channelBusy, setChannelBusy] = useState(false);

  const [members, setMembers] = useState<AdminMemberItem[]>([]);
  const [downtimeLogs, setDowntimeLogs] = useState<DowntimeLog[]>([]);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationEntry[]>([]);
  const [pushSubscribersCount, setPushSubscribersCount] = useState(0);

  // Group resume modal / quick replacement link
  const [resumeLinkInput, setResumeLinkInput] = useState('');
  const [savedPremiumLink, setSavedPremiumLink] = useState('');
  const [downtimeChoice, setDowntimeChoice] = useState<'unset' | 'credit' | 'none'>('unset');
  const [downtimeSinceInput, setDowntimeSinceInput] = useState('');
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

  // Gallery composer — portfolio images shown on the customer Gallery tab
  const [gallery, setGallery] = useState<AdminGalleryItem[]>([]);
  const [editingGalleryId, setEditingGalleryId] = useState<number | null>(null);
  const [galleryTitle, setGalleryTitle] = useState('');
  const [galleryCaption, setGalleryCaption] = useState('');
  const [galleryFile, setGalleryFile] = useState<File | null>(null);
  const [galleryExtras, setGalleryExtras] = useState<File[]>([]);
  const [galleryBusy, setGalleryBusy] = useState(false);
  const [galleryPreview, setGalleryPreview] = useState<string | null>(null);

  useEffect(() => {
    if (!galleryFile) {
      setGalleryPreview(null);
      return;
    }
    const url = URL.createObjectURL(galleryFile);
    setGalleryPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [galleryFile]);

  useEffect(() => {
    if (!planImageFile) {
      setPlanImagePreview(null);
      return;
    }
    const url = URL.createObjectURL(planImageFile);
    setPlanImagePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [planImageFile]);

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
      setSavedPremiumLink(data.premiumGroup.inviteLink);
      setDowntimeChoice('unset');
      setResumeLinkInput(data.premiumGroup.inviteLink);
      setDemoForm(data.demoGroup);
      setMembers(data.members);
      setDowntimeLogs(data.downtimeLogs);
      setPosts(data.posts);
      if (Array.isArray(data.gallery)) setGallery(data.gallery as AdminGalleryItem[]);
      setNotifications(data.notifications);
      setPushSubscribersCount(data.pushSubscribersCount);
      if (Array.isArray(data.plans)) setPlans(data.plans as PlanView[]);
      if (Array.isArray(data.deposits)) setDeposits(data.deposits as DepositView[]);
      if (Array.isArray(data.channels)) {
        setChannels(data.channels as AdminDepositChannel[]);
        setChannelDraft(data.channels as AdminDepositChannel[]);
      }
      if (typeof data.currency === 'string') {
        setCurrency(data.currency);
        setCurrencyDraft(data.currency);
      }
      if (data.wallet) setWalletStats(data.wallet as AdminWalletStats);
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

  // Live refresh when a customer submits a deposit or another admin edits a plan
  useEffect(() => {
    if (!adminToken) return;
    const es = new EventSource('/api/events');
    const refresh = () => void fetchDashboard(adminToken);
    const names = ['deposit_submitted', 'plans_updated', 'admin_members_updated'];
    for (const name of names) es.addEventListener(name, refresh);
    return () => {
      for (const name of names) es.removeEventListener(name, refresh);
      es.close();
    };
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

  const premiumLinkEdited =
    premiumForm.inviteLink.trim().length > 0 &&
    premiumForm.inviteLink.trim() !== savedPremiumLink.trim();
  const linkWillResumePaused = premiumLinkEdited && premiumForm.isDown;
  const needsDowntimeChoice = premiumLinkEdited && !premiumForm.isDown && downtimeChoice === 'unset';

  const handleSaveGroups = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    if (needsDowntimeChoice) {
      showNotice('err', 'Tell me whether the previous link was down before saving the new one.');
      return;
    }

    let downtimeSince: number | null = null;
    if (premiumLinkEdited && !premiumForm.isDown && downtimeChoice === 'credit') {
      const parsed = Date.parse(downtimeSinceInput);
      if (!Number.isFinite(parsed) || parsed >= Date.now()) {
        showNotice('err', 'Enter the date and time the previous link stopped working.');
        return;
      }
      downtimeSince = parsed;
    }

    setSavingGroups(true);
    try {
      const res = await fetch('/api/admin/groups', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          premiumGroup: premiumForm,
          demoGroup: demoForm,
          downtimeSince,
          confirmNoDowntime: premiumLinkEdited && !premiumForm.isDown && downtimeChoice === 'none',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Save failed.');
      setPremiumForm(data.premiumGroup);
      setSavedPremiumLink(data.premiumGroup.inviteLink);
      setResumeLinkInput(data.premiumGroup.inviteLink);
      setDemoForm(data.demoGroup);
      setDowntimeChoice('unset');
      onDataChanged();

      if (!data.linkChanged) {
        showNotice('ok', 'Group settings updated.');
      } else {
        const parts = [
          data.graceCount
            ? `Frozen ${data.graceCount} member(s) for ${data.graceHours}h until they open the new link`
            : 'New link pushed to all members.',
        ];
        if (data.resumedCount) parts.push(`downtime closed for ${data.resumedCount} member(s)`);
        if (data.creditedCount) {
          parts.push(`${data.creditedDays} day(s) added back for ${data.creditedCount} member(s)`);
        }
        if (data.downtimeUncounted) parts.push('no downtime recorded — members may have lost days');
        showNotice(data.downtimeUncounted ? 'err' : 'ok', parts.join(' · '));
        void fetchDashboard(adminToken);
      }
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
      if (data.premiumGroup?.inviteLink) {
        setPremiumForm((prev) => ({ ...prev, ...data.premiumGroup }));
        setSavedPremiumLink(data.premiumGroup.inviteLink);
        setResumeLinkInput(data.premiumGroup.inviteLink);
      }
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

  const adminJson = async (
    url: string,
    method: 'POST' | 'PUT' | 'DELETE',
    body?: Record<string, unknown>
  ) => {
    const res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Action failed.');
    return data;
  };

  const handleCreditDeposit = async (d: DepositView) => {
    if (!adminToken) return;
    const raw = depositAmounts[String(d.id)] ?? (d.amountPkr == null ? '' : String(d.amountPkr));
    const amount = Math.round(Number(raw));
    if (!Number.isFinite(amount) || amount <= 0) {
      showNotice('err', 'Type the amount you actually received before crediting.');
      return;
    }
    try {
      const data = await adminJson(`/api/admin/deposits/${d.id}/credit`, 'POST', { amount });
      await fetchDashboard(adminToken);
      onDataChanged();
      showNotice('ok', `${data.creditedPkr} ${currency} added to the wallet (bonus included).`);
    } catch (err: unknown) {
      showNotice('err', err instanceof Error ? err.message : 'Could not credit the deposit.');
    }
  };

  const handleRejectDeposit = async (d: DepositView) => {
    if (!adminToken) return;
    const reason = window.prompt('Why is this deposit rejected? The member sees this message.', 'The transfer could not be verified.');
    if (reason === null) return;
    try {
      await adminJson(`/api/admin/deposits/${d.id}/reject`, 'POST', { reason });
      await fetchDashboard(adminToken);
      onDataChanged();
      showNotice('ok', 'Deposit rejected and the member notified.');
    } catch (err: unknown) {
      showNotice('err', err instanceof Error ? err.message : 'Could not reject the deposit.');
    }
  };

  const editPlan = (p: PlanView) => {
    setPlanDraft({
      id: p.id,
      kind: p.kind,
      name: p.name,
      days: p.valueDays ? String(p.valueDays) : '',
      price: String(p.pricePkr),
      link: p.link ?? '',
      sizeGb: p.sizeGb ? String(p.sizeGb) : '',
      fileCount: p.fileCount ? String(p.fileCount) : '',
      description: p.description ?? '',
      imageUrl: p.imageUrl ?? '',
      imageUrls: p.imageUrls ?? [],
      tag: p.tag ?? '',
      blurb: p.blurb ?? '',
      active: p.active,
    });
    setPlanImageFile(null);
    setPlanExtraFiles([]);
  };

  const handleSavePlan = async () => {
    if (!adminToken) return;
    setPlanBusy(true);
    const body: Record<string, unknown> = {
      kind: planDraft.kind,
      name: planDraft.name.trim(),
      pricePkr: Number(planDraft.price) || 0,
      tag: planDraft.tag.trim(),
      blurb: planDraft.blurb.trim(),
      active: planDraft.active,
    };
    if (planDraft.kind === 'access') body.valueDays = Number(planDraft.days) || 0;
    else {
      body.link = planDraft.link.trim();
      body.sizeGb = Number(planDraft.sizeGb) || null;
      body.fileCount = Number(planDraft.fileCount) || null;
      body.description = planDraft.description.trim();
    }
    try {
      const saved =
        planDraft.id === null
          ? await adminJson('/api/admin/plans', 'POST', body)
          : await adminJson(`/api/admin/plans/${planDraft.id}`, 'PUT', body);
      const planId = planDraft.id ?? Number(saved?.plan?.id);
      if (planImageFile && planId) {
        const form = new FormData();
        form.append('image', planImageFile);
        const res = await fetch(`/api/admin/plans/${planId}/image`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
          body: form,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'The folder was saved, but its image was not.');
      }
      if (planExtraFiles.length && planId) {
        const form = new FormData();
        for (const file of planExtraFiles) form.append('images', file);
        const res = await fetch(`/api/admin/plans/${planId}/images`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
          body: form,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'The folder was saved, but its extra images were not.');
      }
      await fetchDashboard(adminToken);
      onDataChanged();
      setPlanDraft(EMPTY_PLAN);
      setPlanImageFile(null);
      setPlanExtraFiles([]);
      showNotice('ok', planDraft.id === null ? (planDraft.kind === 'pack' ? 'Folder added.' : 'Duration added.') : 'Plan updated.');
    } catch (err: unknown) {
      showNotice('err', err instanceof Error ? err.message : 'Could not save the plan.');
    } finally {
      setPlanBusy(false);
    }
  };

  const handleRemovePlanImage = async () => {
    if (!adminToken || planDraft.id === null) return;
    setPlanBusy(true);
    try {
      await adminJson(`/api/admin/plans/${planDraft.id}/image`, 'DELETE');
      await fetchDashboard(adminToken);
      onDataChanged();
      setPlanDraft((prev) => ({ ...prev, imageUrl: '' }));
      setPlanImageFile(null);
      showNotice('ok', 'Folder image removed.');
    } catch (err: unknown) {
      showNotice('err', err instanceof Error ? err.message : 'Could not remove the image.');
    } finally {
      setPlanBusy(false);
    }
  };

  const handleRemovePlanExtra = async (url: string) => {
    if (!adminToken || planDraft.id === null) return;
    try {
      await adminJson(`/api/admin/plans/${planDraft.id}/images`, 'DELETE', { url });
      await fetchDashboard(adminToken);
      onDataChanged();
      setPlanDraft((prev) => ({ ...prev, imageUrls: prev.imageUrls.filter((u) => u !== url) }));
      showNotice('ok', 'Folder photo removed.');
    } catch (err: unknown) {
      showNotice('err', err instanceof Error ? err.message : 'Could not remove the photo.');
    }
  };

  const handleDeletePlan = async (p: PlanView) => {
    if (!adminToken) return;
    if (!window.confirm(`Remove "${p.name}"? Customers who already bought it keep access.`)) return;
    try {
      const data = await adminJson(`/api/admin/plans/${p.id}`, 'DELETE');
      await fetchDashboard(adminToken);
      onDataChanged();
      showNotice('ok', data.hidden ? 'Plan hidden — earlier buyers keep their unlock.' : 'Plan deleted.');
    } catch (err: unknown) {
      showNotice('err', err instanceof Error ? err.message : 'Could not remove the plan.');
    }
  };

  const handleSaveChannels = async () => {
    if (!adminToken) return;
    setChannelBusy(true);
    try {
      await adminJson('/api/admin/channels', 'PUT', { currency: currencyDraft, channels: channelDraft });
      await fetchDashboard(adminToken);
      onDataChanged();
      showNotice('ok', 'Deposit channels saved.');
    } catch (err: unknown) {
      showNotice('err', err instanceof Error ? err.message : 'Could not save the channels.');
    } finally {
      setChannelBusy(false);
    }
  };

  const patchChannel = (index: number, patch: Partial<AdminDepositChannel>) => {
    setChannelDraft((prev) => prev.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  };

  const handleResetPassword = async (m: AdminMemberItem) => {
    const next = window.prompt(
      `New password for ${m.customerName} (${m.accountPhone}). Tell them this password after saving.`,
      ''
    );
    if (next === null) return;
    if (next.trim().length < 6) {
      showNotice('err', 'Password must be at least 6 characters.');
      return;
    }
    await handleMemberAction(
      `/api/admin/members/${m.id}/reset-password`,
      { password: next.trim() },
      `Password reset for ${m.customerName}. Share it with them on WhatsApp.`
    );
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

  const resetGalleryForm = () => {
    setEditingGalleryId(null);
    setGalleryTitle('');
    setGalleryCaption('');
    setGalleryFile(null);
    setGalleryExtras([]);
  };

  const handleSaveGallery = async () => {
    if (!adminToken) return;
    if (!galleryTitle.trim()) {
      showNotice('err', 'Give the image a title.');
      return;
    }
    if (!editingGalleryId && !galleryFile) {
      showNotice('err', 'Choose an image to upload.');
      return;
    }
    setGalleryBusy(true);
    try {
      const form = new FormData();
      form.append('title', galleryTitle.trim());
      form.append('caption', galleryCaption.trim());
      if (galleryFile) form.append('image', galleryFile);
      for (const extra of galleryExtras) form.append('extras', extra);
      const res = await fetch(editingGalleryId ? `/api/admin/gallery/${editingGalleryId}` : '/api/admin/gallery', {
        method: editingGalleryId ? 'PUT' : 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not save the gallery image.');
      resetGalleryForm();
      await fetchDashboard(adminToken);
      onDataChanged();
      showNotice('ok', editingGalleryId ? 'Gallery image updated.' : 'Gallery image added.');
    } catch (err: unknown) {
      showNotice('err', err instanceof Error ? err.message : 'Gallery save failed.');
    } finally {
      setGalleryBusy(false);
    }
  };

  const handleRemoveGalleryMedia = async (itemId: number, url: string) => {
    if (!adminToken) return;
    try {
      await adminJson(`/api/admin/gallery/${itemId}/media`, 'DELETE', { url });
      await fetchDashboard(adminToken);
      onDataChanged();
      showNotice('ok', 'Photo removed.');
    } catch (err: unknown) {
      showNotice('err', err instanceof Error ? err.message : 'Could not remove the photo.');
    }
  };

  const handleToggleGallery = async (item: AdminGalleryItem) => {
    if (!adminToken) return;
    const form = new FormData();
    form.append('active', item.active ? '0' : '1');
    const res = await fetch(`/api/admin/gallery/${item.id}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: form,
    });
    if (res.ok) {
      await fetchDashboard(adminToken);
      onDataChanged();
      showNotice('ok', item.active ? 'Hidden from customers.' : 'Visible again.');
    }
  };

  const handleDeleteGallery = async (id: number) => {
    if (!adminToken) return;
    const res = await fetch(`/api/admin/gallery/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    if (res.ok) {
      if (editingGalleryId === id) resetGalleryForm();
      await fetchDashboard(adminToken);
      onDataChanged();
      showNotice('ok', 'Gallery image deleted.');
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
        (m.accountPhone || '').toLowerCase().includes(q) ||
        m.token.toLowerCase().includes(q)
      );
    });
  }, [members, memberFilter, memberSearch]);

  const counts = useMemo(() => {
    return {
      pending: members.filter((m) => m.membershipStatus === 'pending').length,
      awaiting: members.filter((m) => m.membershipStatus === 'awaiting').length,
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
            <span>Not joined: <strong className="text-sky-300">{counts.awaiting}</strong></span>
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
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-1 gap-1.5 rounded-2xl border border-white/[0.08] bg-[#14161A] p-1.5">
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
              <span className="truncate">Members ({members.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('wallet')}
              className={`flex min-h-[44px] items-center justify-center lg:justify-start gap-2.5 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                activeTab === 'wallet'
                  ? 'bg-lime-400 text-zinc-950'
                  : 'text-zinc-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Wallet className="h-4 w-4 shrink-0" />
              <span className="truncate">
                Wallet
                {walletStats.pendingDeposits > 0 ? ` (${walletStats.pendingDeposits})` : ''}
              </span>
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
                    {premiumForm.isDown && premiumForm.pausedAt && Date.now() - premiumForm.pausedAt > 6 * 3_600_000 && (
                      <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                        <p className="text-[11px] text-amber-100">
                          Frozen for {formatDuration(Date.now() - premiumForm.pausedAt)} across {counts.paused} member(s)
                          and their pass links are hidden. Restore a working link as soon as possible.
                        </p>
                      </div>
                    )}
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
                    disabled={savingGroups || needsDowntimeChoice}
                    className="min-h-[44px] rounded-xl bg-lime-400 px-5 py-2 text-xs font-extrabold text-zinc-950 hover:bg-lime-300 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {savingGroups ? 'Saving...' : needsDowntimeChoice ? 'Confirm Downtime' : 'Save All Changes'}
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
                        Paste a WhatsApp invite link to auto-fetch group name &amp; logo. Saving a new link freezes every
                        paid member for 48 hours: their clock only restarts when they open it, or automatically when the
                        window ends.
                      </p>
                    </div>
                    {premiumLinkEdited && (
                      <div
                        className={`rounded-xl border p-4 ${
                          linkWillResumePaused
                            ? 'border-lime-400/40 bg-lime-400/[0.07]'
                            : 'border-amber-400/40 bg-amber-400/[0.08]'
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          <AlertTriangle
                            className={`mt-0.5 h-4 w-4 shrink-0 ${
                              linkWillResumePaused ? 'text-lime-300' : 'text-amber-300'
                            }`}
                          />
                          <div className="w-full space-y-2.5">
                            <p className="text-xs font-bold text-white">
                              {linkWillResumePaused
                                ? 'Group is marked DOWN — saving closes the downtime and gives every member 48h to open the new link.'
                                : 'You replaced the link while countdowns were still running.'}
                            </p>
                            {!linkWillResumePaused && (
                              <>
                                <p className="text-[11px] text-zinc-300">
                                  Was the previous link broken before you replaced it? If yes, that dead period is added
                                  back to each member so nobody loses days.
                                </p>
                                <div className="space-y-2">
                                  <label className="flex cursor-pointer items-center gap-2 text-xs text-white">
                                    <input
                                      type="radio"
                                      name="premium-downtime"
                                      checked={downtimeChoice === 'credit'}
                                      onChange={() => {
                                        setDowntimeChoice('credit');
                                        if (!downtimeSinceInput) {
                                          setDowntimeSinceInput(toLocalInputValue(Date.now() - 2 * 3_600_000));
                                        }
                                      }}
                                      className="accent-amber-400"
                                    />
                                    <span>Yes — credit the downtime</span>
                                  </label>
                                  {downtimeChoice === 'credit' && (
                                    <div className="flex flex-wrap items-center gap-2 pl-6">
                                      <input
                                        type="datetime-local"
                                        value={downtimeSinceInput}
                                        onChange={(e) => setDowntimeSinceInput(e.target.value)}
                                        className="min-h-[40px] rounded-lg border border-white/15 bg-[#0B0C0E] px-2.5 py-1.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                                      />
                                      <span className="text-[11px] text-zinc-500">when the old link died (your time)</span>
                                    </div>
                                  )}
                                  <label className="flex cursor-pointer items-center gap-2 text-xs text-white">
                                    <input
                                      type="radio"
                                      name="premium-downtime"
                                      checked={downtimeChoice === 'none'}
                                      onChange={() => setDowntimeChoice('none')}
                                      className="accent-lime-400"
                                    />
                                    <span>No — the old link still worked (new invite from the same group)</span>
                                  </label>
                                </div>
                                {needsDowntimeChoice && (
                                  <p className="text-[11px] font-semibold text-amber-200">
                                    Pick one of the two options to unlock Save.
                                  </p>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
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
                    placeholder="Search name, phone, or account number..."
                    className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] pl-10 pr-4 text-sm text-white placeholder:text-zinc-500 focus:border-lime-400 focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[#0B0C0E] p-1 border border-white/[0.06]">
                  {(['all', 'pending', 'awaiting', 'active', 'paused', 'expired', 'rejected'] as const).map((status) => (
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
                                    : m.membershipStatus === 'awaiting'
                                    ? 'text-sky-300'
                                    : m.membershipStatus === 'paused'
                                    ? 'text-amber-300'
                                    : m.membershipStatus === 'rejected' || m.membershipStatus === 'revoked'
                                    ? 'text-red-400'
                                    : 'text-zinc-300'
                                }`}
                              >
                                {m.membershipStatus}
                              </span>
                              {m.membershipStatus === 'awaiting' && (
                                <span className="rounded-md border border-sky-400/30 bg-sky-400/10 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                                  Not joined
                                </span>
                              )}
                              {m.graceEndsAt !== null && (
                                <span className="rounded-md border border-amber-400/30 bg-amber-400/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 tabular-nums">
                                  Grace {formatDuration(Math.max(0, m.graceEndsAt - Date.now()))}
                                </span>
                              )}
                              {m.membershipStatus === 'active' && m.joinPending && (
                                <span className="rounded-md border border-white/10 px-1.5 py-0.5 text-[10px] text-zinc-400">
                                  New link unopened
                                </span>
                              )}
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
                            <div>
                              Joined: {m.joinedAt ? formatDate(m.joinedAt) : 'never'}
                            </div>
                            <div className="text-zinc-500">
                              {m.membershipStatus === 'awaiting'
                                ? 'Clock banked (starts on JOIN)'
                                : m.membershipStatus === 'paused'
                                ? 'Paused'
                                : `Exp: ${formatDate(m.expiresAt)}`}
                            </div>
                            {m.accountPhone && (
                              <div className="text-[11px] text-zinc-500">Account: {m.accountPhone}</div>
                            )}
                          </td>
                          <td className="py-3.5 pr-4 font-mono font-semibold text-white tabular-nums">
                            {m.membershipStatus === 'pending'
                              ? '—'
                              : `${m.remainingDaysExact.toFixed(1)}d`}
                            <div className="mt-0.5 font-sans text-[11px] font-normal text-zinc-500">
                              Wallet: {currency} {m.walletPkr.toLocaleString()}
                            </div>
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
                                  {m.accountPhone && (
                                    <button
                                      type="button"
                                      onClick={() => void handleResetPassword(m)}
                                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/10 bg-[#0B0C0E] px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-lime-400/50 hover:text-lime-300 cursor-pointer"
                                    >
                                      <KeyRound className="h-3.5 w-3.5" />
                                      Password
                                    </button>
                                  )}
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
          {activeTab === 'wallet' && (
            <div className="space-y-6">
              {/* Wallet totals */}
              <section className="rounded-2xl border border-white/[0.08] bg-[#14161A] p-5 sm:p-6">
                <h2 className="font-display text-lg font-bold text-white">Wallet Overview</h2>
                <p className="mt-1 text-xs text-zinc-400">
                  Money held in customer wallets, deposits waiting for you and days still banked.
                </p>
                <div className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    { label: 'Held in wallets', value: `${currency} ${walletStats.totalHeldPkr.toLocaleString()}` },
                    { label: 'Deposits to confirm', value: String(walletStats.pendingDeposits) },
                    { label: 'Days banked (unused)', value: `${walletStats.bankedDays}` },
                    { label: 'Members in 48h grace', value: String(walletStats.inGrace) },
                  ].map((stat) => (
                    <div key={stat.label} className="rounded-xl border border-white/[0.06] bg-[#0B0C0E] p-4">
                      <p className="text-[11px] uppercase tracking-wide text-zinc-500">{stat.label}</p>
                      <p className="mt-1 text-xl font-extrabold text-white tabular-nums">{stat.value}</p>
                    </div>
                  ))}
                </div>
              </section>

              {/* Deposit confirmations */}
              <section className="rounded-2xl border border-white/[0.08] bg-[#14161A] p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-bold text-white">Deposit Requests</h2>
                    <p className="mt-1 text-xs text-zinc-400">
                      Confirm the amount you actually received — the channel bonus is added on top automatically.
                    </p>
                  </div>
                  <span
                    className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${
                      walletStats.pendingDeposits > 0
                        ? 'border-amber-400/40 bg-amber-400/10 text-amber-200'
                        : 'border-white/10 bg-white/5 text-zinc-400'
                    }`}
                  >
                    {walletStats.pendingDeposits} waiting
                  </span>
                </div>

                {deposits.length === 0 ? (
                  <p className="mt-4 rounded-xl border border-white/[0.06] bg-[#0B0C0E] p-6 text-center text-sm text-zinc-400">
                    No deposits yet. Customers send money to a channel, then enter the TID or attach a screenshot — it lands here.
                  </p>
                ) : (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-white/[0.08] text-zinc-400">
                          <th className="py-3 pr-4 font-medium">Customer</th>
                          <th className="py-3 pr-4 font-medium">Channel</th>
                          <th className="py-3 pr-4 font-medium">Sent</th>
                          <th className="py-3 pr-4 font-medium">Amount received</th>
                          <th className="py-3 pr-4 font-medium">State</th>
                          <th className="py-3 text-right font-medium">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {deposits.map((d) => (
                          <tr key={d.id} className="hover:bg-white/[0.02]">
                            <td className="py-3.5 pr-4">
                              <p className="font-semibold text-white">{d.phone || `user #${d.userId}`}</p>
                              {d.groupPhone && <p className="mt-0.5 text-zinc-500">Add to group: {d.groupPhone}</p>}
                              {d.note && <p className="mt-0.5 text-zinc-500">{d.note}</p>}
                            </td>
                            <td className="py-3.5 pr-4">
                              <p className="text-white">{d.channelName}</p>
                              <p className="text-zinc-500">
                                bonus {d.bonusPct >= 0 ? '+' : ''}
                                {d.bonusPct}%
                              </p>
                            </td>
                            <td className="py-3.5 pr-4">
                              {d.screenshotUrl ? (
                                <button
                                  type="button"
                                  onClick={() => setInspectScreenshotUrl(d.screenshotUrl)}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-zinc-200 hover:bg-white/10 cursor-pointer"
                                >
                                  <ImageIcon className="h-3.5 w-3.5" />
                                  View
                                </button>
                              ) : (
                                <span className="text-zinc-500">{d.tid ? 'Screenshot not sent' : 'No proof'}</span>
                              )}
                              {d.tid && <p className="mt-1 text-zinc-300">TID {d.tid}</p>}
                              <p className="mt-1 text-zinc-500">{formatDateTime(d.createdAt)}</p>
                            </td>
                            <td className="py-3.5 pr-4">
                              {d.state === 'pending' ? (
                                <input
                                  type="number"
                                  min={1}
                                  value={depositAmounts[String(d.id)] ?? (d.amountPkr == null ? '' : String(d.amountPkr))}
                                  onChange={(e) =>
                                    setDepositAmounts((prev) => ({ ...prev, [String(d.id)]: e.target.value }))
                                  }
                                  placeholder={currency}
                                  className="min-h-[40px] w-28 rounded-lg border border-white/10 bg-[#0B0C0E] px-3 text-sm text-white focus:border-lime-400 focus:outline-none"
                                />
                              ) : (
                                <span className="tabular-nums text-white">
                                  {d.amountPkr == null ? '—' : `${currency} ${d.amountPkr.toLocaleString()}`}
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 pr-4">
                              <span
                                className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold capitalize ${
                                  d.state === 'credited'
                                    ? 'border-lime-400/30 bg-lime-400/10 text-lime-200'
                                    : d.state === 'rejected'
                                      ? 'border-red-500/30 bg-red-500/10 text-red-200'
                                      : 'border-amber-400/30 bg-amber-400/10 text-amber-200'
                                }`}
                              >
                                {d.state}
                              </span>
                            </td>
                            <td className="py-3.5">
                              {d.state === 'pending' ? (
                                <div className="flex justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => void handleCreditDeposit(d)}
                                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-lime-400 px-3 py-1.5 text-xs font-extrabold text-zinc-950 hover:bg-lime-300 cursor-pointer"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    Credit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleRejectDeposit(d)}
                                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-bold text-red-200 hover:bg-red-500/20 cursor-pointer"
                                  >
                                    <XCircle className="h-3.5 w-3.5" />
                                    Reject
                                  </button>
                                </div>
                              ) : (
                                <p className="text-right text-zinc-500">Handled</p>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Plan builder */}
              <section className="rounded-2xl border border-white/[0.08] bg-[#14161A] p-5 sm:p-6">
                <h2 className="font-display text-lg font-bold text-white">Group days &amp; folders</h2>
                <p className="mt-1 text-xs text-zinc-400">
                  Durations are what customers pick when they tap the paid group; the clock starts on JOIN. Folders are the mega
                  links shown on the Folders tab.
                </p>

                {(['access', 'pack'] as const).map((kind) => {
                  const rows = plans.filter((p) => p.kind === kind);
                  return (
                    <div key={kind} className="mt-5">
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                        {kind === 'access' ? 'Paid group durations' : 'Video folders'}
                      </h3>
                      <div className="mt-2 overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-white/[0.08] text-zinc-400">
                              <th className="py-3 pr-4 font-medium">{kind === 'access' ? 'Duration' : 'Folder'}</th>
                              <th className="py-3 pr-4 font-medium">{kind === 'access' ? 'Gives' : 'Contents'}</th>
                              <th className="py-3 pr-4 font-medium">Price</th>
                              <th className="py-3 pr-4 font-medium">Visible</th>
                              <th className="py-3 text-right font-medium">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/[0.06]">
                            {rows.length === 0 && (
                              <tr>
                                <td colSpan={5} className="py-4 text-zinc-500">
                                  {kind === 'access'
                                    ? 'Nothing on offer yet — add 1 day, 1 week and 30 days below.'
                                    : 'No folders yet — add the mega links you sell below.'}
                                </td>
                              </tr>
                            )}
                            {rows.map((p) => (
                              <tr key={p.id} className={`hover:bg-white/[0.02] ${p.active ? '' : 'opacity-50'}`}>
                                <td className="py-3.5 pr-4">
                                  <p className="font-semibold text-white">{p.name}</p>
                                  {p.kind === 'pack' && <p className="mt-0.5 max-w-[240px] truncate text-zinc-500">{p.link}</p>}
                                </td>
                                <td className="py-3.5 pr-4 text-zinc-400">
                                  {p.kind === 'access' ? (
                                    `${p.valueDays} day(s)`
                                  ) : (
                                    [p.sizeGb ? `${p.sizeGb} GB` : null, p.fileCount ? `${p.fileCount} files` : null]
                                      .filter(Boolean)
                                      .join(' · ') || '—'
                                  )}
                                  {p.kind === 'pack' && p.description && (
                                    <p className="mt-0.5 max-w-[240px] text-zinc-500">{p.description}</p>
                                  )}
                                </td>
                                <td className="py-3.5 pr-4 tabular-nums text-white">
                                  {currency} {p.pricePkr.toLocaleString()}
                                </td>
                                <td className="py-3.5 pr-4">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void (async () => {
                                        if (!adminToken) return;
                                        try {
                                          await adminJson(`/api/admin/plans/${p.id}`, 'PUT', { active: !p.active });
                                          await fetchDashboard(adminToken);
                                          onDataChanged();
                                        } catch (err: unknown) {
                                          showNotice('err', err instanceof Error ? err.message : 'Could not update the plan.');
                                        }
                                      })()
                                    }
                                    className={`min-h-[36px] rounded-lg border px-3 py-1.5 text-xs font-bold cursor-pointer ${
                                      p.active
                                        ? 'border-lime-400/30 bg-lime-400/10 text-lime-200'
                                        : 'border-white/10 bg-white/5 text-zinc-400'
                                    }`}
                                  >
                                    {p.active ? 'Live' : 'Hidden'}
                                  </button>
                                </td>
                                <td className="py-3.5">
                                  <div className="flex justify-end gap-2">
                                    <button
                                      type="button"
                                      onClick={() => editPlan(p)}
                                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold text-zinc-200 hover:bg-white/10 cursor-pointer"
                                    >
                                      <Edit3 className="h-3.5 w-3.5" />
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleDeletePlan(p)}
                                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-bold text-red-200 hover:bg-red-500/20 cursor-pointer"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                      Remove
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })}

                <div className="mt-5 rounded-xl border border-white/[0.06] bg-[#0B0C0E] p-4 sm:p-5">
                  <h3 className="text-sm font-bold text-white">
                    {planDraft.id === null
                      ? planDraft.kind === 'pack'
                        ? 'Add a folder'
                        : 'Add a duration'
                      : `Edit “${planDraft.name}”`}
                  </h3>
                  <div className="mt-3 flex gap-1 rounded-xl border border-white/[0.06] bg-[#14161A] p-1">
                    {(['access', 'pack'] as const).map((kind) => (
                      <button
                        key={kind}
                        type="button"
                        onClick={() => setPlanDraft((prev) => ({ ...prev, kind }))}
                        className={`min-h-[38px] flex-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                          planDraft.kind === kind ? 'bg-lime-400 text-zinc-950' : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {kind === 'access' ? 'Group days (duration)' : 'Folder (mega link)'}
                      </button>
                    ))}
                  </div>

                  <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs text-zinc-400">Name</label>
                      <input
                        type="text"
                        value={planDraft.name}
                        onChange={(e) => setPlanDraft((prev) => ({ ...prev, name: e.target.value }))}
                        placeholder={planDraft.kind === 'pack' ? 'Mega Links Vault' : '1 Week'}
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#14161A] px-3.5 text-sm text-white focus:border-lime-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-zinc-400">Price ({currency})</label>
                      <input
                        type="number"
                        min={1}
                        value={planDraft.price}
                        onChange={(e) => setPlanDraft((prev) => ({ ...prev, price: e.target.value }))}
                        placeholder="1500"
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#14161A] px-3.5 text-sm text-white tabular-nums focus:border-lime-400 focus:outline-none"
                      />
                    </div>
                    {planDraft.kind === 'access' ? (
                      <div>
                        <label className="block text-xs text-zinc-400">Days granted</label>
                        <input
                          type="number"
                          min={1}
                          value={planDraft.days}
                          onChange={(e) => setPlanDraft((prev) => ({ ...prev, days: e.target.value }))}
                          placeholder="7"
                          className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#14161A] px-3.5 text-sm text-white tabular-nums focus:border-lime-400 focus:outline-none"
                        />
                      </div>
                    ) : (
                      <div>
                        <label className="block text-xs text-zinc-400">Mega link (https://…)</label>
                        <input
                          type="url"
                          value={planDraft.link}
                          onChange={(e) => setPlanDraft((prev) => ({ ...prev, link: e.target.value }))}
                          placeholder="https://drive.google.com/drive/folders/…"
                          className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#14161A] px-3.5 text-sm text-white focus:border-lime-400 focus:outline-none"
                        />
                      </div>
                    )}
                    {planDraft.kind === 'pack' && (
                      <>
                        <div>
                          <label className="block text-xs text-zinc-400">Size (GB)</label>
                          <input
                            type="number"
                            min={0}
                            step="0.1"
                            value={planDraft.sizeGb}
                            onChange={(e) => setPlanDraft((prev) => ({ ...prev, sizeGb: e.target.value }))}
                            placeholder="4.5"
                            className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#14161A] px-3.5 text-sm text-white tabular-nums focus:border-lime-400 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-zinc-400">Number of files</label>
                          <input
                            type="number"
                            min={0}
                            value={planDraft.fileCount}
                            onChange={(e) => setPlanDraft((prev) => ({ ...prev, fileCount: e.target.value }))}
                            placeholder="120"
                            className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#14161A] px-3.5 text-sm text-white tabular-nums focus:border-lime-400 focus:outline-none"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs text-zinc-400">Cover image (shown at the top of the folder card)</label>
                          <label className="mt-1 flex min-h-[48px] cursor-pointer items-center gap-2 rounded-xl border border-dashed border-white/15 bg-white/[0.03] px-3.5 text-xs text-zinc-400 hover:bg-white/[0.07]">
                            <Upload className="h-3.5 w-3.5" />
                            {planImageFile?.name ?? (planDraft.imageUrl ? 'Replace the current image' : 'Choose an image')}
                            <input
                              type="file"
                              accept="image/*"
                              className="sr-only"
                              onChange={(e) => setPlanImageFile(e.target.files?.[0] ?? null)}
                            />
                          </label>
                          {(planImagePreview ?? planDraft.imageUrl) && (
                            <div className="mt-3 flex items-center gap-3">
                              <img
                                src={planImagePreview ?? planDraft.imageUrl}
                                alt=""
                                className="h-24 w-40 rounded-xl border border-white/10 object-cover"
                              />
                              {planDraft.id !== null && (
                                <button
                                  type="button"
                                  disabled={planBusy}
                                  onClick={() => void handleRemovePlanImage()}
                                  className="inline-flex min-h-[40px] items-center rounded-xl border border-white/10 bg-white/5 px-3.5 text-xs font-bold text-zinc-300 hover:bg-white/10 cursor-pointer"
                                >
                                  Remove image
                                </button>
                              )}
                            </div>
                          )}
                          <p className="mt-2 text-[11px] text-zinc-500">
                            The image uploads with the folder. Landscape, about 1200×800, looks best.
                          </p>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs text-zinc-400">
                            More images (optional — customers see these when they tap the cover)
                          </label>
                          <label className="mt-1 flex min-h-[48px] cursor-pointer items-center gap-2 rounded-xl border border-dashed border-white/15 bg-white/[0.03] px-3.5 text-xs text-zinc-400 hover:bg-white/[0.07]">
                            <Upload className="h-3.5 w-3.5" />
                            {planExtraFiles.length ? `${planExtraFiles.length} selected` : 'Choose up to 8 images'}
                            <input
                              type="file"
                              accept="image/*,video/*"
                              multiple
                              className="sr-only"
                              onChange={(e) => {
                                const picked = Array.from(e.target.files ?? []);
                                setPlanExtraFiles((prev) => [...prev, ...picked].slice(0, 8));
                                e.target.value = '';
                              }}
                            />
                          </label>
                          {planExtraFiles.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {planExtraFiles.map((f, i) => (
                                <span
                                  key={`${f.name}-${i}-${f.size}`}
                                  className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-[11px] text-zinc-300"
                                >
                                  <span className="max-w-[160px] truncate">{f.name}</span>
                                  <button
                                    type="button"
                                    aria-label={`Remove ${f.name}`}
                                    onClick={() => setPlanExtraFiles((prev) => prev.filter((_, j) => j !== i))}
                                    className="text-zinc-500 hover:text-white cursor-pointer"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                </span>
                              ))}
                            </div>
                          )}
                          {planDraft.id !== null && planDraft.imageUrls.length > 0 && (
                            <div className="mt-3 flex flex-wrap gap-2">
                              {planDraft.imageUrls.map((url) => (
                                <div key={url} className="relative">
                                  <img src={url} alt="" className="h-16 w-16 rounded-lg border border-white/10 object-cover" />
                                  <button
                                    type="button"
                                    aria-label="Remove this folder photo"
                                    onClick={() => void handleRemovePlanExtra(url)}
                                    className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-white/20 bg-[#0B0C0E] text-zinc-300 hover:text-white cursor-pointer"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </>
                    )}
                    <div>
                      <label className="block text-xs text-zinc-400">Badge (optional)</label>
                      <input
                        type="text"
                        value={planDraft.tag}
                        onChange={(e) => setPlanDraft((prev) => ({ ...prev, tag: e.target.value }))}
                        placeholder="BEST VALUE"
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#14161A] px-3.5 text-sm text-white focus:border-lime-400 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="mt-4">
                    <label className="block text-xs text-zinc-400">Short description (optional)</label>
                    <input
                      type="text"
                      value={planDraft.blurb}
                      onChange={(e) => setPlanDraft((prev) => ({ ...prev, blurb: e.target.value }))}
                      placeholder={planDraft.kind === 'pack' ? 'Full 2026 collection' : 'Seven days in the paid group.'}
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#14161A] px-3.5 text-sm text-white focus:border-lime-400 focus:outline-none"
                    />
                  </div>
                  {planDraft.kind === 'pack' && (
                    <div className="mt-4">
                      <label className="block text-xs text-zinc-400">What is included (shown on the folder card)</label>
                      <textarea
                        rows={3}
                        value={planDraft.description}
                        onChange={(e) => setPlanDraft((prev) => ({ ...prev, description: e.target.value }))}
                        placeholder="25 workout videos, no gear needed + the printable plan."
                        className="mt-1 w-full rounded-xl border border-white/10 bg-[#14161A] px-3.5 py-3 text-sm text-white focus:border-lime-400 focus:outline-none"
                      />
                    </div>
                  )}

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={planDraft.active}
                        onChange={(e) => setPlanDraft((prev) => ({ ...prev, active: e.target.checked }))}
                        className="h-4 w-4 accent-lime-400"
                      />
                      Show in the app
                    </label>
                    <div className="flex gap-2">
                      {planDraft.id !== null && (
                        <button
                          type="button"
                          onClick={() => {
                            setPlanDraft(EMPTY_PLAN);
                            setPlanImageFile(null);
                            setPlanExtraFiles([]);
                          }}
                          className="inline-flex min-h-[44px] items-center rounded-xl border border-white/10 bg-white/5 px-4 text-xs font-bold text-zinc-300 hover:bg-white/10 cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={planBusy}
                        onClick={() => void handleSavePlan()}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-lime-400 px-5 text-xs font-extrabold text-zinc-950 hover:bg-lime-300 disabled:opacity-50 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {planBusy ? 'Saving...' : planDraft.id === null ? (planDraft.kind === 'pack' ? 'Add folder' : 'Add duration') : 'Save'}
                      </button>
                    </div>
                  </div>
                </div>
              </section>

              {/* Deposit channels */}
              <section className="rounded-2xl border border-white/[0.08] bg-[#14161A] p-5 sm:p-6">
                <h2 className="font-display text-lg font-bold text-white">Deposit Channels</h2>
                <p className="mt-1 text-xs text-zinc-400">
                  These are the accounts customers transfer to. A positive bonus rewards them, a negative fee is deducted.
                </p>

                <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs text-zinc-400">Currency label</label>
                    <input
                      type="text"
                      value={currencyDraft}
                      onChange={(e) => setCurrencyDraft(e.target.value)}
                      maxLength={8}
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 text-sm text-white focus:border-lime-400 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2 flex items-end">
                    <button
                      type="button"
                      onClick={() =>
                        setChannelDraft((prev) => [
                          ...prev,
                          {
                            id: `ch${Date.now().toString().slice(-6)}`,
                            name: `Channel ${prev.length + 1}`,
                            holder: '',
                            number: '',
                            bonusPct: 0,
                            instructions: [],
                            active: true,
                          },
                        ])
                      }
                      disabled={channelDraft.length >= 12}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 text-xs font-bold text-zinc-200 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add channel
                    </button>
                  </div>
                </div>

                <div className="mt-4 space-y-4">
                  {channelDraft.map((ch, i) => (
                    <div key={ch.id + String(i)} className="rounded-xl border border-white/[0.06] bg-[#0B0C0E] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-xs font-bold uppercase tracking-wide text-zinc-400">Channel {i + 1}</p>
                        <div className="flex items-center gap-3">
                          <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={ch.active}
                              onChange={(e) => patchChannel(i, { active: e.target.checked })}
                              className="h-4 w-4 accent-lime-400"
                            />
                            Offered
                          </label>
                          <button
                            type="button"
                            onClick={() => setChannelDraft((prev) => prev.filter((_, x) => x !== i))}
                            disabled={channelDraft.length <= 1}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 text-xs font-bold text-red-200 hover:bg-red-500/20 disabled:opacity-40 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Remove
                          </button>
                        </div>
                      </div>
                      <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <input
                          type="text"
                          value={ch.name}
                          onChange={(e) => patchChannel(i, { name: e.target.value })}
                          placeholder="Name (EasyPaisa)"
                          className="min-h-[44px] rounded-xl border border-white/10 bg-[#14161A] px-3.5 text-sm text-white focus:border-lime-400 focus:outline-none"
                        />
                        <input
                          type="text"
                          value={ch.holder}
                          onChange={(e) => patchChannel(i, { holder: e.target.value })}
                          placeholder="Account holder"
                          className="min-h-[44px] rounded-xl border border-white/10 bg-[#14161A] px-3.5 text-sm text-white focus:border-lime-400 focus:outline-none"
                        />
                        <input
                          type="text"
                          value={ch.number}
                          onChange={(e) => patchChannel(i, { number: e.target.value })}
                          placeholder="Number / IBAN"
                          className="min-h-[44px] rounded-xl border border-white/10 bg-[#14161A] px-3.5 text-sm text-white focus:border-lime-400 focus:outline-none"
                        />
                      </div>
                      <div className="mt-3 grid grid-cols-1 sm:grid-cols-4 gap-3">
                        <div>
                          <label className="block text-xs text-zinc-400">Bonus %</label>
                          <input
                            type="number"
                            min={-50}
                            max={50}
                            value={ch.bonusPct}
                            onChange={(e) => patchChannel(i, { bonusPct: Number(e.target.value) })}
                            className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#14161A] px-3.5 text-sm text-white tabular-nums focus:border-lime-400 focus:outline-none"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <label className="block text-xs text-zinc-400">
                            Instruction line (only the first line shows on the deposit screen)
                          </label>
                          <textarea
                            rows={1}
                            value={ch.instructions.join('\n')}
                            onChange={(e) =>
                              patchChannel(i, { instructions: e.target.value.split('\n').slice(0, 6) })
                            }
                            placeholder="Send it from your Easypaisa app, then add the proof below."
                            className="mt-1 w-full rounded-xl border border-white/10 bg-[#14161A] px-3.5 py-2.5 text-sm text-white focus:border-lime-400 focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-5 flex justify-end">
                  <button
                    type="button"
                    disabled={channelBusy}
                    onClick={() => void handleSaveChannels()}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-lime-400 px-5 text-xs font-extrabold text-zinc-950 hover:bg-lime-300 disabled:opacity-50 cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {channelBusy ? 'Saving...' : 'Save channels'}
                  </button>
                </div>
              </section>
            </div>
          )}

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

              {/* Gallery — portfolio images shown on the customer Gallery tab */}
              <section className="rounded-2xl border border-white/[0.08] bg-[#14161A] p-5 sm:p-6">
                <h2 className="font-display text-lg font-bold text-white">
                  {editingGalleryId ? 'Edit Gallery Image' : 'Add a Portfolio Image'}
                </h2>
                <p className="mt-1 text-xs text-zinc-400">
                  These land on the Gallery tab of every customer app — show people what they get before they pay.
                </p>

                <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs text-zinc-400">Title</label>
                    <input
                      type="text"
                      value={galleryTitle}
                      onChange={(e) => setGalleryTitle(e.target.value)}
                      placeholder="e.g. Before / after retouch set"
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 text-sm text-white focus:border-lime-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400">Caption (optional)</label>
                    <input
                      type="text"
                      value={galleryCaption}
                      onChange={(e) => setGalleryCaption(e.target.value)}
                      placeholder="One line shown under the image"
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 text-sm text-white focus:border-lime-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400">
                      {editingGalleryId ? 'Replace image (optional)' : 'Image'}
                    </label>
                    <label className="mt-1 flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-white/15 bg-[#0B0C0E] px-3 text-xs text-zinc-300 hover:border-lime-400/50">
                      <Upload className="h-3.5 w-3.5" />
                      <span className="truncate">{galleryFile ? galleryFile.name : 'Choose a JPG or PNG'}</span>
                      <input
                        type="file"
                        accept="image/*,video/*"
                        className="sr-only"
                        onChange={(e) => setGalleryFile(e.target.files?.[0] ?? null)}
                      />
                    </label>
                  </div>
                </div>

                <div className="mt-4">
                  <label className="block text-xs text-zinc-400">
                    More photos / videos (optional — they open when a customer taps the cover)
                  </label>
                  <label className="mt-1 flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-white/15 bg-[#0B0C0E] px-3 text-xs text-zinc-300 hover:border-lime-400/50">
                    <Upload className="h-3.5 w-3.5" />
                    {galleryExtras.length ? `${galleryExtras.length} selected` : 'Choose up to 8 files'}
                    <input
                      type="file"
                      accept="image/*,video/*"
                      multiple
                      className="sr-only"
                      onChange={(e) => {
                        const picked = Array.from(e.target.files ?? []);
                        setGalleryExtras((prev) => [...prev, ...picked].slice(0, 8));
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {galleryExtras.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {galleryExtras.map((f, i) => (
                        <span
                          key={`${f.name}-${i}-${f.size}`}
                          className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-[11px] text-zinc-300"
                        >
                          <span className="max-w-[160px] truncate">{f.name}</span>
                          <button
                            type="button"
                            aria-label={`Remove ${f.name}`}
                            onClick={() => setGalleryExtras((prev) => prev.filter((_, j) => j !== i))}
                            className="text-zinc-500 hover:text-white cursor-pointer"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {editingGalleryId && (() => {
                  const item = gallery.find((g) => g.id === editingGalleryId);
                  return item && item.mediaUrls.length > 0 ? (
                    <div className="mt-4">
                      <p className="text-xs text-zinc-400">Saved extra media</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {item.mediaUrls.map((url) => (
                          <div key={url} className="relative">
                            <img src={url} alt="" className="h-16 w-16 rounded-lg border border-white/10 object-cover" />
                            <button
                              type="button"
                              aria-label="Remove this photo"
                              onClick={() => void handleRemoveGalleryMedia(item.id, url)}
                              className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-white/20 bg-[#0B0C0E] text-zinc-300 hover:text-white cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null;
                })()}

                {galleryPreview && (
                  <img
                    src={galleryPreview}
                    alt="Selected portfolio image"
                    className="mt-4 h-32 w-full rounded-xl border border-white/10 object-cover"
                  />
                )}

                <div className="mt-4 flex items-center justify-end gap-2">
                  {editingGalleryId && (
                    <button
                      type="button"
                      onClick={resetGalleryForm}
                      className="min-h-[44px] rounded-xl border border-white/10 px-4 py-2 text-xs font-medium text-zinc-300 hover:text-white cursor-pointer"
                    >
                      Cancel Edit
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleSaveGallery()}
                    disabled={galleryBusy}
                    className="min-h-[44px] rounded-xl bg-lime-400 px-5 py-2 text-xs font-extrabold text-zinc-950 hover:bg-lime-300 disabled:opacity-50 cursor-pointer"
                  >
                    {galleryBusy ? 'Saving...' : editingGalleryId ? 'Update Image' : 'Add to Gallery'}
                  </button>
                </div>

                {gallery.length === 0 ? (
                  <p className="mt-5 border-t border-white/[0.06] pt-4 text-xs text-zinc-400">
                    No portfolio images yet — the Gallery tab shows an empty state until you add one.
                  </p>
                ) : (
                  <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 border-t border-white/[0.06] pt-4">
                    {gallery.map((g) => (
                      <div
                        key={g.id}
                        className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-[#0B0C0E] p-3"
                      >
                        <img
                          src={g.imageUrl}
                          alt={g.title}
                          className={`h-14 w-14 shrink-0 rounded-lg object-cover ${g.active ? '' : 'opacity-40'}`}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-white truncate">{g.title}</p>
                          <p className="text-xs text-zinc-400 truncate">
                            {g.mediaUrls.length > 0 ? `${g.mediaUrls.length + 1} items · ` : ''}
                            {g.caption || (g.active ? 'Visible to customers' : 'Hidden')}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleToggleGallery(g)}
                            title={g.active ? 'Hide from customers' : 'Make visible'}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 text-xs text-zinc-300 hover:text-white cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            {g.active ? 'Hide' : 'Show'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingGalleryId(g.id);
                              setGalleryTitle(g.title);
                              setGalleryCaption(g.caption || '');
                              setGalleryFile(null);
                              setGalleryExtras([]);
                            }}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 text-xs text-zinc-300 hover:text-white cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteGallery(g.id)}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-500/30 px-2.5 py-1 text-xs text-red-300 hover:bg-red-500/10 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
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
              <span className="text-sm font-semibold text-white">Payment screenshot</span>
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
