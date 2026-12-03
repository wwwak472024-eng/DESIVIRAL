import React from 'react';
import { Bell, ShieldCheck, User } from 'lucide-react';
import type { Route } from '../lib/state.ts';

interface TopBarProps {
  route: Route;
  title: string;
  accountPhone: string | null;
  hasUnread: boolean;
  onNavigate: (route: Route) => void;
  onOpenAuth: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ route, title, accountPhone, hasUnread, onNavigate, onOpenAuth }) => {
  return (
    <header className="appbar">
      <button type="button" className="mark" style={{ border: 0, cursor: 'pointer' }} onClick={() => onNavigate('home')}>
        LC
      </button>
      <div>
        <h1>{title}</h1>
        <div className="sub">LimeCircle · {accountPhone ?? 'Guest'}</div>
      </div>
      <div className="right">
        <button type="button" className="iconbtn" onClick={() => onNavigate('account')} aria-label="Notices">
          <Bell size={17} />
          {hasUnread && <span className="dot" />}
        </button>
        <button
          type="button"
          className={`iconbtn${route === 'account' ? ' on' : ''}`}
          onClick={() => onNavigate('account')}
          aria-label="My account"
        >
          <User size={17} />
        </button>
        {route === 'admin' ? (
          <button type="button" className="btn sm ghost" onClick={() => onNavigate('home')}>
            Exit admin
          </button>
        ) : accountPhone ? (
          <button type="button" className="iconbtn" onClick={() => onNavigate('admin')} aria-label="Admin panel">
            <ShieldCheck size={17} />
          </button>
        ) : (
          <button type="button" className="btn sm" style={{ width: 'auto' }} onClick={onOpenAuth}>
            Log in
          </button>
        )}
      </div>
    </header>
  );
};
