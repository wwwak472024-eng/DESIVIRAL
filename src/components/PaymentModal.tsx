import React, { useState } from 'react';
import { Check, Copy, Upload, X, ShieldCheck } from 'lucide-react';
import type { MemberSnapshot, PublicPremiumGroup } from '../types.ts';

interface PaymentModalProps {
  open: boolean;
  onClose: () => void;
  premiumGroup: PublicPremiumGroup;
  onSuccess: (token: string, membership: MemberSnapshot) => void;
}

export const PaymentModal: React.FC<PaymentModalProps> = ({
  open,
  onClose,
  premiumGroup,
  onSuccess,
}) => {
  const [customerName, setCustomerName] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [recoveryPin, setRecoveryPin] = useState('');
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [showRecoveryFields, setShowRecoveryFields] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleCopyNumber = async () => {
    try {
      await navigator.clipboard.writeText(premiumGroup.easypaisaNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;
    setFile(selected);
    const url = URL.createObjectURL(selected);
    setPreviewUrl(url);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError('Please upload your Easypaisa payment screenshot.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append('customerName', customerName.trim());
      formData.append('whatsappNumber', whatsappNumber.trim());
      if (recoveryPin.trim()) formData.append('recoveryPin', recoveryPin.trim());
      if (recoveryEmail.trim()) formData.append('recoveryEmail', recoveryEmail.trim());
      formData.append('screenshot', file);

      const res = await fetch('/api/payments', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not submit payment.');
      }

      onSuccess(data.token as string, data.membership as MemberSnapshot);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-modal-title"
    >
      <div className="relative max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-white/10 bg-[#14161A] p-5 sm:p-6 shadow-2xl">
        {/* Mobile grab handle */}
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-zinc-700 sm:hidden" />

        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="payment-modal-title" className="font-display text-xl font-bold text-white">
              Unlock {premiumGroup.name}
            </h2>
            <p className="mt-1 text-sm text-zinc-400">
              Rs. {premiumGroup.pricePkr.toLocaleString()} · {premiumGroup.durationDays} active days via Easypaisa
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment modal"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/10 text-zinc-400 hover:bg-white/5 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Easypaisa Transfer Instructions */}
        <div className="mt-5 rounded-xl border border-lime-400/25 bg-[#0F120D] p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-lime-400">Step 1 · Send Rs. {premiumGroup.pricePkr.toLocaleString()} via Easypaisa</p>
              <p className="mt-1 text-sm font-semibold text-white">{premiumGroup.easypaisaName}</p>
              <p className="mt-0.5 font-mono text-base font-bold tracking-wide text-lime-300 tabular-nums">
                {premiumGroup.easypaisaNumber}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyNumber()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-lime-400/15 px-3.5 py-2 text-xs font-semibold text-lime-300 hover:bg-lime-400/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          <div>
            <label htmlFor="customer-name" className="block text-xs font-medium text-zinc-300">
              Your Full Name
            </label>
            <input
              id="customer-name"
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="e.g. Bilal Ahmed"
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-lime-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="whatsapp-number" className="block text-xs font-medium text-zinc-300">
              Your WhatsApp Number
            </label>
            <input
              id="whatsapp-number"
              type="tel"
              required
              value={whatsappNumber}
              onChange={(e) => setWhatsappNumber(e.target.value)}
              placeholder="e.g. 0300-1234567"
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3.5 py-2.5 font-mono text-sm text-white placeholder:text-zinc-500 focus:border-lime-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-300">
              Step 2 · Upload Easypaisa Screenshot
            </label>
            <label className="mt-1.5 flex min-h-[104px] cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-white/20 bg-[#0B0C0E] p-4 text-center transition-colors hover:border-lime-400/60">
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={handleFileChange}
                className="sr-only"
              />
              {previewUrl ? (
                <div className="flex items-center gap-3">
                  <img
                    src={previewUrl}
                    alt="Payment screenshot preview"
                    className="h-16 w-16 rounded-lg object-cover border border-white/10"
                  />
                  <div className="text-left">
                    <p className="text-xs font-semibold text-lime-300">Screenshot attached</p>
                    <p className="text-xs text-zinc-400 truncate max-w-[200px]">{file?.name}</p>
                    <p className="text-[11px] text-zinc-500 mt-0.5">Tap to replace</p>
                  </div>
                </div>
              ) : (
                <>
                  <Upload className="h-5 w-5 text-lime-400" />
                  <p className="mt-2 text-xs font-medium text-zinc-200">Tap to choose payment screenshot</p>
                  <p className="mt-0.5 text-[11px] text-zinc-500">JPG, PNG or WEBP · up to 8 MB</p>
                </>
              )}
            </label>
          </div>

          {/* Optional multi-device recovery */}
          <div>
            <button
              type="button"
              onClick={() => setShowRecoveryFields((v) => !v)}
              className="text-xs font-medium text-zinc-400 hover:text-lime-300 transition-colors cursor-pointer"
            >
              {showRecoveryFields ? '− Hide multi-device recovery' : '+ Optional: Add PIN or email for another phone'}
            </button>

            {showRecoveryFields && (
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="recovery-pin" className="block text-xs text-zinc-400">
                    4-Digit Recovery PIN
                  </label>
                  <input
                    id="recovery-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={recoveryPin}
                    onChange={(e) => setRecoveryPin(e.target.value)}
                    placeholder="e.g. 4829"
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-lime-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="recovery-email" className="block text-xs text-zinc-400">
                    Recovery Email
                  </label>
                  <input
                    id="recovery-email"
                    type="email"
                    value={recoveryEmail}
                    onChange={(e) => setRecoveryEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0B0C0E] px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-lime-400 focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          {error && (
            <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="min-h-[48px] w-full rounded-xl bg-lime-400 px-5 py-3 text-sm font-bold text-zinc-950 transition-colors hover:bg-lime-300 disabled:opacity-50 cursor-pointer"
          >
            {submitting ? 'Submitting Payment...' : 'Submit Payment for Approval'}
          </button>

          <p className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
            <ShieldCheck className="h-3.5 w-3.5 text-lime-400" />
            No account needed. You&apos;ll receive a private access pass link immediately.
          </p>
        </form>
      </div>
    </div>
  );
};
