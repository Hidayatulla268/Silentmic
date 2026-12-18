import { Wifi, WifiOff, RefreshCw } from 'lucide-react';
import type { ConnectionState } from '../lib/socket';

interface ConnectionBannerProps {
  state: ConnectionState;
  compact?: boolean;
}

export function ConnectionBanner({ state, compact = false }: ConnectionBannerProps) {
  if (state === 'connected') {
    if (compact) {
      return (
        <span
          className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300 ring-1 ring-emerald-500/30"
          title="Real-time WebSocket connected"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
          Live
        </span>
      );
    }
    return null;
  }

  const isOffline = state === 'offline';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-medium ring-1 ${
        isOffline
          ? 'bg-rose-500/15 text-rose-200 ring-rose-500/30'
          : 'bg-amber-500/15 text-amber-200 ring-amber-500/30'
      }`}
    >
      {isOffline ? (
        <>
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          <span>You appear offline. Waiting for campus Wi-Fi or 4G…</span>
        </>
      ) : (
        <>
          <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
          <span>Reconnecting to live room…</span>
        </>
      )}
    </div>
  );
}

export function ConnectionPill({ state }: { state: ConnectionState }) {
  if (state === 'connected') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-300 ring-1 ring-emerald-400/25">
        <Wifi className="h-3 w-3" />
        Live
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-300 ring-1 ring-amber-400/25">
      <RefreshCw className="h-3 w-3 animate-spin" />
      {state === 'offline' ? 'Offline' : 'Syncing'}
    </span>
  );
}
