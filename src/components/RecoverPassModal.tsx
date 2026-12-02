import React, { useState } from 'react';
import { KeyRound, X } from 'lucide-react';
import type { MemberSnapshot } from '../types.ts';

interface RecoverPassModalProps {
  open: boolean;
  onClose: () => void;
  onRecovered: (token: string, membership?: MemberSnapshot) => void;
}

export const RecoverPassModal: React.FC<RecoverPassModalProps> = ({
  open,
  onClose,
  onRecovered,
}) => {
  const [mode, setMode] = useState<'token' | 'details'>('token');
  const [tokenInput, setTokenInput] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [recoveryPin, setRecoveryPin] = useState('');
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const extractToken = (raw: string): string => {
    const trimmed = raw.trim();
    try {
      if (trimmed.includes('token=')) {
        const u = new URL(trimmed);
        return u.searchParams.get('token') || trimmed;
      }
    } catch {
      // fall through
    }
    return trimmed;
  };

  const handleTokenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = extractToken(tokenInput);
    if (!token) return;

    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/membership?token=${encodeURIComponent(token)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Pass not found.');
      onRecovered(token, data.membership as MemberSnapshot);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Invalid access token.');
    } finally {
      setLoading(false);
    }
  };

  const handleDetailsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/membership/recover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          whatsappNumber,
          recoveryPin: recoveryPin || undefined,
          recoveryEmail: recoveryEmail || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not locate pass.');
      onRecovered(data.token as string, data.membership as MemberSnapshot);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Recovery failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-white/10 bg-[#14161A] p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-5 w-5 text-lime-400" />
            <h2 className="font-display text-lg font-bold text-white">Restore Your Pass</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/10 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl bg-[#0B0C0E] p-1 border border-white/[0.06]">
          <button
            type="button"
            onClick={() => {
              setMode('token');
              setError(null);
            }}
            className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              mode === 'token' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Access Link / Token
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('details');
              setError(null);
            }}
            className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              mode === 'details' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            WhatsApp + PIN
          </button>
        </div>

        {mode === 'token' ? (
          <form onSubmit={(e) => void handleTokenSubmit(e)} className="mt-4 space-y-4">
            <div>
              <label htmlFor="pass-token-input" className="block text-xs text-zinc-300">
                Paste your Access Token or Personal Pass Link
              </label>
              <input
                id="pass-token-input"
                type="text"
                required
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Paste token or https://.../?token=..."
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 font-mono text-xs text-white placeholder:text-zinc-500 focus:border-lime-400 focus:outline-none"
              />
            </div>

            {error && (
              <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="min-h-[48px] w-full rounded-xl bg-lime-400 px-4 py-2.5 text-sm font-bold text-zinc-950 hover:bg-lime-300 disabled:opacity-50 cursor-pointer"
            >
              {loading ? 'Checking Pass...' : 'Load Membership Pass'}
            </button>
          </form>
        ) : (
          <form onSubmit={(e) => void handleDetailsSubmit(e)} className="mt-4 space-y-3.5">
            <div>
              <label className="block text-xs text-zinc-300">WhatsApp Number</label>
              <input
                type="tel"
                required
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                placeholder="0300-1234567"
                className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 font-mono text-sm text-white focus:border-lime-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-300">Recovery PIN (or enter Email below)</label>
              <input
                type="password"
                value={recoveryPin}
                onChange={(e) => setRecoveryPin(e.target.value)}
                placeholder="4-digit PIN"
                className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 text-sm text-white focus:border-lime-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-300">Recovery Email (optional)</label>
              <input
                type="email"
                value={recoveryEmail}
                onChange={(e) => setRecoveryEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2 text-sm text-white focus:border-lime-400 focus:outline-none"
              />
            </div>

            {error && (
              <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="min-h-[48px] w-full rounded-xl bg-lime-400 px-4 py-2.5 text-sm font-bold text-zinc-950 hover:bg-lime-300 disabled:opacity-50 cursor-pointer"
            >
              {loading ? 'Recovering...' : 'Find My Pass'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
