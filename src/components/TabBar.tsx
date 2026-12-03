import React from 'react';
import { FolderOpen, Home, Images, Wallet } from 'lucide-react';
import type { Route } from '../lib/state.ts';

const TABS: { route: Route; label: string; icon: React.ReactNode }[] = [
  { route: 'home', label: 'Home', icon: <Home size={17} /> },
  { route: 'folders', label: 'Folders', icon: <FolderOpen size={17} /> },
  { route: 'gallery', label: 'Gallery', icon: <Images size={17} /> },
  { route: 'wallet', label: 'Wallet', icon: <Wallet size={17} /> },
];

export const TabBar: React.FC<{ route: Route; onNavigate: (route: Route) => void }> = ({ route, onNavigate }) => (
  <nav className="tabbar">
    {TABS.map((tab) => (
      <button key={tab.route} type="button" className={route === tab.route ? 'on' : ''} onClick={() => onNavigate(tab.route)}>
        {tab.icon}
        <span className="lb">{tab.label}</span>
      </button>
    ))}
  </nav>
);
