import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="toast" style={{ bottom: 88 }}>
      <span className="row" style={{ gap: 8 }}>
        <WifiOff size={15} />
        <span>Offline — showing the last synced pass</span>
      </span>
    </div>
  );
};
