import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  Download,
  EyeOff,
  Lock,
  MessageSquare,
  Pin,
  PinOff,
  Plus,
  Power,
  QrCode,
  Send,
  Settings2,
  ShieldAlert,
  SlidersHorizontal,
  Square,
  Trash2,
  ThumbsUp,
  Users,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { ConnectionBanner } from '../components/ConnectionBanner';
import { FloatingQrWidget, type QrDisplayMode } from '../components/FloatingQrWidget';
import { PollBarChart } from '../components/PollBarChart';
import {
  ApiError,
  closePoll,
  createOrResumeSession,
  createPoll,
  downloadSessionExport,
  endSession,
  fetchPolls,
  fetchQuestions,
  fetchSession,
  moderateQuestion,
  updateSessionSettings,
} from '../lib/api';
import {
  clearLastHostedRoom,
  getHostToken,
  getLastHostedRoom,
  saveHostToken,
} from '../lib/device';
import { initMeetSidePanel } from '../lib/meetSdk';
import { useRoomSocket } from '../lib/socket';
import type {
  LiveMetrics,
  Poll,
  PollType,
  Question,
  QuestionStatus,
  Session,
} from '../types';

type HostTab = 'queue' | 'polls' | 'settings';

export function MeetSidePanelPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedRoom = searchParams.get('room')?.toUpperCase() || '';
  const openQrFromParam = searchParams.get('qr') === '1';

  const [inMeet, setInMeet] = useState(false);
  const [meetingId, setMeetingId] = useState<string | undefined>();
  const [qrMode, setQrMode] = useState<QrDisplayMode>('hidden');

  const [session, setSession] = useState<Session | null>(null);
  const [metrics, setMetrics] = useState<LiveMetrics | null>(null);
  const [joinUrl, setJoinUrl] = useState('');
  const [questions, setQuestions] = useState<Question[]>([]);
  const [polls, setPolls] = useState<Poll[]>([]);

  const [bootstrapping, setBootstrapping] = useState(true);
  const [creatingSession, setCreatingSession] = useState(false);
  const [needsNewSessionPrompt, setNeedsNewSessionPrompt] = useState(false);
  const bootstrappedRef = useRef(false);
  const [customTitle, setCustomTitle] = useState('Campus Tech Seminar Q&A');
  const [preferredPrefix, setPreferredPrefix] = useState('VVIT');
  const [newSessionAllowAnonymous, setNewSessionAllowAnonymous] = useState(true);

  const [activeTab, setActiveTab] = useState<HostTab>('queue');
  const [queueFilter, setQueueFilter] = useState<QuestionStatus>('approved');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Poll composer state
  const [pollType, setPollType] = useState<PollType>('mcq');
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['Yes, clear so far', 'Need another example']);
  const [submittingPoll, setSubmittingPoll] = useState(false);

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3200);
  }, []);

  const loadRoomData = useCallback(async (roomCode: string) => {
    const [sessionRes, qRes, pRes] = await Promise.all([
      fetchSession(roomCode),
      fetchQuestions({ roomCode, status: 'all', sort: 'top', asHost: true }),
      fetchPolls(roomCode),
    ]);
    setSession(sessionRes.session);
    setMetrics(sessionRes.metrics);
    setJoinUrl(sessionRes.joinUrl);
    setQuestions(qRes.questions);
    setPolls(pRes.polls);
  }, []);

  // Initialize Google Meet SDK & auto-link session (run once on mount)
  useEffect(() => {
    if (bootstrappedRef.current) return;
    bootstrappedRef.current = true;
    let cancelled = false;

    async function bootstrap() {
      setBootstrapping(true);
      const meetRes = await initMeetSidePanel();
      if (cancelled) return;

      setInMeet(meetRes.inMeet);
      setMeetingId(meetRes.meetingId);

      try {
        // 1. Inside Google Meet: auto create/resume by meetingId and show QR popup
        if (meetRes.inMeet && meetRes.meetingId) {
          const res = await createOrResumeSession({
            meetingId: meetRes.meetingId,
            title: `Meet Session (${meetRes.meetingCode || 'Live'})`,
          });
          if (cancelled) return;
          saveHostToken(res.session.roomCode, res.hostToken);
          setSearchParams({ room: res.session.roomCode }, { replace: true });
          await loadRoomData(res.session.roomCode);
          setQrMode('maximized');
          setBootstrapping(false);
          return;
        }

        // 2. Standalone browser preview with ?room=CODE and saved host token
        const candidateRoom = requestedRoom || meetRes.roomCodeFromState || getLastHostedRoom() || '';
        if (candidateRoom && getHostToken(candidateRoom)) {
          await loadRoomData(candidateRoom);
          if (requestedRoom !== candidateRoom) {
            setSearchParams({ room: candidateRoom }, { replace: true });
          }
          if (openQrFromParam) {
            setQrMode('maximized');
          }
          setBootstrapping(false);
          return;
        }

        // 3. Prompt host to create a standalone session
        setNeedsNewSessionPrompt(true);
      } catch (err) {
        setNeedsNewSessionPrompt(true);
        if (err instanceof ApiError) {
          showToast('err', err.message);
        }
      } finally {
        if (!cancelled) {
          setBootstrapping(false);
        }
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [loadRoomData, openQrFromParam, requestedRoom, setSearchParams, showToast]);

  const upsertQuestion = useCallback((incoming: Question) => {
    setQuestions((prev) => {
      const idx = prev.findIndex((q) => q.id === incoming.id);
      if (idx === -1) {
        return [incoming, ...prev];
      }
      const next = [...prev];
      next[idx] = { ...next[idx], ...incoming };
      // If another question was pinned, unpin locally
      if (incoming.isPinned) {
        return next.map((q) => (q.id === incoming.id ? q : { ...q, isPinned: false }));
      }
      return next;
    });
  }, []);

  const upsertPoll = useCallback((incoming: Poll) => {
    setPolls((prev) => {
      const idx = prev.findIndex((p) => p.id === incoming.id);
      if (idx === -1) {
        return [incoming, ...prev.map((p) => (incoming.isActive ? { ...p, isActive: false } : p))];
      }
      const next = [...prev];
      next[idx] = incoming;
      return next;
    });
  }, []);

  const { connectionState } = useRoomSocket({
    roomCode: session?.roomCode,
    role: 'host',
    onSessionUpdated: setSession,
    onSessionEnded: setSession,
    onMetricsUpdated: setMetrics,
    onQuestionCreated: upsertQuestion,
    onQuestionPending: (q) => {
      upsertQuestion(q);
      showToast('ok', q.flaggedReason ? 'Flagged question held in Pending.' : 'New question in Pending.');
    },
    onQuestionUpdated: upsertQuestion,
    onQuestionModerated: upsertQuestion,
    onPollLaunched: upsertPoll,
    onPollUpdated: upsertPoll,
    onPollClosed: upsertPoll,
    onSyncTick: () => (session?.roomCode ? loadRoomData(session.roomCode) : undefined),
  });

  const handleCreateStandaloneSession = async (e: FormEvent) => {
    e.preventDefault();
    if (creatingSession) return;
    try {
      setCreatingSession(true);
      const res = await createOrResumeSession({
        meetingId,
        title: customTitle.trim() || 'Live Auditorium Q&A',
        preferredPrefix: preferredPrefix.trim() || 'VVIT',
        settings: { allowAnonymous: newSessionAllowAnonymous },
      });
      saveHostToken(res.session.roomCode, res.hostToken);
      setSearchParams({ room: res.session.roomCode }, { replace: true });
      setNeedsNewSessionPrompt(false);
      await loadRoomData(res.session.roomCode);
      // Automatically show the QR popup when the host starts a new session
      setQrMode('maximized');
      showToast('ok', `Session ${res.session.roomCode} is live!`);
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : 'Could not start session');
    } finally {
      setCreatingSession(false);
    }
  };

  const handleToggleQr = () => {
    setQrMode((prev) => (prev === 'hidden' ? 'maximized' : prev === 'minimized' ? 'maximized' : 'minimized'));
  };

  const handleStartNewSession = () => {
    clearLastHostedRoom();
    setQrMode('hidden');
    setSession(null);
    setMetrics(null);
    setJoinUrl('');
    setQuestions([]);
    setPolls([]);
    setActiveTab('queue');
    setSearchParams({}, { replace: true });
    setNeedsNewSessionPrompt(true);
  };

  const handleCopyJoinUrl = async () => {
    if (!session) return;
    const url = joinUrl || `${window.location.origin}/join/${session.roomCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      showToast('err', 'Clipboard access denied');
    }
  };

  const handleModerate = async (
    questionId: string,
    patch: { status?: QuestionStatus; isPinned?: boolean },
  ) => {
    if (!session) return;
    try {
      const res = await moderateQuestion({
        roomCode: session.roomCode,
        questionId,
        ...patch,
      });
      upsertQuestion(res.question);
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : 'Moderation failed');
    }
  };

  const handleToggleSetting = async (
    key: 'requireApproval' | 'allowAnonymous' | 'locked' | 'profanityFilter',
    value: boolean,
  ) => {
    if (!session) return;
    try {
      const res = await updateSessionSettings(session.roomCode, { [key]: value });
      setSession(res.session);
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : 'Failed to update setting');
    }
  };

  const handleSlowModeChange = async (seconds: number) => {
    if (!session) return;
    try {
      const res = await updateSessionSettings(session.roomCode, { slowModeSeconds: seconds });
      setSession(res.session);
      showToast('ok', seconds === 0 ? 'Slow mode disabled' : `Slow mode set to ${seconds}s`);
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : 'Failed to update slow mode');
    }
  };

  const handleLaunchPoll = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return;
    setSubmittingPoll(true);
    try {
      const res = await createPoll({
        roomCode: session.roomCode,
        type: pollType,
        question: pollQuestion,
        options: pollType === 'mcq' ? pollOptions : undefined,
      });
      upsertPoll(res.poll);
      setPollQuestion('');
      showToast('ok', 'Live poll pushed to all student phones!');
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : 'Could not launch poll');
    } finally {
      setSubmittingPoll(false);
    }
  };

  const handleClosePoll = async (pollId: string) => {
    if (!session) return;
    try {
      const res = await closePoll(session.roomCode, pollId);
      upsertPoll(res.poll);
      showToast('ok', 'Poll closed.');
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : 'Could not close poll');
    }
  };

  const handleEndSession = async () => {
    if (!session) return;
    if (!window.confirm(`End session ${session.roomCode}? Students will no longer be able to post.`)) {
      return;
    }
    try {
      const res = await endSession(session.roomCode);
      setSession(res.session);
      showToast('ok', 'Session ended. You can now export the full report.');
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : 'Failed to end session');
    }
  };

  const handleExport = async (format: 'csv' | 'json') => {
    if (!session) return;
    try {
      await downloadSessionExport(session.roomCode, format);
      showToast('ok', `Exported ${format.toUpperCase()} report.`);
    } catch {
      showToast('err', 'Export failed. Check host authorization.');
    }
  };

  const countsByStatus = useMemo(() => {
    const counts = { pending: 0, approved: 0, answered: 0, hidden: 0 };
    for (const q of questions) {
      counts[q.status] += 1;
    }
    return counts;
  }, [questions]);

  const filteredQuestions = useMemo(() => {
    return questions
      .filter((q) => q.status === queueFilter)
      .sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        if (b.upvoteCount !== a.upvoteCount) return b.upvoteCount - a.upvoteCount;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [questions, queueFilter]);

  const activePoll = useMemo(() => polls.find((p) => p.isActive) ?? null, [polls]);

  if (bootstrapping) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <div className="glass-card rounded-2xl p-6 text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-indigo-400 border-t-transparent" />
          <p className="mt-3 text-sm font-medium text-slate-200">Initializing SilentMic Host Panel…</p>
        </div>
      </div>
    );
  }

  if (needsNewSessionPrompt || !session) {
    return (
      <div className="min-h-screen p-3.5 sm:p-5">
        <div className="mx-auto max-w-md space-y-4">
          <BrandLogo subtitle={inMeet ? 'Google Meet Host Panel' : 'Host Studio Preview'} />
          <form onSubmit={handleCreateStandaloneSession} className="glass-card-elevated rounded-2xl p-5 space-y-4">
            <div>
              <h1 className="text-lg font-bold text-white">Start Live Auditorium Room</h1>
              <p className="mt-1 text-xs text-slate-400">
                Create a QR room code for your seminar. Students join instantly without logging in.
              </p>
            </div>

            {toast && (
              <div
                role="alert"
                className={`rounded-xl px-3 py-2 text-xs font-medium ring-1 ${
                  toast.type === 'ok'
                    ? 'bg-emerald-500/15 text-emerald-200 ring-emerald-500/30'
                    : 'bg-rose-500/15 text-rose-200 ring-rose-500/30'
                }`}
              >
                {toast.text}
              </div>
            )}

            <div>
              <label htmlFor="session-title" className="block text-xs font-medium text-slate-300">
                Session / Seminar Title
              </label>
              <input
                id="session-title"
                type="text"
                required
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-white/15 bg-slate-900/80 px-3 py-2 text-sm text-white focus:border-indigo-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="room-prefix" className="block text-xs font-medium text-slate-300">
                Room Code Prefix (optional)
              </label>
              <input
                id="room-prefix"
                type="text"
                maxLength={5}
                value={preferredPrefix}
                onChange={(e) => setPreferredPrefix(e.target.value.toUpperCase())}
                placeholder="VVIT"
                className="font-mono-code mt-1.5 w-full rounded-xl border border-white/15 bg-slate-900/80 px-3 py-2 text-sm text-white focus:border-indigo-400 focus:outline-none"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-300">
                Who Can Send Questions &amp; Poll Answers?
              </span>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setNewSessionAllowAnonymous(true)}
                  className={`rounded-xl px-3 py-2 text-left text-xs font-semibold transition ring-1 ${
                    newSessionAllowAnonymous
                      ? 'bg-indigo-600/30 text-white ring-indigo-400/70'
                      : 'bg-slate-900/70 text-slate-400 ring-white/10 hover:text-slate-200'
                  }`}
                >
                  <div>Anonymous or Name</div>
                  <div className="mt-0.5 text-[10px] font-normal text-slate-300/80">
                    Students can choose
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setNewSessionAllowAnonymous(false)}
                  className={`rounded-xl px-3 py-2 text-left text-xs font-semibold transition ring-1 ${
                    !newSessionAllowAnonymous
                      ? 'bg-amber-500/25 text-amber-100 ring-amber-400/70'
                      : 'bg-slate-900/70 text-slate-400 ring-white/10 hover:text-slate-200'
                  }`}
                >
                  <div>Name / Roll No. Only</div>
                  <div className="mt-0.5 text-[10px] font-normal text-slate-300/80">
                    Required to send
                  </div>
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={creatingSession}
              className="w-full rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/30 transition hover:from-indigo-500 hover:to-purple-500 disabled:opacity-60"
            >
              {creatingSession ? 'Creating Room…' : 'Create Live Session'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen px-2.5 py-3 pb-36 sm:px-4">
      <div className="mx-auto max-w-xl space-y-2.5">
        {/* Top Compact Header (designed for ~320px Meet Side Panel) */}
        <header className="glass-card rounded-2xl p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <BrandLogo compact />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="font-mono-code rounded-md bg-indigo-500/20 px-2 py-0.5 text-xs font-bold text-indigo-200 ring-1 ring-indigo-400/35">
                  {session.roomCode}
                </span>
                {session.status === 'ended' ? (
                  <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold text-rose-300">
                    Ended
                  </span>
                ) : (
                  <ConnectionBanner state={connectionState} compact />
                )}
                {!session.settings.allowAnonymous && (
                  <span
                    className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-200 ring-1 ring-amber-400/30"
                    title="Students must enter Name or Roll No. to submit"
                  >
                    ID Req
                  </span>
                )}
              </div>
              <p className="mt-0.5 truncate text-xs font-medium text-slate-200" title={session.title}>
                {session.title}
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyJoinUrl}
              title="Copy student join link"
              className="shrink-0 rounded-lg bg-white/5 p-2 text-slate-300 ring-1 ring-white/10 transition hover:bg-white/10 hover:text-white"
            >
              {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={handleStartNewSession}
              title="Create a new session"
              aria-label="Create a new session"
              className="shrink-0 rounded-lg bg-white/5 p-2 text-slate-300 ring-1 ring-white/10 transition hover:bg-indigo-500/25 hover:text-indigo-200"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {session.status === 'ended' ? (
              <button
                type="button"
                onClick={handleStartNewSession}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 px-2.5 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-600/25 transition hover:from-indigo-500 hover:to-purple-500"
              >
                <Plus className="h-3.5 w-3.5" />
                <span className="truncate">New Session</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleToggleQr}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 px-2.5 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-600/25 transition hover:from-indigo-500 hover:to-purple-500"
              >
                <QrCode className="h-3.5 w-3.5" />
                <span className="truncate">
                  {qrMode === 'hidden'
                    ? 'Show QR'
                    : qrMode === 'minimized'
                      ? 'Maximize QR'
                      : 'Minimize QR'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleExport('csv')}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/5 px-2.5 py-2 text-xs font-semibold text-slate-200 ring-1 ring-white/10 transition hover:bg-white/10"
            >
              <Download className="h-3.5 w-3.5 text-cyan-400" />
              <span className="truncate">Export CSV</span>
            </button>
          </div>
        </header>

        <ConnectionBanner state={connectionState} />

        {/* Live Metrics Bar */}
        <section
          aria-label="Live Session Metrics"
          className="grid grid-cols-4 gap-1.5"
        >
          <div className="glass-card rounded-xl px-2 py-2 text-center">
            <div className="flex items-center justify-center gap-1 text-[10px] text-slate-400">
              <Users className="h-3 w-3 text-cyan-400" />
              <span>Online</span>
            </div>
            <p className="mt-0.5 text-sm font-bold text-white tabular-nums">
              {metrics?.connectedStudents ?? 0}
            </p>
          </div>
          <div className="glass-card rounded-xl px-2 py-2 text-center">
            <div className="flex items-center justify-center gap-1 text-[10px] text-slate-400">
              <MessageSquare className="h-3 w-3 text-indigo-400" />
              <span>Asked</span>
            </div>
            <p className="mt-0.5 text-sm font-bold text-white tabular-nums">
              {metrics?.totalQuestions ?? questions.length}
            </p>
          </div>
          <div className="glass-card rounded-xl px-2 py-2 text-center">
            <div className="flex items-center justify-center gap-1 text-[10px] text-slate-400">
              <CheckCircle2 className="h-3 w-3 text-emerald-400" />
              <span>Ans %</span>
            </div>
            <p className="mt-0.5 text-sm font-bold text-white tabular-nums">
              {metrics?.answerRatePercent ?? 0}%
            </p>
          </div>
          <div className="glass-card rounded-xl px-2 py-2 text-center">
            <div className="flex items-center justify-center gap-1 text-[10px] text-slate-400">
              <Activity className="h-3 w-3 text-purple-400" />
              <span>Latency</span>
            </div>
            <p className="mt-0.5 text-sm font-bold text-white tabular-nums">
              {metrics?.avgResponseLatencySeconds !== null &&
              metrics?.avgResponseLatencySeconds !== undefined
                ? `${metrics.avgResponseLatencySeconds}s`
                : '—'}
            </p>
          </div>
        </section>

        {toast && (
          <div
            role="status"
            className={`rounded-xl px-3 py-2 text-xs font-medium ring-1 ${
              toast.type === 'ok'
                ? 'bg-emerald-500/15 text-emerald-200 ring-emerald-500/30'
                : 'bg-rose-500/15 text-rose-200 ring-rose-500/30'
            }`}
          >
            {toast.text}
          </div>
        )}

        {/* Main Navigation Tabs */}
        <nav className="grid grid-cols-3 gap-1 rounded-xl bg-slate-900/80 p-1 ring-1 ring-white/10">
          <button
            type="button"
            onClick={() => setActiveTab('queue')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
              activeTab === 'queue'
                ? 'bg-indigo-600 text-white shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Q&A
            {countsByStatus.pending > 0 && (
              <span className="rounded-full bg-amber-400/90 px-1.5 text-[10px] font-bold text-slate-950">
                {countsByStatus.pending}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('polls')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
              activeTab === 'polls'
                ? 'bg-indigo-600 text-white shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            Polls
            {activePoll && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
              activeTab === 'settings'
                ? 'bg-indigo-600 text-white shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Settings2 className="h-3.5 w-3.5" />
            Controls
          </button>
        </nav>

        {/* TAB 1: MODERATION QUEUE */}
        {activeTab === 'queue' && (
          <section className="space-y-2.5">
            <div className="grid grid-cols-4 gap-1">
              {(['pending', 'approved', 'answered', 'hidden'] as QuestionStatus[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setQueueFilter(st)}
                  className={`rounded-lg px-1.5 py-1.5 text-[11px] font-medium capitalize transition ring-1 ${
                    queueFilter === st
                      ? 'bg-indigo-500/25 text-indigo-200 ring-indigo-400/50'
                      : 'bg-slate-900/50 text-slate-400 ring-white/5 hover:text-slate-200'
                  }`}
                >
                  {st} ({countsByStatus[st]})
                </button>
              ))}
            </div>

            {filteredQuestions.length === 0 ? (
              <div className="glass-card rounded-2xl p-6 text-center text-xs text-slate-400">
                No <span className="font-semibold text-slate-200">{queueFilter}</span> questions right now.
              </div>
            ) : (
              <div className="space-y-2">
                {filteredQuestions.map((q) => (
                  <article
                    key={q.id}
                    className={`glass-card rounded-2xl p-3 space-y-2.5 transition ${
                      q.isPinned ? 'ring-2 ring-purple-400/70 bg-indigo-950/40' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                          <span className="font-medium text-slate-300">
                            {q.isAnonymous ? 'Anonymous' : q.authorName || 'Student'}
                          </span>
                          <span>•</span>
                          <span className="inline-flex items-center gap-0.5 text-indigo-300 font-semibold">
                            <ThumbsUp className="h-3 w-3" />
                            {q.upvoteCount}
                          </span>
                          {q.isPinned && (
                            <span className="rounded-full bg-purple-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-purple-200">
                              On Stage
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-slate-100 break-words">
                          {q.content}
                        </p>
                        {q.flaggedReason && (
                          <div className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-300 ring-1 ring-amber-500/30">
                            <ShieldAlert className="h-3 w-3 shrink-0" />
                            {q.flaggedReason}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/5">
                      {q.status !== 'approved' && (
                        <button
                          type="button"
                          onClick={() => void handleModerate(q.id, { status: 'approved' })}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 px-2 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/30"
                        >
                          <Check className="h-3 w-3" />
                          Approve
                        </button>
                      )}
                      {q.status !== 'answered' && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleModerate(q.id, {
                              status: q.isPinned ? 'approved' : 'approved',
                              isPinned: !q.isPinned,
                            })
                          }
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${
                            q.isPinned
                              ? 'bg-purple-500/30 text-purple-100 ring-1 ring-purple-400/50'
                              : 'bg-indigo-500/20 text-indigo-200 hover:bg-indigo-500/30'
                          }`}
                        >
                          {q.isPinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
                          {q.isPinned ? 'Unpin' : 'Highlight'}
                        </button>
                      )}
                      {q.status !== 'answered' && (
                        <button
                          type="button"
                          onClick={() => void handleModerate(q.id, { status: 'answered', isPinned: false })}
                          className="inline-flex items-center gap-1 rounded-lg bg-cyan-500/15 px-2 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/25"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          Answered
                        </button>
                      )}
                      {q.status !== 'hidden' && (
                        <button
                          type="button"
                          onClick={() => void handleModerate(q.id, { status: 'hidden', isPinned: false })}
                          className="ml-auto inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-2 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-500/25"
                        >
                          <EyeOff className="h-3 w-3" />
                          Hide
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 2: POLLS */}
        {activeTab === 'polls' && (
          <section className="space-y-3">
            {activePoll && (
              <div className="glass-card-elevated rounded-2xl p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      Active Poll
                    </span>
                    <h2 className="mt-1.5 text-sm font-bold text-white">{activePoll.question}</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleClosePoll(activePoll.id)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-500/20 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/30"
                  >
                    <Square className="h-3 w-3" />
                    Close
                  </button>
                </div>
                <PollBarChart poll={activePoll} size="compact" />
              </div>
            )}

            <form onSubmit={handleLaunchPoll} className="glass-card rounded-2xl p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-indigo-300">
                  Launch New Poll
                </h2>
                <div className="flex rounded-lg bg-slate-900/80 p-0.5 ring-1 ring-white/10 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setPollType('mcq')}
                    className={`rounded-md px-2 py-1 font-medium ${
                      pollType === 'mcq' ? 'bg-indigo-600 text-white' : 'text-slate-400'
                    }`}
                  >
                    MCQ
                  </button>
                  <button
                    type="button"
                    onClick={() => setPollType('text')}
                    className={`rounded-md px-2 py-1 font-medium ${
                      pollType === 'text' ? 'bg-indigo-600 text-white' : 'text-slate-400'
                    }`}
                  >
                    Short Text
                  </button>
                </div>
              </div>

              <input
                type="text"
                required
                value={pollQuestion}
                onChange={(e) => setPollQuestion(e.target.value)}
                placeholder={
                  pollType === 'mcq'
                    ? 'Ask a live poll question…'
                    : 'Ask an open-ended prompt (e.g., 1 takeaway?)…'
                }
                className="w-full rounded-xl border border-white/15 bg-slate-900/80 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none"
              />

              {pollType === 'mcq' && (
                <div className="space-y-2">
                  {pollOptions.map((opt, idx) => (
                    <div key={idx} className="flex items-center gap-1.5">
                      <input
                        type="text"
                        required
                        value={opt}
                        onChange={(e) => {
                          const next = [...pollOptions];
                          next[idx] = e.target.value;
                          setPollOptions(next);
                        }}
                        placeholder={`Option ${idx + 1}`}
                        className="flex-1 rounded-lg border border-white/10 bg-slate-900/70 px-2.5 py-1.5 text-xs text-white focus:border-indigo-400 focus:outline-none"
                      />
                      {pollOptions.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setPollOptions(pollOptions.filter((_, i) => i !== idx))}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                          aria-label="Remove option"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                  {pollOptions.length < 6 && (
                    <button
                      type="button"
                      onClick={() => setPollOptions([...pollOptions, ''])}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-300 hover:text-indigo-200"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add option
                    </button>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={submittingPoll || session.status === 'ended'}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 py-2 text-xs font-semibold text-white shadow-md transition hover:from-indigo-500 hover:to-purple-500 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {submittingPoll ? 'Launching…' : 'Push Poll to Phones'}
              </button>
            </form>

            {polls.filter((p) => !p.isActive).length > 0 && (
              <div className="space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Past Polls
                </h3>
                {polls
                  .filter((p) => !p.isActive)
                  .map((p) => (
                    <div key={p.id} className="glass-card rounded-xl p-3 space-y-2">
                      <p className="text-xs font-semibold text-slate-200">{p.question}</p>
                      <PollBarChart poll={p} size="compact" />
                    </div>
                  ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 3: SETTINGS & EXPORT */}
        {activeTab === 'settings' && (
          <section className="space-y-3">
            <div className="glass-card rounded-2xl p-3.5 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-indigo-300">
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Room Controls
              </div>

              <div className="rounded-xl bg-slate-900/60 p-3 ring-1 ring-white/5 space-y-2">
                <div>
                  <p className="text-xs font-semibold text-slate-100">Student Identity Policy</p>
                  <p className="text-[11px] text-slate-400">
                    Choose whether students can post anonymously or must enter their Name / Roll No.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleToggleSetting('allowAnonymous', true)}
                    className={`rounded-lg px-2.5 py-2 text-[11px] font-semibold transition ring-1 ${
                      session.settings.allowAnonymous
                        ? 'bg-indigo-600 text-white ring-indigo-400/60'
                        : 'bg-slate-800 text-slate-400 ring-white/5 hover:text-white'
                    }`}
                  >
                    Allow Anonymous
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleSetting('allowAnonymous', false)}
                    className={`rounded-lg px-2.5 py-2 text-[11px] font-semibold transition ring-1 ${
                      !session.settings.allowAnonymous
                        ? 'bg-amber-500 text-slate-950 ring-amber-300/70'
                        : 'bg-slate-800 text-slate-400 ring-white/5 hover:text-white'
                    }`}
                  >
                    Require Name / Roll No.
                  </button>
                </div>
              </div>

              {[
                {
                  key: 'requireApproval' as const,
                  label: 'Require Approval (Moderation)',
                  desc: 'Hold new questions in Pending until approved.',
                  value: session.settings.requireApproval,
                },
                {
                  key: 'profanityFilter' as const,
                  label: 'Auto Safety & Link Filter',
                  desc: 'Automatically route flagged terms or URLs to Pending.',
                  value: session.settings.profanityFilter,
                },
                {
                  key: 'locked' as const,
                  label: 'Lock Session',
                  desc: 'Pause new questions & poll votes temporarily.',
                  value: session.settings.locked,
                },
              ].map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-3 rounded-xl bg-slate-900/60 px-3 py-2.5 ring-1 ring-white/5"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-100">{item.label}</p>
                    <p className="text-[11px] text-slate-400">{item.desc}</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={item.value}
                    onClick={() => void handleToggleSetting(item.key, !item.value)}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${
                      item.value ? 'bg-indigo-500' : 'bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
                        item.value ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              ))}

              <div className="rounded-xl bg-slate-900/60 px-3 py-2.5 ring-1 ring-white/5 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-100">Slow Mode / Cooldown</span>
                  <span className="font-mono-code text-indigo-300">
                    {session.settings.slowModeSeconds}s
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {[0, 5, 10, 30, 60].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => void handleSlowModeChange(sec)}
                      className={`rounded-lg py-1 text-[11px] font-medium transition ${
                        session.settings.slowModeSeconds === sec
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      {sec === 0 ? 'Off' : `${sec}s`}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="glass-card rounded-2xl p-3.5 space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-300">
                Post-Session Analytics & Lifecycle
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleExport('csv')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/5 py-2 text-xs font-semibold text-slate-100 ring-1 ring-white/10 hover:bg-white/10"
                >
                  <Download className="h-3.5 w-3.5 text-cyan-400" />
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={() => void handleExport('json')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/5 py-2 text-xs font-semibold text-slate-100 ring-1 ring-white/10 hover:bg-white/10"
                >
                  <Download className="h-3.5 w-3.5 text-purple-400" />
                  Export JSON
                </button>
              </div>
              {session.status === 'active' ? (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={handleStartNewSession}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-500/20 py-2 text-xs font-semibold text-indigo-200 ring-1 ring-indigo-400/30 hover:bg-indigo-500/30"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Start New Room
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleEndSession()}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-rose-500/20 py-2 text-xs font-semibold text-rose-200 ring-1 ring-rose-500/30 hover:bg-rose-500/30"
                  >
                    <Power className="h-3.5 w-3.5" />
                    End Live Session
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-900/70 py-2 text-xs text-slate-400">
                    <Lock className="h-3.5 w-3.5" />
                    Session Ended
                  </div>
                  <button
                    type="button"
                    onClick={handleStartNewSession}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 py-2.5 text-xs font-semibold text-white shadow-md shadow-indigo-600/25 transition hover:from-indigo-500 hover:to-purple-500"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Create New Session
                  </button>
                </div>
              )}
            </div>
          </section>
        )}
      </div>

      <FloatingQrWidget
        mode={qrMode}
        onModeChange={setQrMode}
        roomCode={session.roomCode}
        sessionTitle={session.title}
        joinUrl={joinUrl || `${window.location.origin}/join/${session.roomCode}`}
        connectedStudents={metrics?.connectedStudents ?? 0}
      />
    </div>
  );
}
