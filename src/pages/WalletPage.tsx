import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, Clock, Copy, X } from 'lucide-react';
import { EmptyState, Pill, SectionHead, money, signedMoney } from '../components/ui.tsx';
import { formatDateTime, type Route } from '../lib/state.ts';
import type { DepositChannelView, DepositSubmission, WalletSnapshot } from '../types.ts';

interface Props {
  currency: string;
  channels: DepositChannelView[];
  wallet: WalletSnapshot | null;
  signedIn: boolean;
  phone: string | null;
  /** Amount carried over when the customer picked a plan length first. */
  initialAmount: number | null;
  onDeposit: (sub: DepositSubmission) => Promise<{ ok: boolean; id: number | null }>;
  onNavigate: (route: Route) => void;
  onSignIn: (mode: 'login' | 'signup') => void;
}

const BUB_COLORS = ['#0FA63C', '#C2382F', '#1D4ED8', '#7C3AED', '#0EA5A5'];

export const WalletPage: React.FC<Props> = ({
  currency,
  channels,
  wallet,
  signedIn,
  phone,
  initialAmount,
  onDeposit,
  onNavigate,
  onSignIn,
}) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [channelId, setChannelId] = useState<string>(channels[0]?.id ?? '');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'tid' | 'shot'>('tid');
  const [tid, setTid] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [groupPhone, setGroupPhone] = useState(phone ?? '');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [reference, setReference] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const active = useMemo(() => channels.find((c) => c.id === channelId) ?? channels[0], [channels, channelId]);
  const txns = wallet?.txns ?? [];
  const deposits = wallet?.deposits ?? [];
  const amountNum = Math.round(Number(amount) || 0);
  const proofReady = method === 'tid' ? tid.trim().length >= 4 : Boolean(file);
  const phoneReady = signedIn || groupPhone.trim().replace(/\D/g, '').length >= 10;
  const canSend = Boolean(active) && amountNum > 0 && proofReady && phoneReady;

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(id);
  }, [copied]);

  useEffect(() => {
    if (initialAmount && initialAmount > 0) {
      setAmount(String(initialAmount));
      setStep(1);
    }
  }, [initialAmount]);

  const submit = async () => {
    if (!active) return;
    setBusy(true);
    const result = await onDeposit({
      channelId: active.id,
      amountPkr: amountNum,
      tid: tid.trim() || undefined,
      groupPhone: groupPhone.trim() || undefined,
      file,
      phone: signedIn ? null : groupPhone.trim() || null,
    });
    setBusy(false);
    if (result.ok) {
      setStep(1);
      setAmount('');
      setTid('');
      setFile(null);
      setMethod('tid');
      setReference(result.id);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const copyNumber = async () => {
    if (!active) return;
    try {
      await navigator.clipboard.writeText(active.number);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <>
      <div className="pagebody" style={{ padding: '16px 16px 8px' }}>
        <div className="hero">
          <div className="lbl">{signedIn ? 'Wallet balance' : 'Deposit without an account'}</div>
          <div className="big">{signedIn ? money(currency, wallet?.walletPkr ?? 0) : 'Pay first, sign up after'}</div>
          <p style={{ fontSize: 12, opacity: 0.92, marginTop: 8 }}>
            {signedIn
              ? 'Add money once, then spend it on the paid group for a day, a week or a month — or unlock a video folder.'
              : 'Send the money now. Once the admin confirms it, create an account with the same WhatsApp number and the balance is waiting there.'}
          </p>
        </div>

        {!signedIn && reference !== null && (
          <div className="alert good">
            <b>Deposit #{reference} received.</b>
            <div style={{ marginTop: 4 }}>
              Keep this number. After the admin credits it, sign up with your WhatsApp number to get the wallet.
            </div>
            <button
              type="button"
              className="btn sm"
              style={{ marginTop: 10, width: 'auto' }}
              onClick={() => onSignIn('signup')}
            >
              Create my account
            </button>
          </div>
        )}

        {step === 1 ? (
          <>
            <SectionHead title="Step 1 · How much are you sending?" />
            <div className="card">
              <label className="f">Amount ({currency})</label>
              <input
                type="number"
                min={1}
                inputMode="numeric"
                autoComplete="off"
                placeholder="1500"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <p className="hint" style={{ marginTop: 8 }}>
                Send this amount to any channel below, then show us the proof. The bonus is added when the admin confirms.
              </p>
            </div>

            <SectionHead title="Choose a channel" />
            <div className="card" style={{ paddingBottom: 8 }}>
              <div className="scrollx" style={{ rowGap: 14 }}>
                {channels.map((c, i) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`chan${c.id === (active?.id ?? channelId) ? ' on' : ''}`}
                    onClick={() => setChannelId(c.id)}
                  >
                    <span className={`pct${c.bonusPct >= 0 ? ' plus' : ''}`}>
                      {c.bonusPct > 0 ? `+${c.bonusPct}%` : c.bonusPct < 0 ? `${c.bonusPct}%` : '0%'}
                    </span>
                    <span className="bub" style={{ background: BUB_COLORS[i % BUB_COLORS.length] }}>
                      {c.name.slice(0, 2).toUpperCase()}
                    </span>
                    <span className="nm">{c.name}</span>
                    {c.id === (active?.id ?? channelId) && (
                      <span style={{ fontSize: 10, fontWeight: 800, color: 'var(--brand)' }}>✓ Selected</span>
                    )}
                  </button>
                ))}
              </div>
              <p className="hint" style={{ marginTop: 10 }}>
                {active ? `${active.name} · bonus ${active.bonusPct >= 0 ? '+' : ''}${active.bonusPct}%` : 'No channels configured yet.'}
              </p>
            </div>

            {signedIn ? (
              <>
                <SectionHead title="Wallet history" action="Folders" onAction={() => onNavigate('folders')} />
                {txns.length === 0 ? (
                  <EmptyState title="No wallet activity" body="Your deposits and purchases will appear here." />
                ) : (
                  <div className="card" style={{ padding: '4px 16px' }}>
                    {txns.map((t) => (
                      <div className="list-item" key={t.id}>
                        <span className={`thumb${t.kind === 'out' ? ' dark' : ''}`}>{t.kind === 'in' ? '+' : '−'}</span>
                        <div>
                          <div className="t">{t.label}</div>
                          <div className="s">{formatDateTime(t.createdAt)}</div>
                        </div>
                        <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
                          <div
                            className="tabular"
                            style={{ fontWeight: 900, color: t.kind === 'in' ? 'var(--brand)' : 'var(--ink)' }}
                          >
                            {signedMoney(currency, t.amountPkr)}
                          </div>
                          <div className="s" style={{ fontSize: 11, color: 'var(--faint)' }}>
                            bal {money(currency, t.balanceAfter)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <SectionHead title="My deposit requests" />
                {deposits.length === 0 ? (
                  <EmptyState title="Nothing sent yet" body="Enter an amount, tap Continue and follow the two steps." />
                ) : (
                  <div className="card" style={{ padding: '4px 16px' }}>
                    {deposits.map((d) => (
                      <div className="list-item" key={d.id}>
                        <span className="thumb">
                          <Clock size={17} />
                        </span>
                        <div>
                          <div className="t">
                            {d.channelName} · {d.amountPkr ? money(currency, d.amountPkr) : 'amount pending'}
                          </div>
                          <div className="s">
                            {formatDateTime(d.createdAt)}
                            {d.tid ? ` · TID ${d.tid.slice(0, 12)}` : ''}
                          </div>
                        </div>
                        <span style={{ marginLeft: 'auto' }}>
                          <Pill tone={d.state === 'credited' ? 'ok' : d.state === 'pending' ? 'wait' : 'bad'}>
                            {d.state === 'credited' ? 'Credited' : d.state === 'pending' ? 'Under review' : 'Rejected'}
                          </Pill>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <EmptyState
                title="Your history shows up after signup"
                body="Deposit now, then create an account with the same WhatsApp number — the wallet, the receipts and your days all attach to it."
                action={
                  <button type="button" className="btn sm ghost" onClick={() => onSignIn('signup')}>
                    Create account
                  </button>
                }
              />
            )}
          </>
        ) : (
          <>
            <button type="button" className="backlink" onClick={() => setStep(1)}>
              <ArrowLeft size={14} /> Change amount
            </button>

            <SectionHead title="Step 2 · Send it to this account" />
            {active && (
              <div className="card">
                <div className="row between">
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--faint)' }}>
                      {active.name} · {active.holder}
                    </div>
                    <div className="mono" style={{ fontSize: 18, marginTop: 4, fontWeight: 800 }}>
                      {active.number}
                    </div>
                  </div>
                  <button type="button" className="btn sm ghost" onClick={() => void copyNumber()}>
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <div className="row between" style={{ marginTop: 12 }}>
                  <div style={{ fontSize: 13 }}>
                    Amount to send: <b className="tabular">{money(currency, amountNum)}</b>
                  </div>
                  <Pill tone={active.bonusPct >= 0 ? 'ok' : 'wait'}>
                    {active.bonusPct >= 0 ? `+${active.bonusPct}% bonus` : `${active.bonusPct}%`}
                  </Pill>
                </div>
                <ul className="bullets" style={{ marginTop: 12 }}>
                  {(active.instructions.length ? active.instructions : ['Send the amount from your banking app.']).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            )}

            <SectionHead title="Proof of payment" />
            <div className="card">
              <div className="segmented">
                <button type="button" className={method === 'tid' ? 'on' : ''} onClick={() => setMethod('tid')}>
                  Enter TID
                </button>
                <button type="button" className={method === 'shot' ? 'on' : ''} onClick={() => setMethod('shot')}>
                  Screenshot
                </button>
              </div>

              {method === 'tid' ? (
                <>
                  <label className="f" style={{ marginTop: 14 }}>
                    Transaction ID / UTR
                  </label>
                  <input
                    type="text"
                    autoComplete="off"
                    placeholder="e.g. 4382716394"
                    value={tid}
                    onChange={(e) => setTid(e.target.value)}
                  />
                  <p className="hint" style={{ marginTop: 8 }}>
                    It is the reference number your banking app shows after the transfer.
                  </p>
                </>
              ) : (
                <>
                  <input
                    ref={inputRef}
                    type="file"
                    accept="image/*"
                    className={`drop fileref${file ? ' on' : ''}`}
                    aria-label="Payment screenshot"
                    onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  />
                  <div className="row between" style={{ marginTop: 8 }}>
                    <p className="hint">
                      {file
                        ? `${file.name.slice(0, 28)} · ${Math.round(file.size / 1024)} KB ready to send.`
                        : 'PNG or JPG of the receipt, straight from your banking app.'}
                    </p>
                    {file && (
                      <button
                        type="button"
                        className="btn sm ghost"
                        onClick={() => {
                          setFile(null);
                          if (inputRef.current) inputRef.current.value = '';
                        }}
                      >
                        <X size={14} /> Clear
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>

            <SectionHead title={signedIn ? 'Number to add to the group' : 'Your WhatsApp number'} />
            <div className="card">
              <label className="f">{signedIn ? 'Number for the group invite' : 'Number we will hold your deposit against'}</label>
              <input
                type="tel"
                inputMode="tel"
                placeholder="0345 1234567"
                value={groupPhone}
                onChange={(e) => setGroupPhone(e.target.value)}
              />
              <p className="hint" style={{ marginTop: 8 }}>
                {signedIn
                  ? 'The admin adds this number when your payment is confirmed.'
                  : 'No account needed to pay. When the admin confirms it, create an account with this exact number and the money is already in your wallet.'}
              </p>
              {!phoneReady && <div className="alert bad" style={{ margin: '10px 0 0' }}>Enter the full number, e.g. 0345 1234567.</div>}
            </div>

            <div className="card" style={{ marginTop: 14 }}>
              <div className="row between">
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--faint)' }}>YOU ARE SENDING</div>
                  <div style={{ fontSize: 17, fontWeight: 900 }} className="tabular">
                    {money(currency, amountNum)}
                  </div>
                  <div className="s" style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>
                    {active?.name} · {active?.holder}
                  </div>
                </div>
                <button type="button" className="btn sm ghost" onClick={() => setStep(1)}>
                  Edit <ChevronRight size={14} />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      <div className="cta">
        <div className="mini">
          <span>
            {step === 1
              ? amountNum > 0
                ? `${money(currency, amountNum)} · ${active?.name ?? '—'}`
                : 'Enter the amount you sent'
              : `${money(currency, amountNum)} · ${active?.name ?? '—'} · ${method === 'tid' ? 'TID' : 'Screenshot'}`}
          </span>
          <span>
            {signedIn
              ? `${wallet?.deposits.filter((d) => d.state === 'pending').length ?? 0} pending`
              : step === 1
                ? 'No account needed'
                : phoneReady
                  ? 'Guest deposit'
                  : 'Add your number'}
          </span>
        </div>
        {step === 1 ? (
          <button
            type="button"
            className="btn"
            disabled={!active || amountNum <= 0}
            onClick={() => setStep(2)}
          >
            Deposit {amountNum > 0 ? money(currency, amountNum) : ''}
          </button>
        ) : (
          <button type="button" className="btn" disabled={!canSend || busy} onClick={() => void submit()}>
            {busy ? 'Sending…' : canSend ? 'Send to admin' : !phoneReady ? 'Add your number' : 'Add TID or screenshot'}
          </button>
        )}
      </div>
    </>
  );
};
