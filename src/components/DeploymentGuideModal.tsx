import React from 'react';
import { Server, X } from 'lucide-react';

interface DeploymentGuideModalProps {
  open: boolean;
  onClose: () => void;
}

export const DeploymentGuideModal: React.FC<DeploymentGuideModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/10 bg-[#14161A] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-4">
          <div className="flex items-center gap-2.5">
            <Server className="h-5 w-5 text-lime-400" />
            <h2 className="font-display text-lg font-bold text-white">Production Deployment Guide</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close deployment guide"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-white/10 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-5 text-sm text-zinc-300 leading-relaxed">
          <div>
            <h3 className="font-display font-semibold text-white">1. Environment Variables</h3>
            <p className="mt-1 text-xs text-zinc-400">
              Set these in your hosting environment (Cloud Run, Railway, Render, or Ubuntu VPS):
            </p>
            <pre className="mt-2 overflow-x-auto rounded-xl border border-white/10 bg-[#0B0C0E] p-3 font-mono text-xs text-lime-300">
{`NODE_ENV=production
PORT=3000
ADMIN_PASSWORD=<your-strong-admin-password>
SESSION_SECRET=<32-byte-random-hex>
DATA_DIR=/var/data/limecircle
VAPID_SUBJECT=mailto:admin@yourdomain.com`}
            </pre>
          </div>

          <div>
            <h3 className="font-display font-semibold text-white">2. Build & Start Commands</h3>
            <pre className="mt-2 overflow-x-auto rounded-xl border border-white/10 bg-[#0B0C0E] p-3 font-mono text-xs text-zinc-200">
{`npm install
npm run build
npm run start`}
            </pre>
          </div>

          <div>
            <h3 className="font-display font-semibold text-white">3. Persistent Storage & HTTPS (Required for Push)</h3>
            <ul className="mt-1.5 list-disc pl-5 space-y-1 text-xs text-zinc-400">
              <li>Mount a persistent volume to <code className="text-zinc-200">DATA_DIR</code> so SQLite (<code className="text-zinc-200">limecircle.db</code>), VAPID keys, and uploaded screenshots/videos survive container restarts.</li>
              <li>Serve over HTTPS so Android Chrome & iOS Safari PWA installation and Web Push notifications work reliably.</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};
