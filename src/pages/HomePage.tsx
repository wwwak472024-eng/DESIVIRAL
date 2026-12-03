import React, { useRef, useState } from 'react';
import { ArrowRight, Check, MessageCircle } from 'lucide-react';
import { Pill, SectionHead, money } from '../components/ui.tsx';
import { folderSpec } from './FoldersPage.tsx';
import { describePass, formatDate, type Route } from '../lib/state.ts';
import type { MemberSnapshot, PlanView, PublicConfigResponse, WalletSnapshot } from '../types.ts';

interface Props {
  config: PublicConfigResponse | null;
  membership: MemberSnapshot | null;
  wallet: WalletSnapshot | null;
  signedIn: boolean;
  now: number;
  onNavigate: (route: Route) => void;
  onJoin: () => void;
  onContinue: (plan: PlanView) => void;
  busyPlanId?: number | null;
}

export const HomePage: React.FC<Props> = ({
  config,
  membership,
  wallet,
  signedIn,
  now,
  onNavigate,
  onJoin,
  onContinue,
  busyPlanId,
}) => {
  const currency = config?.currency ?? 'Rs';
  const premium = config?.premiumGroup;
  const demo = config?.demoGroup;
  const pass = describePass(membership, config, signedIn, now);
  const plans = wallet?.plans?.length ? wallet.plans : (config?.plans ?? []);
  const packs = plans.filter((p) => p.kind === 'pack');
  const accessPlans = plans.filter((p) => p.kind === 'access' && p.active !== false);
  const walletPkr = wallet?.walletPkr ?? 0;
  const [selectedId, setSelectedId] = useState<number | null>(accessPlans[0]?.id ?? null);
  const plansRef = useRef<HTMLDivElement>(null);

  const selected = accessPlans.find((p) => p.id === selectedId) ?? null;
  const statusPill = premium?.isDown
    ? { tone: 'bad' as const, text: 'DOWN' }
    : membership?.membershipStatus === 'active'
      ? { tone: 'ok' as const, text: `ACTIVE · ${membership.remainingDaysDisplay}D` }
      : membership?.membershipStatus === 'awaiting'
        ? { tone: 'wait' as const, text: 'BANKED' }
        : { tone: 'ok' as const, text: 'ONLINE' };

  const focusPlans = () => {
    plansRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <div className="pageflush">
      {/* padding-bottom stays in CSS so the fixed .cta overlay can't cover the last card */}
      <div className="pagebody" style={{ paddingTop: 16, paddingLeft: 16, paddingRight: 16 }}>
        {premium?.isDown && (
          <div className="alert">
            <b>{premium.name} is temporarily down</b>
            <div style={{ marginTop: 4 }}>
              Everyone&apos;s countdown is frozen — no days are being lost. A new link will be published here.
            </div>
          </div>
        )}

        <div className="homehead">
          <div className="row between">
            <span className="kicker">Your membership</span>
            <Pill tone={statusPill.tone}>{statusPill.text}</Pill>
          </div>
          <h2>Choose Your Access</h2>
          <p>{premium?.isDown ? 'Pick a length below — your days start when the group is back.' : 'Select a plan to unlock the premium group.'}</p>
        </div>

        <div className="tiles">
          {premium && (
            <article className="tile">
              <div className="art">
                {premium.imageUrl ? (
                  <img src={premium.imageUrl} alt="" />
                ) : (
                  <span className="ph">PG</span>
                )}
              </div>
              <div className="nm">{premium.name}</div>
              {pass.href ? (
                <a
                  className="go"
                  href={pass.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => void onJoin()}
                >
                  OPEN GROUP
                  <ArrowRight size={14} />
                </a>
              ) : (
                <button type="button" className="go" onClick={focusPlans}>
                  UNLOCK NOW
                  <ArrowRight size={14} />
                </button>
              )}
            </article>
          )}

          {demo && (
            <article className="tile">
              <div className="art free">
                {demo.imageUrl ? <img src={demo.imageUrl} alt="" /> : <MessageCircle size={44} />}
              </div>
              <div className="nm">{demo.name}</div>
              <a className="go" href={demo.inviteLink} target="_blank" rel="noopener noreferrer">
                JOIN NOW
                <ArrowRight size={14} />
              </a>
            </article>
          )}
        </div>

        {pass.href && (
          <p className="hint" style={{ marginTop: 0 }}>
            {pass.note}
          </p>
        )}

        <div className="rule" />

        <div ref={plansRef}>
          <h3 className="seclbl">Choose Your Plan</h3>
          {accessPlans.length === 0 ? (
            <p className="hint">No lengths published yet — the admin adds them in the dashboard.</p>
          ) : (
            accessPlans.map((plan) => (
              <button
                key={plan.id}
                type="button"
                className={`prow${plan.id === selectedId ? ' on' : ''}`}
                onClick={() => setSelectedId(plan.id)}
              >
                <span className="tick">{plan.id === selectedId && <Check size={13} />}</span>
                <span className="txt">
                  <span className="nm">{plan.name}</span>
                  <span className="sub">{plan.blurb ?? `${plan.valueDays} day access`}</span>
                </span>
                <span className="price">{money(currency, plan.pricePkr)}</span>
              </button>
            ))
          )}
          <p className="hint">
            {premium?.durationDays ?? 30} days is your own time — it starts the moment you tap JOIN, not when you pay.
          </p>
        </div>

        {packs.length > 0 && (
          <>
            <SectionHead title="Mega link folders" action="All folders" onAction={() => onNavigate('folders')} />
            {packs.slice(0, 2).map((plan) => (
              <button key={plan.id} type="button" className="list-item folderpeek" onClick={() => onNavigate('folders')}>
                <span className="thumb dark">
                  <Check size={17} />
                </span>
                <div>
                  <div className="t">{plan.name}</div>
                  <div className="s">{[...folderSpec(plan), money(currency, plan.pricePkr)].join(' · ')}</div>
                </div>
                <ArrowRight className="chev" size={18} />
              </button>
            ))}
          </>
        )}

        {(config?.posts ?? []).length > 0 && (
          <>
            <SectionHead title="Latest updates" />
            {(config?.posts ?? []).slice(0, 2).map((post) => (
              <article key={post.id} className="card" style={{ padding: 14 }}>
                <div className="row between" style={{ alignItems: 'flex-start' }}>
                  <h3 style={{ fontSize: 14.5, fontWeight: 800 }}>{post.title}</h3>
                  <Pill tone={post.status === 'published' ? 'ok' : 'wait'}>
                    {post.status === 'published' ? 'Live' : `Soon · ${formatDate(post.scheduledAt)}`}
                  </Pill>
                </div>
                <p style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 6 }}>{post.body}</p>
              </article>
            ))}
          </>
        )}
      </div>

      <div className="cta">
        <div className="mini">
          <span>{selected ? `${selected.name} · ${money(currency, selected.pricePkr)}` : 'Pick a plan length'}</span>
          <span>{signedIn ? `Wallet ${money(currency, walletPkr)}` : 'No account needed'}</span>
        </div>
        <button
          type="button"
          className="btn"
          disabled={!selected || busyPlanId === selected.id}
          onClick={() => selected && onContinue(selected)}
        >
          {busyPlanId === selected?.id ? 'Please wait…' : 'Continue to payment'}
          <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );
};
