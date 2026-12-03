import React from 'react';
import { ArrowUpRight, Check } from 'lucide-react';
import type { PlanView } from '../types.ts';

export function money(currency: string, amount: number): string {
  const abs = Math.abs(Math.round(amount));
  return `${currency} ${abs.toLocaleString()}`;
}

export function signedMoney(currency: string, amount: number): string {
  if (!amount) return '—';
  return `${amount > 0 ? '+' : '−'}${money(currency, Math.abs(amount))}`;
}

export function Pill({ tone, children }: { tone: 'ok' | 'wait' | 'bad' | 'flat'; children: React.ReactNode }) {
  return <span className={`pill ${tone}`}>{children}</span>;
}

export function SectionHead({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <div className="sec-h">
      <h2>{title}</h2>
      {action && (
        <button type="button" onClick={onAction}>
          {action}
        </button>
      )}
    </div>
  );
}

export function KV({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="kv">
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}

interface CardCta {
  label: string;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  variant?: 'grad' | 'dark' | 'ghost' | 'soft';
  external?: boolean;
}

export function GroupCard({
  tag,
  kicker,
  name,
  meta,
  stats,
  imageUrl,
  cover,
  free,
  initials,
  cta,
  note,
  pill,
  onCoverClick,
  coverCount,
}: {
  tag: string;
  kicker?: string;
  name: string;
  meta: string;
  stats?: string[];
  imageUrl?: string | null;
  /** Full-bleed artwork for the card header, used instead of the small logo badge. */
  cover?: string | null;
  free?: boolean;
  initials?: string;
  cta: CardCta;
  note?: string;
  pill?: { tone: 'ok' | 'wait' | 'bad' | 'flat'; text: string };
  /** Makes the cover open a larger viewer; the count badge shows how many shots are inside. */
  onCoverClick?: () => void;
  coverCount?: number;
}) {
  const style = imageUrl ? { backgroundImage: `url(${imageUrl})` } : undefined;
  return (
    <article className="gcard">
      <div className={`art${free ? ' free' : ''}${cover ? ' hascover' : ''}`} style={style}>
        <span className="tag">{tag}</span>
        {cover ? (
          <img className="coverimg" src={cover} alt="" loading="lazy" />
        ) : (
          <span className="logo">
            {imageUrl ? <img src={imageUrl} alt="" loading="lazy" /> : (initials ?? name.slice(0, 2).toUpperCase())}
          </span>
        )}
        {onCoverClick && (
          <>
            <button
              type="button"
              className="coveropen"
              onClick={onCoverClick}
              aria-label={`View ${name} photos`}
            />
            {coverCount !== undefined && coverCount > 1 && <span className="phcount">{coverCount}</span>}
          </>
        )}
      </div>
      <div className="body">
        {kicker && <div className="kick">{kicker}</div>}
        <div className="row between" style={{ alignItems: 'flex-start' }}>
          <h3>{name}</h3>
          {pill && <Pill tone={pill.tone}>{pill.text}</Pill>}
        </div>
        <p className="m">{meta}</p>
        {stats && stats.length > 0 && (
          <div className="chips">
            {stats.map((line) => (
              <span key={line} className="chip">
                {line}
              </span>
            ))}
          </div>
        )}
        <div style={{ marginTop: 12 }}>
          {cta.href ? (
            <a
              className={`btn${cta.variant && cta.variant !== 'grad' ? ` ${cta.variant}` : ''}`}
              href={cta.href}
              target={cta.external === false ? undefined : '_blank'}
              rel="noopener noreferrer"
              onClick={cta.onClick}
            >
              {cta.label}
              <ArrowUpRight size={16} />
            </a>
          ) : (
            <button
              type="button"
              className={`btn${cta.variant && cta.variant !== 'grad' ? ` ${cta.variant}` : ''}`}
              disabled={cta.disabled}
              onClick={cta.onClick}
            >
              {cta.label}
            </button>
          )}
        </div>
        {note && <p className="note">{note}</p>}
      </div>
    </article>
  );
}

export function PlanCard({
  plan,
  currency,
  walletPkr,
  owned,
  onBuy,
  busy,
}: {
  plan: PlanView;
  currency: string;
  walletPkr: number;
  owned: boolean;
  onBuy: (plan: PlanView) => void;
  busy?: boolean;
}) {
  const short = walletPkr < plan.pricePkr;
  const label = owned
    ? plan.link
      ? 'OPEN MEGA LINK'
      : 'UNLOCKED'
    : short
      ? `DEPOSIT ${money(currency, plan.pricePkr - walletPkr)} MORE`
      : `BUY WITH WALLET · ${money(currency, plan.pricePkr)}`;

  return (
    <div className="plan">
      {plan.tag && <span className="tag">{plan.tag.toUpperCase()}</span>}
      <div className="nm">{plan.name}</div>
      {plan.kind === 'access' ? (
        <div className="days">
          {plan.valueDays} <small>day{plan.valueDays === 1 ? '' : 's'}</small>
        </div>
      ) : (
        <div className="days">
          1 <small>mega link · yours forever</small>
        </div>
      )}
      <div className="price">{money(currency, plan.pricePkr)}</div>
      <div className="per">{plan.kind === 'access' ? 'paid from your wallet' : 'one-time, paid from your wallet'}</div>
      <div style={{ marginTop: 12 }}>
        {owned && plan.link ? (
          <a className="btn soft" href={plan.link} target="_blank" rel="noopener noreferrer">
            <Check size={16} /> {label}
          </a>
        ) : (
          <button
            type="button"
            className={`btn${!owned && short ? ' ghost' : ''}`}
            disabled={busy || owned}
            onClick={() => onBuy(plan)}
          >
            {owned ? <Check size={16} /> : null}
            {label}
          </button>
        )}
      </div>
      {plan.blurb && <p className="hint">{plan.blurb}</p>}
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="card" style={{ textAlign: 'center', padding: '22px 16px' }}>
      <div className="t" style={{ fontSize: 14, fontWeight: 800 }}>
        {title}
      </div>
      <p className="hint" style={{ marginTop: 6 }}>
        {body}
      </p>
      {action && <div style={{ display: 'flex', justifyContent: 'center', marginTop: 12 }}>{action}</div>}
    </div>
  );
}
