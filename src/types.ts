export type PaymentStatus = 'pending' | 'approved' | 'rejected';
export type MembershipStatus = 'pending' | 'awaiting' | 'active' | 'paused' | 'expired' | 'revoked' | 'rejected';

export interface AccountUser {
  id: number;
  phone: string;
  displayName: string | null;
  createdAt: number;
  walletPkr: number;
}

export type PlanKind = 'access' | 'pack';

export interface PlanView {
  id: number;
  kind: PlanKind;
  name: string;
  blurb: string | null;
  tag: string | null;
  valueDays: number | null;
  pricePkr: number;
  active: boolean;
  sortOrder: number;
  /** Folder (pack) details shown on the Folders page. */
  sizeGb: number | null;
  fileCount: number | null;
  description: string | null;
  /** Cover image for a folder, shown on the Folders page. */
  imageUrl: string | null;
  /** Extra shots opened when the customer taps the cover. */
  imageUrls: string[];
  /** Only present for a pack this account already unlocked. */
  link?: string;
  unlocked?: boolean;
}

export interface AdminWalletStats {
  totalHeldPkr: number;
  pendingDeposits: number;
  bankedDays: number;
  inGrace: number;
}

export interface DepositChannelView {
  id: string;
  name: string;
  holder: string;
  number: string;
  bonusPct: number;
  instructions: string[];
}

export interface AdminDepositChannel extends DepositChannelView {
  active: boolean;
}

export type DepositState = 'pending' | 'credited' | 'rejected';

/** What the customer sends on the second deposit step. */
export interface DepositSubmission {
  channelId: string;
  amountPkr: number;
  tid?: string;
  groupPhone?: string;
  file?: File | null;
  /** Required when nobody is signed in — the number the wallet will be attached to. */
  phone?: string | null;
}

export interface DepositView {
  id: number;
  userId: number;
  channel: string;
  channelName: string;
  bonusPct: number;
  amountPkr: number | null;
  state: DepositState;
  note: string | null;
  tid?: string | null;
  groupPhone?: string | null;
  screenshotUrl: string | null;
  createdAt: number;
  phone?: string | null;
}

export interface WalletTxnView {
  id: number;
  kind: 'in' | 'out';
  label: string;
  amountPkr: number;
  balanceAfter: number;
  refType: string | null;
  refId: number | null;
  createdAt: number;
}

export interface PackUnlockView {
  planId: number;
  name: string;
  link: string;
  pricePaid: number;
  createdAt: number;
}

export interface WalletSnapshot {
  walletPkr: number;
  txns: WalletTxnView[];
  deposits: DepositView[];
  unlocks: PackUnlockView[];
  plans: PlanView[];
}

export interface PublicPremiumGroup {
  name: string;
  imageUrl: string;
  pricePkr: number;
  durationDays: number;
  isDown: boolean;
  pausedAt: number | null;
  easypaisaName: string;
  easypaisaNumber: string;
  linkUpdatedAt: number;
}

export interface AdminPremiumGroup extends PublicPremiumGroup {
  inviteLink: string;
}

export interface DemoGroup {
  name: string;
  imageUrl: string;
  inviteLink: string;
}

export interface PostItem {
  id: number;
  title: string;
  body: string;
  type: 'video' | 'tutorial' | 'image' | 'text';
  mediaUrl: string | null;
  status: 'published' | 'scheduled';
  scheduledAt: number | null;
  publishedAt: number | null;
  createdAt: number;
}

/** One portfolio image on the Gallery tab. */
export interface GalleryItem {
  id: number;
  title: string;
  caption: string | null;
  imageUrl: string;
  /** Extra photos/videos that open with the cover. */
  mediaUrls: string[];
}

export interface AdminGalleryItem extends GalleryItem {
  active: boolean;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

export interface MemberSnapshot {
  id: number;
  token: string;
  userId: number | null;
  customerName: string;
  whatsappNumber: string;
  paymentStatus: PaymentStatus;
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
  /** Approved but never tapped JOIN — the 30 days are banked, not running. */
  mustJoin: boolean;
  /** The published link is newer than the one he last opened. */
  joinPending: boolean;
  /** When the 48h window for the new link closes; null outside that window. */
  graceEndsAt: number | null;
  joinedAt: number | null;
}

export interface AdminMemberItem extends MemberSnapshot {
  screenshotUrl: string | null;
  accountPhone: string | null;
  walletPkr: number;
}

export interface LedgerEntry {
  id: number;
  eventType: string;
  deltaMs: number;
  note: string;
  createdAt: number;
}

export interface NotificationEntry {
  id: number;
  targetToken?: string | null;
  title: string;
  body: string;
  url: string;
  type: string;
  createdAt: number;
}

export interface DowntimeLog {
  id: number;
  pausedAt: number;
  resumedAt: number | null;
  durationMs: number | null;
  affectedCount: number;
  note: string;
}

export interface PublicConfigResponse {
  serverTime: number;
  vapidPublicKey: string;
  premiumGroup: PublicPremiumGroup;
  demoGroup: DemoGroup;
  posts: PostItem[];
  plans: PlanView[];
  gallery: GalleryItem[];
  currency: string;
  channels: DepositChannelView[];
}

export interface MeResponse {
  serverTime: number;
  user: AccountUser;
  membership: MemberSnapshot | null;
  ledger: LedgerEntry[];
  notifications: NotificationEntry[];
  wallet: WalletSnapshot | null;
}
