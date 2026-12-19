import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Check,
  Copy,
  EyeOff,
  GripHorizontal,
  Maximize2,
  Minimize2,
  Radio,
  Users,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';

export type QrDisplayMode = 'hidden' | 'minimized' | 'maximized';

interface FloatingQrWidgetProps {
  mode: QrDisplayMode;
  onModeChange: (mode: QrDisplayMode) => void;
  roomCode: string;
  sessionTitle: string;
  joinUrl: string;
  connectedStudents: number;
}

export function FloatingQrWidget({
  mode,
  onModeChange,
  roomCode,
  sessionTitle,
  joinUrl,
  connectedStudents,
}: FloatingQrWidgetProps) {
  const [copied, setCopied] = useState(false);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const dragOffsetRef = useRef<{ dx: number; dy: number } | null>(null);
  const widgetRef = useRef<HTMLDivElement | null>(null);

  // Allow pressing Escape to minimize the maximized QR popup to floating corner mode
  useEffect(() => {
    if (mode !== 'maximized') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onModeChange('minimized');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mode, onModeChange]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleDragStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!widgetRef.current) return;
    const rect = widgetRef.current.getBoundingClientRect();
    dragOffsetRef.current = {
      dx: e.clientX - rect.left,
      dy: e.clientY - rect.top,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleDragMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragOffsetRef.current || !widgetRef.current) return;
    const rect = widgetRef.current.getBoundingClientRect();
    const maxX = Math.max(8, window.innerWidth - rect.width - 8);
    const maxY = Math.max(8, window.innerHeight - rect.height - 8);
    const nextX = Math.min(maxX, Math.max(8, e.clientX - dragOffsetRef.current.dx));
    const nextY = Math.min(maxY, Math.max(8, e.clientY - dragOffsetRef.current.dy));
    setPosition({ x: nextX, y: nextY });
  };

  const handleDragEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragOffsetRef.current) return;
    dragOffsetRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
  };

  if (mode === 'hidden') {
    return null;
  }

  // MAXIMIZED: High-contrast popup modal for showing QR to the audience / screen share
  if (mode === 'maximized') {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Live Audience QR Code"
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-3 sm:p-6 backdrop-blur-md"
      >
        <div className="glass-card-elevated w-full max-w-sm rounded-3xl p-5 sm:p-6 text-center space-y-4">
          {/* Modal Window Header */}
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/20 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-indigo-200 ring-1 ring-indigo-400/35">
              <Radio className="h-3.5 w-3.5 text-cyan-400 animate-pulse" />
              Scan to Join
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onModeChange('minimized')}
                title="Minimize to floating QR"
                aria-label="Minimize QR"
                className="rounded-xl bg-white/10 p-2 text-slate-200 ring-1 ring-white/15 transition hover:bg-white/20"
              >
                <Minimize2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onModeChange('hidden')}
                title="Hide QR"
                aria-label="Hide QR"
                className="rounded-xl bg-rose-500/20 p-2 text-rose-200 ring-1 ring-rose-400/30 transition hover:bg-rose-500/30"
              >
                <EyeOff className="h-4 w-4" />
              </button>
            </div>
          </div>

          <p className="truncate text-xs font-medium text-slate-300" title={sessionTitle}>
            {sessionTitle}
          </p>

          {/* High-Contrast Scannable QR Card */}
          <div className="mx-auto inline-block rounded-3xl bg-white p-4 shadow-2xl shadow-indigo-950/70">
            <QRCodeSVG value={joinUrl} size={208} level="M" />
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">
              Room Code
            </p>
            <div className="inline-flex items-center gap-2 rounded-2xl bg-slate-900/90 px-5 py-2 ring-1 ring-indigo-400/40">
              <span className="font-mono-code text-2xl sm:text-3xl font-extrabold tracking-widest text-white">
                {roomCode}
              </span>
              <button
                type="button"
                onClick={() => void handleCopy()}
                title="Copy join link"
                aria-label="Copy join link"
                className="rounded-lg bg-white/10 p-1.5 text-slate-200 hover:bg-white/20"
              >
                {copied ? (
                  <Check className="h-4 w-4 text-emerald-400" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </button>
            </div>
            <p className="break-all text-[11px] text-slate-400">{joinUrl}</p>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1 text-xs text-slate-300 ring-1 ring-white/10">
              <Users className="h-3.5 w-3.5 text-cyan-400" />
              <span className="font-semibold text-white tabular-nums">{connectedStudents}</span>
              <span>students online</span>
            </div>
          </div>

          {/* Explicit Bottom Action Buttons */}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() => onModeChange('minimized')}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600/90 py-2.5 text-xs font-semibold text-white shadow transition hover:bg-indigo-500"
            >
              <Minimize2 className="h-3.5 w-3.5" />
              Minimize
            </button>
            <button
              type="button"
              onClick={() => onModeChange('hidden')}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/10 py-2.5 text-xs font-semibold text-slate-200 ring-1 ring-white/15 transition hover:bg-white/15"
            >
              <EyeOff className="h-3.5 w-3.5" />
              Hide QR
            </button>
          </div>
        </div>
      </div>
    );
  }

  // MINIMIZED: Draggable floating corner QR widget with Maximize & Hide controls
  return (
    <div
      ref={widgetRef}
      role="region"
      aria-label="Floating QR Code"
      style={
        position
          ? { left: `${position.x}px`, top: `${position.y}px` }
          : { right: '16px', bottom: '16px' }
      }
      className="fixed z-40 glass-card-elevated rounded-2xl p-2.5 w-[212px] shadow-2xl select-none"
    >
      {/* Drag Handle + Window Controls */}
      <div
        onPointerDown={handleDragStart}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragEnd}
        className="mb-2 flex items-center justify-between gap-1 cursor-grab active:cursor-grabbing touch-none"
      >
        <div className="flex items-center gap-1 min-w-0">
          <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span className="font-mono-code truncate text-[11px] font-bold text-indigo-200">
            {roomCode}
          </span>
        </div>
        <div
          className="flex items-center gap-1"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => onModeChange('maximized')}
            title="Maximize QR"
            aria-label="Maximize QR"
            className="rounded-lg bg-indigo-500/25 p-1.5 text-indigo-200 ring-1 ring-indigo-400/30 transition hover:bg-indigo-500/40"
          >
            <Maximize2 className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => onModeChange('hidden')}
            title="Hide QR"
            aria-label="Hide QR"
            className="rounded-lg bg-rose-500/20 p-1.5 text-rose-200 ring-1 ring-rose-400/30 transition hover:bg-rose-500/35"
          >
            <EyeOff className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Compact Scannable QR + Quick Info */}
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => onModeChange('maximized')}
          title="Click to maximize QR"
          className="shrink-0 rounded-xl bg-white p-1.5 shadow-lg transition hover:scale-[1.03]"
        >
          <QRCodeSVG value={joinUrl} size={68} level="M" />
        </button>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-[11px] font-semibold text-white leading-tight">Scan to join</p>
          <div className="flex items-center gap-1 text-[10px] text-slate-300">
            <Users className="h-3 w-3 text-cyan-400 shrink-0" />
            <span className="tabular-nums">{connectedStudents} online</span>
          </div>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-medium text-slate-200 hover:bg-white/20"
          >
            {copied ? (
              <>
                <Check className="h-2.5 w-2.5 text-emerald-400" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-2.5 w-2.5" />
                Copy link
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
