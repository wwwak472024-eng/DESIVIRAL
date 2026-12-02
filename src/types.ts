export type PaymentStatus = 'pending' | 'approved' | 'rejected';
export type MembershipStatus = 'pending' | 'active' | 'paused' | 'expired' | 'revoked' | 'rejected';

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

export interface MemberSnapshot {
  id: number;
  token: string;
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
}

export interface AdminMemberItem extends MemberSnapshot {
  screenshotUrl: string;
  recoveryEmail: string | null;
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
}
