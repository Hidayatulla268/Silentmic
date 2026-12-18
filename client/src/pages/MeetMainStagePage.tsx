import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BarChart3,
  Maximize2,
  MessageSquare,
  Minimize2,
  Pin,
  Radio,
  ThumbsUp,
  Users,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { BrandLogo } from '../components/BrandLogo';
import { ConnectionPill } from '../components/ConnectionBanner';
import { PollBarChart } from '../components/PollBarChart';
import { fetchPolls, fetchQuestions, fetchSession } from '../lib/api';
import { getLastHostedRoom } from '../lib/device';
import { initMeetMainStage } from '../lib/meetSdk';
import { useRoomSocket } from '../lib/socket';
import type { LiveMetrics, Poll, Question, Session } from '../types';

const PUBLIC_JOIN_BASE =
  (import.meta.env.VITE_PUBLIC_JOIN_BASE_URL as string | undefined)?.replace(/\/$/, '') || '';

export function MeetMainStagePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [roomCode, setRoomCode] = useState(
    () => searchParams.get('room')?.toUpperCase() || '',
  );
  const [manualRoomInput, setManualRoomInput] = useState('');

  const [session, setSession] = useState<Session | null>(null);
  const [metrics, setMetrics] = useState<LiveMetrics | null>(null);
  const [joinUrl, setJoinUrl] = useState('');
  const [questions, setQuestions] = useState<Question[]>([]);
  const [polls, setPolls] = useState<Poll[]>([]);
  const [compactOverlay, setCompactOverlay] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadStageData = useCallback(async (code: string, silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const [sRes, qRes, pRes] = await Promise.all([
        fetchSession(code),
        fetchQuestions({ roomCode: code, sort: 'top' }),
        fetchPolls(code),
      ]);
      setSession(sRes.session);
      setMetrics(sRes.metrics);
      setJoinUrl(sRes.joinUrl);
      setQuestions(qRes.questions);
      setPolls(pRes.polls);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Could not load room stage');
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function init() {
      let targetRoom = searchParams.get('room')?.toUpperCase() || '';
      if (!targetRoom) {
        const meetRes = await initMeetMainStage();
        if (cancelled) return;
        if (meetRes.roomCodeFromState) {
          targetRoom = meetRes.roomCodeFromState.toUpperCase();
        } else {
          targetRoom = getLastHostedRoom() || '';
        }
      }

      if (targetRoom) {
        setRoomCode(targetRoom);
        setSearchParams({ room: targetRoom }, { replace: true });
        await loadStageData(targetRoom);
      } else {
        setLoading(false);
      }
    }

    void init();
    return () => {
      cancelled = true;
    };
  }, [loadStageData, searchParams, setSearchParams]);

  const upsertQuestion = useCallback((incoming: Question) => {
    setQuestions((prev) => {
      if (incoming.status === 'hidden' || incoming.status === 'pending') {
        return prev.filter((q) => q.id !== incoming.id);
      }
      const idx = prev.findIndex((q) => q.id === incoming.id);
      const updated =
        idx === -1
          ? [incoming, ...prev]
          : prev.map((q) => (q.id === incoming.id ? { ...q, ...incoming } : q));
      if (incoming.isPinned) {
        return updated.map((q) => (q.id === incoming.id ? q : { ...q, isPinned: false }));
      }
      return updated;
    });
  }, []);

  const upsertPoll = useCallback((incoming: Poll) => {
    setPolls((prev) => {
      const idx = prev.findIndex((p) => p.id === incoming.id);
      if (idx === -1) {
        return [incoming, ...prev.map((p) => (incoming.isActive ? { ...p, isActive: false } : p))];
      }
      return prev.map((p) => (p.id === incoming.id ? incoming : p));
    });
  }, []);

  const { connectionState } = useRoomSocket({
    roomCode: session?.roomCode,
    role: 'stage',
    onSessionUpdated: setSession,
    onSessionEnded: setSession,
    onMetricsUpdated: setMetrics,
    onQuestionCreated: upsertQuestion,
    onQuestionUpdated: upsertQuestion,
    onQuestionModerated: upsertQuestion,
    onPollLaunched: upsertPoll,
    onPollUpdated: upsertPoll,
    onPollClosed: upsertPoll,
    onSyncTick: () => (session?.roomCode ? loadStageData(session.roomCode, true) : undefined),
  });

  const pinnedQuestion = useMemo(
    () => questions.find((q) => q.isPinned && q.status === 'approved') ?? null,
    [questions],
  );

  const topQuestions = useMemo(
    () =>
      questions
        .filter((q) => q.status === 'approved' && !q.isPinned)
        .sort((a, b) => b.upvoteCount - a.upvoteCount)
        .slice(0, 4),
    [questions],
  );

  const activePoll = useMemo(() => polls.find((p) => p.isActive) ?? null, [polls]);

  const effectiveJoinUrl = useMemo(() => {
    if (!session) return '';
    if (joinUrl) return joinUrl;
    const base = PUBLIC_JOIN_BASE || window.location.origin;
    return `${base}/join/${session.roomCode}`;
  }, [joinUrl, session]);

  const handleManualConnect = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = manualRoomInput.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (!cleaned) return;
    setRoomCode(cleaned);
    setSearchParams({ room: cleaned });
    void loadStageData(cleaned);
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="glass-card rounded-3xl p-8 text-center">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-2 border-indigo-400 border-t-transparent" />
          <p className="mt-4 text-lg font-semibold text-white">Connecting Projector Stage…</p>
        </div>
      </div>
    );
  }

  if (!roomCode || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <form onSubmit={handleManualConnect} className="glass-card-elevated w-full max-w-md rounded-3xl p-7 space-y-5">
          <BrandLogo subtitle="Projector Main Stage" />
          <div>
            <h1 className="text-xl font-bold text-white">Connect Stage to Room</h1>
            <p className="mt-1 text-sm text-slate-400">
              {error || 'Enter the Room Code created in the host side panel to display the QR stage.'}
            </p>
          </div>
          <input
            type="text"
            value={manualRoomInput}
            onChange={(e) => setManualRoomInput(e.target.value.toUpperCase())}
            placeholder="VVIT-402"
            className="font-mono-code w-full rounded-xl border border-white/15 bg-slate-900/80 px-4 py-3 text-lg font-bold tracking-wider text-white focus:border-indigo-400 focus:outline-none"
          />
          <button
            type="submit"
            className="w-full rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 py-3 text-sm font-semibold text-white shadow-lg"
          >
            Load Main Stage
          </button>
        </form>
      </div>
    );
  }

  // COMPACT CORNER OVERLAY MODE (for keeping slides/video visible)
  if (compactOverlay) {
    return (
      <div className="min-h-screen bg-transparent p-4 sm:p-6 flex flex-col justify-between pointer-events-none">
        <div className="flex justify-end pointer-events-auto">
          <button
            type="button"
            onClick={() => setCompactOverlay(false)}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-950/90 px-4 py-2 text-xs font-semibold text-slate-100 ring-1 ring-white/20 backdrop-blur-md hover:bg-slate-900"
          >
            <Maximize2 className="h-4 w-4 text-indigo-400" />
            Full Projector Stage
          </button>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4">
          {/* Active Question or Poll Ticker */}
          <div className="pointer-events-auto max-w-2xl flex-1">
            {pinnedQuestion ? (
              <div className="glass-card-elevated rounded-2xl p-4 sm:p-5 border-l-4 border-l-purple-400">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-purple-300">
                  <Pin className="h-3.5 w-3.5" />
                  Live Question Spotlight
                </div>
                <p className="mt-1.5 text-xl sm:text-2xl font-bold leading-snug text-white">
                  {pinnedQuestion.content}
                </p>
                <p className="mt-2 text-xs text-slate-300">
                  Asked by {pinnedQuestion.isAnonymous ? 'Anonymous' : pinnedQuestion.authorName} •{' '}
                  {pinnedQuestion.upvoteCount} upvotes
                </p>
              </div>
            ) : activePoll ? (
              <div className="glass-card-elevated rounded-2xl p-4 sm:p-5">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-300">
                  <BarChart3 className="h-3.5 w-3.5" />
                  Live Poll
                </div>
                <p className="mt-1 text-lg font-bold text-white">{activePoll.question}</p>
                <div className="mt-3">
                  <PollBarChart poll={activePoll} size="compact" />
                </div>
              </div>
            ) : null}
          </div>

          {/* Scannable Corner QR Badge */}
          <div className="pointer-events-auto glass-card-elevated rounded-3xl p-4 flex items-center gap-4">
            <div className="rounded-2xl bg-white p-2.5 shadow-xl">
              <QRCodeSVG value={effectiveJoinUrl} size={118} level="M" />
            </div>
            <div className="pr-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
                Scan to Ask
              </p>
              <p className="font-mono-code mt-1 text-3xl font-extrabold tracking-wider text-white">
                {session.roomCode}
              </p>
              <div className="mt-2 flex items-center gap-2 text-xs text-slate-300">
                <Users className="h-3.5 w-3.5 text-cyan-400" />
                <span>{metrics?.connectedStudents ?? 0} online</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // FULL PROJECTOR STAGE MODE
  return (
    <div className="min-h-screen px-6 py-6 lg:px-10 lg:py-8 flex flex-col justify-between gap-6">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <BrandLogo subtitle={session.title} />

        <div className="flex flex-wrap items-center gap-3">
          <ConnectionPill state={connectionState} />
          <div className="glass-card inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-semibold text-slate-100">
            <Users className="h-4 w-4 text-cyan-400" />
            <span className="tabular-nums">{metrics?.connectedStudents ?? 0}</span>
            <span className="text-slate-400 font-normal">students joined</span>
          </div>
          <button
            type="button"
            onClick={() => setCompactOverlay(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2 text-sm font-semibold text-white ring-1 ring-white/15 transition hover:bg-white/15"
          >
            <Minimize2 className="h-4 w-4 text-indigo-300" />
            Corner Overlay Mode
          </button>
        </div>
      </header>

      {/* Main Projector Grid */}
      <main className="grid flex-1 gap-6 lg:grid-cols-[380px_1fr] lg:items-stretch">
        {/* Left: High-Contrast QR Code Card */}
        <aside className="glass-card-elevated rounded-3xl p-6 sm:p-7 flex flex-col items-center justify-center text-center">
          <div className="inline-flex items-center gap-2 rounded-full bg-indigo-500/20 px-3.5 py-1 text-xs font-bold uppercase tracking-widest text-indigo-200 ring-1 ring-indigo-400/35">
            <Radio className="h-3.5 w-3.5 text-cyan-400 animate-pulse" />
            Scan With Phone Camera
          </div>

          <div className="mt-5 rounded-3xl bg-white p-5 shadow-2xl shadow-indigo-950/60">
            <QRCodeSVG value={effectiveJoinUrl} size={240} level="M" />
          </div>

          <p className="mt-5 text-xs font-semibold uppercase tracking-widest text-slate-400">
            Or Join With Code
          </p>
          <p className="font-mono-code mt-1.5 rounded-2xl bg-slate-900/90 px-6 py-2.5 text-4xl font-extrabold tracking-widest text-white ring-1 ring-indigo-400/40">
            {session.roomCode}
          </p>

          <p className="mt-4 max-w-xs break-all text-xs text-slate-400">{effectiveJoinUrl}</p>
        </aside>

        {/* Right: Active Poll and/or Pinned Question + Top Queue */}
        <section className="flex flex-col gap-6">
          {activePoll && (
            <div className="glass-card-elevated rounded-3xl p-6 sm:p-8 space-y-5">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 rounded-full bg-emerald-500/20 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-emerald-300 ring-1 ring-emerald-400/30">
                  <BarChart3 className="h-4 w-4" />
                  Live Audience Poll
                </span>
                <span className="text-sm font-medium text-slate-300">
                  Vote now on your phone
                </span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold leading-tight text-white">
                {activePoll.question}
              </h2>
              <PollBarChart poll={activePoll} size="stage" />
            </div>
          )}

          {pinnedQuestion ? (
            <div className="glass-card-elevated rounded-3xl p-6 sm:p-8 border-l-8 border-l-purple-500 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 rounded-full bg-purple-500/20 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-purple-200 ring-1 ring-purple-400/35">
                  <Pin className="h-4 w-4" />
                  Highlighted Question
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/20 px-3.5 py-1 text-sm font-bold text-indigo-200">
                  <ThumbsUp className="h-4 w-4" />
                  {pinnedQuestion.upvoteCount}
                </span>
              </div>
              <blockquote className="text-2xl sm:text-4xl font-bold leading-snug text-white">
                &ldquo;{pinnedQuestion.content}&rdquo;
              </blockquote>
              <p className="text-base font-medium text-slate-300">
                — {pinnedQuestion.isAnonymous ? 'Anonymous Student' : pinnedQuestion.authorName}
              </p>
            </div>
          ) : !activePoll ? (
            <div className="glass-card rounded-3xl p-8 flex flex-col items-center justify-center text-center min-h-[200px]">
              <MessageSquare className="h-10 w-10 text-indigo-400/80" />
              <h2 className="mt-3 text-2xl font-bold text-white">Audience Q&amp;A is Open</h2>
              <p className="mt-1.5 max-w-md text-base text-slate-400">
                Questions submitted from student phones appear below. Top upvoted questions rise to
                the stage automatically.
              </p>
            </div>
          ) : null}

          {topQuestions.length > 0 && (
            <div className="glass-card rounded-3xl p-6 space-y-3.5">
              <h3 className="text-xs font-bold uppercase tracking-widest text-slate-400">
                Top Audience Questions
              </h3>
              <div className="grid gap-3 md:grid-cols-2">
                {topQuestions.map((q) => (
                  <div
                    key={q.id}
                    className="flex items-start justify-between gap-3 rounded-2xl bg-slate-900/70 p-4 ring-1 ring-white/10"
                  >
                    <div className="min-w-0">
                      <p className="text-lg font-semibold leading-snug text-slate-100 line-clamp-3">
                        {q.content}
                      </p>
                      <p className="mt-1.5 text-xs text-slate-400">
                        {q.isAnonymous ? 'Anonymous' : q.authorName || 'Student'}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-center rounded-xl bg-indigo-500/20 px-3 py-1.5 text-indigo-200 ring-1 ring-indigo-400/30">
                      <ThumbsUp className="h-4 w-4" />
                      <span className="mt-0.5 text-base font-bold tabular-nums">
                        {q.upvoteCount}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
