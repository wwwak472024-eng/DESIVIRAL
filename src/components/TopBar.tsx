import React from 'react';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface TopBarProps {
  view: 'customer' | 'admin';
  onNavigate: (view: 'customer' | 'admin', sectionId?: string) => void;
  hasToken: boolean;
  onOpenRecover: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ view, onNavigate, hasToken, onOpenRecover }) => {
  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#0B0C0E]/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 sm:h-16 max-w-6xl items-center justify-between gap-4 sm:gap-8 px-4 sm:px-6">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('customer')}
          className="font-display text-lg font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer hover:text-lime-300 transition-colors"
        >
          LimeCircle
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        <nav className="flex items-center gap-4 sm:gap-6 text-xs sm:text-sm font-medium text-zinc-400 overflow-x-auto">
          <button
            type="button"
            onClick={() => onNavigate('customer', 'groups')}
            className={`min-h-[40px] px-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              view === 'customer' ? 'text-white underline decoration-lime-400 decoration-2 underline-offset-8' : 'hover:text-white'
            }`}
          >
            Groups
          </button>
          <button
            type="button"
            onClick={() => onNavigate('customer', 'updates')}
            className="min-h-[40px] px-1 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Updates
          </button>
          <button
            type="button"
            onClick={() => onNavigate('admin')}
            className={`min-h-[40px] px-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              view === 'admin' ? 'text-lime-400 underline decoration-lime-400 decoration-2 underline-offset-8' : 'hover:text-white'
            }`}
          >
            Admin
          </button>
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton />
          <button
            type="button"
            onClick={hasToken ? () => onNavigate('customer', 'pass') : onOpenRecover}
            className="inline-flex min-h-[40px] items-center justify-center rounded-xl bg-zinc-900 border border-white/10 px-3.5 py-2 text-xs font-semibold text-zinc-100 hover:border-lime-400/50 hover:text-lime-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {hasToken ? 'My Pass' : 'Pass Access'}
          </button>
        </div>
      </div>
    </header>
  );
};
