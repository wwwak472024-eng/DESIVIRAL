import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, X } from 'lucide-react';
import type { AccountState } from '../hooks/useAccount.ts';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  account: AccountState;
  mode?: 'login' | 'signup';
}

export const AuthModal: React.FC<AuthModalProps> = ({ open, onClose, account, mode = 'login' }) => {
  const [tab, setTab] = useState<'login' | 'signup'>(mode);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTab(mode);
      setDone(null);
    }
  }, [open, mode]);

  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const result =
      tab === 'login' ? await account.login(phone, password) : await account.signup(phone, password, displayName);
    if (!result.ok) {
      if (result.unclaimed) setTab('signup');
      return;
    }
    setDone(
      tab === 'login'
        ? 'Welcome back.'
        : result.walletPkr
          ? `Account ready — Rs ${result.walletPkr.toLocaleString()} you deposited is in your wallet.`
          : 'Account created.'
    );
    setTimeout(onClose, 450);
  };

  return (
    <div className="modal" onClick={onClose}>
      <div className="box" onClick={(e) => e.stopPropagation()}>
        <div className="row between" style={{ alignItems: 'flex-start' }}>
          <div>
            <h3 style={{ fontSize: 18 }}>{tab === 'login' ? 'Log in' : 'Create your account'}</h3>
            <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
              Use the same WhatsApp number you paid from — your deposit and days attach to it. Your clock starts only
              when you tap JOIN.
            </p>
          </div>
          <button type="button" className="iconbtn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="row" style={{ gap: 6, marginTop: 14 }}>
          {(['login', 'signup'] as const).map((key) => (
            <button
              key={key}
              type="button"
              className={`btn sm ${tab === key ? '' : 'ghost'}`}
              onClick={() => setTab(key)}
            >
              {key === 'login' ? 'Log in' : 'New account'}
            </button>
          ))}
        </div>

        <form onSubmit={submit}>
          <label className="f">WhatsApp number</label>
          <input
            required
            inputMode="tel"
            autoComplete="tel"
            placeholder="0345 1234567"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />

          {tab === 'signup' && (
            <>
              <label className="f">Name (optional)</label>
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="How the admin sees you"
              />
            </>
          )}

          <label className="f">Password</label>
          <div className="row" style={{ gap: 8 }}>
            <input
              required
              type={showPass ? 'text' : 'password'}
              autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
              minLength={6}
              placeholder="At least 6 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              className="iconbtn"
              style={{ flex: 'none' }}
              onClick={() => setShowPass((v) => !v)}
              aria-label={showPass ? 'Hide password' : 'Show password'}
            >
              {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>

          {account.error && <div className="alert bad" style={{ marginBottom: 0 }}>{account.error}</div>}
          {done && <div className="alert good" style={{ marginBottom: 0 }}>{done}</div>}

          <div style={{ marginTop: 16 }}>
            <button type="submit" className="btn" disabled={account.busy}>
              {account.busy ? 'Please wait…' : tab === 'login' ? 'Log in' : 'Create account'}
            </button>
          </div>

          <p className="hint" style={{ textAlign: 'center', marginTop: 12 }}>
            Forgot your password? Message the admin — they reset it in the dashboard.
          </p>
        </form>
      </div>
    </div>
  );
};
