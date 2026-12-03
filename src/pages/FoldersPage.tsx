import React, { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { GroupCard, SectionHead, money } from '../components/ui.tsx';
import { Lightbox } from '../components/Lightbox.tsx';
import { describePass, formatCountdown, type Route } from '../lib/state.ts';
import type { MemberSnapshot, PlanView, PublicConfigResponse, WalletSnapshot } from '../types.ts';

interface Props {
  config: PublicConfigResponse | null;
  membership: MemberSnapshot | null;
  wallet: WalletSnapshot | null;
  signedIn: boolean;
  now: number;
  busyPlanId: number | null;
  onNavigate: (route: Route) => void;
  onBuy: (plan: PlanView) => void;
}

export function folderSpec(plan: PlanView): string[] {
  const parts: string[] = [];
  if (plan.sizeGb) parts.push(`${plan.sizeGb} GB`);
  if (plan.fileCount) parts.push(`${plan.fileCount} files`);
  return parts;
}

export const FoldersPage: React.FC<Props> = ({ config, membership, wallet, signedIn, now, busyPlanId, onNavigate, onBuy }) => {
  const currency = config?.currency ?? 'Rs';
  const plans = wallet?.plans?.length ? wallet.plans : (config?.plans ?? []);
  const folders = plans.filter((p) => p.kind === 'pack');
  const pass = describePass(membership, config, signedIn, now);
  const walletPkr = wallet?.walletPkr ?? 0;
  const [viewing, setViewing] = useState<{ title: string; media: string[] } | null>(null);

  return (
    <div className="page">
      <div className="hero">
        <div className="row between">
          <div>
            <div className="lbl">{pass.label}</div>
            <div className="big">{pass.showClock ? formatCountdown(pass.remainingMs) : 'Video folders'}</div>
          </div>
          <div style={{ textAlign: 'right', fontSize: 11.5, opacity: 0.9 }}>
            Wallet
            <div style={{ fontSize: 17, fontWeight: 900 }} className="tabular">
              {money(currency, walletPkr)}
            </div>
          </div>
        </div>
        <p style={{ fontSize: 12, opacity: 0.92, marginTop: 10 }}>
          Each folder is one link to a full video collection — buy it once, it stays yours.
        </p>
      </div>

      {membership?.graceEndsAt && membership.graceEndsAt > now && (
        <div className="alert">
          <div className="row" style={{ gap: 8 }}>
            <AlertTriangle size={16} />
            <b>New group link waiting — {formatCountdown(membership.graceEndsAt - now)} left</b>
          </div>
          <div style={{ marginTop: 4 }}>Open it on the Home tab before the window closes; your days stay frozen until you do.</div>
        </div>
      )}

      <SectionHead title="Mega link folders" action="Group days" onAction={() => onNavigate('home')} />
      {folders.length === 0 ? (
        <div className="card">No folders are on sale yet — the admin adds them in the dashboard.</div>
      ) : (
        folders.map((plan) => {
          const short = walletPkr < plan.pricePkr;
          const images = plan.imageUrl ? [plan.imageUrl, ...(plan.imageUrls ?? [])] : [];
          return (
            <GroupCard
              key={plan.id}
              tag="FOLDER"
              kicker="MEGA LINK"
              name={plan.name}
              meta={
                plan.unlocked
                  ? 'Unlocked — the folder link is yours permanently.'
                  : short
                    ? `One-time ${money(currency, plan.pricePkr)} — top up your wallet to buy it`
                    : `One-time ${money(currency, plan.pricePkr)}, paid from your wallet`
              }
              stats={folderSpec(plan)}
              cover={plan.imageUrl}
              onCoverClick={images.length ? () => setViewing({ title: plan.name, media: images }) : undefined}
              coverCount={images.length}
              pill={plan.unlocked ? { tone: 'ok', text: 'Unlocked' } : undefined}
              initials={plan.name.slice(0, 2).toUpperCase()}
              cta={
                plan.unlocked
                  ? { label: 'OPEN FOLDER', href: plan.link }
                  : {
                      label: `BUY · ${money(currency, plan.pricePkr)}`,
                      variant: short ? 'ghost' : undefined,
                      onClick: short ? () => onNavigate('wallet') : () => onBuy(plan),
                      disabled: busyPlanId === plan.id,
                    }
              }
              note={[plan.blurb, plan.description].filter(Boolean).join(' · ') || undefined}
            />
          );
        })
      )}

      <p className="hint">
        {!signedIn
          ? 'No account needed to pay — deposit with your WhatsApp number, then create the account and the folder is on it.'
          : 'Folders do not expire — your purchases stay in this tab for as long as your account exists.'}
      </p>

      {viewing && <Lightbox media={viewing.media} title={viewing.title} onClose={() => setViewing(null)} />}
    </div>
  );
};
