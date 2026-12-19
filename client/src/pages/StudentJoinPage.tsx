import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Clock,
  Flame,
  Lock,
  MessageSquare,
  Send,
  ThumbsUp,
  User,
  UserX,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { ConnectionBanner } from '../components/ConnectionBanner';
import { PollBarChart } from '../components/PollBarChart';
import {
  ApiError,
  fetchPolls,
  fetchQuestions,
  fetchSession,
  respondToPoll,
  submitQuestion,
  toggleUpvote,
} from '../lib/api';
import { getOrCreateDeviceId, getSavedStudentName, saveStudentName } from '../lib/device';
import { useRoomSocket } from '../lib/socket';
import type { Poll, Question, QuestionSort, Session } from '../types';

type StudentTab = 'qa' | 'poll';

export function StudentJoinPage() {
  const { roomCode: paramCode } = useParams<{ roomCode?: string }>();
  const navigate = useNavigate();

  const [manualCode, setManualCode] = useState('');
  const roomCode = paramCode?.toUpperCase() || '';

  const [session, setSession] = useState<Session | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [polls, setPolls] = useState<Poll[]>([]);
  const [loading, setLoading] = useState(Boolean(roomCode));
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<StudentTab>('qa');
  const [sortMode, setSortMode] = useState<QuestionSort>('top');

  // Identity & composer state
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [authorName, setAuthorName] = useState(() => getSavedStudentName());
  const [questionText, setQuestionText] = useState('');
  const [submittingQ, setSubmittingQ] = useState(false);

  // Poll answer state
  const [textPollAnswer, setTextPollAnswer] = useState('');
  const [submittingPoll, setSubmittingPoll] = useState(false);

  // Feedback & cooldown state
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);

  // Ensure persistent UUID exists immediately
  useEffect(() => {
    getOrCreateDeviceId();
  }, []);

  // Countdown timer for slow-mode / rate-limit feedback
  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSec]);

  const showFeedback = useCallback((type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 4000);
  }, []);

  const loadRoom = useCallback(async (code: string, silent = false) => {
    if (!silent) {
      setLoading(true);
      setLoadError(null);
    }
    try {
      const [sRes, qRes, pRes] = await Promise.all([
        fetchSession(code),
        fetchQuestions({ roomCode: code, sort: 'top' }),
        fetchPolls(code),
      ]);
      setSession(sRes.session);
      setQuestions(qRes.questions);
      setPolls(pRes.polls);
      if (!sRes.session.settings.allowAnonymous) {
        setIsAnonymous(false);
      }
    } catch (err) {
      if (!silent) {
        setLoadError(err instanceof Error ? err.message : 'Room not found');
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!roomCode) {
      setLoading(false);
      return;
    }
    void loadRoom(roomCode);
  }, [loadRoom, roomCode]);

  const upsertQuestion = useCallback((incoming: Question) => {
    setQuestions((prev) => {
      if (incoming.status === 'hidden' || incoming.status === 'pending') {
        return prev.filter((q) => q.id !== incoming.id);
      }
      const idx = prev.findIndex((q) => q.id === incoming.id);
      if (idx === -1) {
        return [incoming, ...prev];
      }
      return prev.map((q) => {
        if (q.id !== incoming.id) {
          return incoming.isPinned ? { ...q, isPinned: false } : q;
        }
        return {
          ...incoming,
          // Preserve this device's local hasUpvoted flag when receiving public broadcasts
          hasUpvoted: incoming.hasUpvoted !== undefined ? incoming.hasUpvoted : q.hasUpvoted,
        };
      });
    });
  }, []);

  const upsertPoll = useCallback((incoming: Poll, switchTab = false) => {
    setPolls((prev) => {
      const idx = prev.findIndex((p) => p.id === incoming.id);
      if (idx === -1) {
        return [incoming, ...prev.map((p) => (incoming.isActive ? { ...p, isActive: false } : p))];
      }
      return prev.map((p) =>
        p.id === incoming.id
          ? {
              ...incoming,
              hasResponded:
                incoming.hasResponded !== undefined ? incoming.hasResponded : p.hasResponded,
              myOptionIndex:
                incoming.myOptionIndex !== undefined ? incoming.myOptionIndex : p.myOptionIndex,
            }
          : p,
      );
    });
    if (switchTab && incoming.isActive) {
      setActiveTab('poll');
      showFeedback('ok', 'New live poll pushed by the speaker!');
    }
  }, [showFeedback]);

  const { connectionState } = useRoomSocket({
    roomCode: session?.roomCode,
    role: 'student',
    onSessionUpdated: (updated) => {
      setSession(updated);
      if (!updated.settings.allowAnonymous) {
        setIsAnonymous(false);
      }
    },
    onSessionEnded: setSession,
    onQuestionCreated: upsertQuestion,
    onQuestionUpdated: upsertQuestion,
    onQuestionModerated: upsertQuestion,
    onPollLaunched: (poll) => upsertPoll(poll, true),
    onPollUpdated: (poll) => upsertPoll(poll, false),
    onPollClosed: (poll) => upsertPoll(poll, false),
    onSyncTick: () => (session?.roomCode ? loadRoom(session.roomCode, true) : undefined),
  });

  const activePoll = useMemo(() => polls.find((p) => p.isActive) ?? null, [polls]);

  const sortedQuestions = useMemo(() => {
    return [...questions].sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      if (sortMode === 'newest') {
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      if (b.upvoteCount !== a.upvoteCount) return b.upvoteCount - a.upvoteCount;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [questions, sortMode]);

  const handleJoinManual = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = manualCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (!cleaned) return;
    navigate(`/join/${cleaned}`);
  };

  const handleSubmitQuestion = async (e: FormEvent) => {
    e.preventDefault();
    if (!session || submittingQ || cooldownSec > 0) return;

    const trimmed = questionText.trim();
    if (trimmed.length < 3) {
      showFeedback('err', 'Please type at least 3 characters.');
      return;
    }

    const effectiveAnonymous = session.settings.allowAnonymous ? isAnonymous : false;
    if (!effectiveAnonymous) {
      const cleanName = authorName.trim();
      if (cleanName.length < 2) {
        showFeedback('err', 'Please enter your Name or Roll No.');
        document.getElementById('student-author-input')?.focus();
        return;
      }
      saveStudentName(cleanName);
    }

    setSubmittingQ(true);
    try {
      const res = await submitQuestion({
        roomCode: session.roomCode,
        content: trimmed,
        authorName: effectiveAnonymous ? undefined : authorName.trim(),
        isAnonymous: effectiveAnonymous,
      });

      setQuestionText('');
      if (res.question.status === 'approved') {
        upsertQuestion({ ...res.question, hasUpvoted: false });
        showFeedback('ok', 'Your question is live on the feed!');
      } else {
        showFeedback('ok', 'Question sent to host moderation queue.');
      }

      if (session.settings.slowModeSeconds > 0) {
        setCooldownSec(session.settings.slowModeSeconds);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        const retrySec = Number(err.details?.retryAfterSeconds ?? 0);
        if (err.status === 429 && retrySec > 0) {
          setCooldownSec(retrySec);
        }
        showFeedback('err', err.message);
      } else {
        showFeedback('err', 'Network error while sending question.');
      }
    } finally {
      setSubmittingQ(false);
    }
  };

  // Optimistic Upvote Toggle
  const handleToggleUpvote = async (target: Question) => {
    if (!session || session.status === 'ended') return;
    const prevUpvoted = Boolean(target.hasUpvoted);
    const nextUpvoted = !prevUpvoted;
    const delta = nextUpvoted ? 1 : -1;

    setQuestions((prev) =>
      prev.map((q) =>
        q.id === target.id
          ? { ...q, hasUpvoted: nextUpvoted, upvoteCount: Math.max(0, q.upvoteCount + delta) }
          : q,
      ),
    );

    try {
      const res = await toggleUpvote(target.id);
      upsertQuestion(res.question);
    } catch (err) {
      // Roll back optimistic state on failure
      setQuestions((prev) =>
        prev.map((q) =>
          q.id === target.id
            ? { ...q, hasUpvoted: prevUpvoted, upvoteCount: target.upvoteCount }
            : q,
        ),
      );
      showFeedback('err', err instanceof ApiError ? err.message : 'Could not update vote.');
    }
  };

  const handleVoteMcq = async (poll: Poll, optionIndex: number) => {
    if (poll.hasResponded || submittingPoll) return;
    const effectiveAnonymous = session?.settings.allowAnonymous ? isAnonymous : false;
    if (!effectiveAnonymous && authorName.trim().length < 2) {
      showFeedback('err', 'Please enter your Name or Roll No. first.');
      return;
    }
    if (!effectiveAnonymous) {
      saveStudentName(authorName.trim());
    }

    setSubmittingPoll(true);
    try {
      const res = await respondToPoll({
        pollId: poll.id,
        optionIndex,
        authorName: effectiveAnonymous ? undefined : authorName.trim(),
        isAnonymous: effectiveAnonymous,
      });
      upsertPoll(res.poll, false);
      showFeedback('ok', 'Vote recorded! Live results updated.');
    } catch (err) {
      showFeedback('err', err instanceof ApiError ? err.message : 'Could not submit vote.');
    } finally {
      setSubmittingPoll(false);
    }
  };

  const handleSubmitTextPoll = async (e: FormEvent, poll: Poll) => {
    e.preventDefault();
    if (poll.hasResponded || submittingPoll) return;
    const clean = textPollAnswer.trim();
    if (!clean) return;

    const effectiveAnonymous = session?.settings.allowAnonymous ? isAnonymous : false;
    if (!effectiveAnonymous && authorName.trim().length < 2) {
      showFeedback('err', 'Please enter your Name or Roll No. first.');
      return;
    }
    if (!effectiveAnonymous) {
      saveStudentName(authorName.trim());
    }

    setSubmittingPoll(true);
    try {
      const res = await respondToPoll({
        pollId: poll.id,
        textAnswer: clean,
        authorName: effectiveAnonymous ? undefined : authorName.trim(),
        isAnonymous: effectiveAnonymous,
      });
      upsertPoll(res.poll, false);
      setTextPollAnswer('');
      showFeedback('ok', 'Response submitted!');
    } catch (err) {
      showFeedback('err', err instanceof ApiError ? err.message : 'Could not submit answer.');
    } finally {
      setSubmittingPoll(false);
    }
  };

  if (!roomCode) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <form onSubmit={handleJoinManual} className="glass-card-elevated w-full max-w-sm rounded-3xl p-6 space-y-4">
          <BrandLogo subtitle="Student Audience Mic" />
          <div>
            <h1 className="text-lg font-bold text-white">Join Live Session</h1>
            <p className="mt-1 text-xs text-slate-400">
              Enter the room code shown on the auditorium projector.
            </p>
          </div>
          <input
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value.toUpperCase())}
            placeholder="e.g. VVIT-402"
            className="font-mono-code w-full rounded-xl border border-white/15 bg-slate-900/80 px-4 py-3 text-base font-bold tracking-wider text-white focus:border-indigo-400 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 py-3 text-sm font-semibold text-white shadow-lg"
          >
            Enter Room
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <div className="glass-card rounded-2xl p-6 text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-indigo-400 border-t-transparent" />
          <p className="mt-3 text-sm text-slate-300">Joining room {roomCode}…</p>
        </div>
      </div>
    );
  }

  if (loadError || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <div className="glass-card-elevated w-full max-w-sm rounded-3xl p-6 text-center space-y-4">
          <BrandLogo />
          <h1 className="text-lg font-bold text-white">Room Not Found</h1>
          <p className="text-xs text-slate-400">
            {loadError || `We couldn't find an active session for ${roomCode}.`}
          </p>
          <button
            type="button"
            onClick={() => navigate('/join')}
            className="w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white"
          >
            Try Another Code
          </button>
        </div>
      </div>
    );
  }

  const lockedOrEnded = session.status === 'ended' || session.settings.locked;
  const allowAnon = session.settings.allowAnonymous;

  return (
    <div className="min-h-screen pb-10">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-20 border-b border-white/10 bg-[#070711]/85 backdrop-blur-xl px-4 py-3">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-2">
          <BrandLogo compact />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="font-mono-code rounded-md bg-indigo-500/20 px-2 py-0.5 text-xs font-bold text-indigo-200 ring-1 ring-indigo-400/30">
                {session.roomCode}
              </span>
              <ConnectionBanner state={connectionState} compact />
            </div>
            <p className="mt-0.5 truncate text-xs font-medium text-slate-200">{session.title}</p>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-xl px-4 pt-4 space-y-4">
        <ConnectionBanner state={connectionState} />

        {lockedOrEnded && (
          <div className="flex items-center gap-2 rounded-xl bg-amber-500/15 px-3.5 py-2.5 text-xs font-medium text-amber-200 ring-1 ring-amber-500/30">
            <Lock className="h-4 w-4 shrink-0" />
            <span>
              {session.status === 'ended'
                ? 'This seminar Q&A has ended. You can still browse approved questions.'
                : 'The host has temporarily paused new submissions.'}
            </span>
          </div>
        )}

        {feedback && (
          <div
            role="status"
            className={`rounded-xl px-3.5 py-2.5 text-xs font-medium ring-1 ${
              feedback.type === 'ok'
                ? 'bg-emerald-500/15 text-emerald-200 ring-emerald-500/30'
                : 'bg-rose-500/15 text-rose-200 ring-rose-500/30'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Student Navigation Tabs */}
        <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-900/80 p-1 ring-1 ring-white/10">
          <button
            type="button"
            onClick={() => setActiveTab('qa')}
            className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition ${
              activeTab === 'qa'
                ? 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            Q&amp;A Feed ({questions.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('poll')}
            className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition ${
              activeTab === 'poll'
                ? 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <BarChart3 className="h-4 w-4" />
            Live Poll
            {activePoll && (
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            )}
          </button>
        </div>

        {/* Identity Toggle Bar (shared for Q&A and Polls) */}
        <div
          className={`glass-card rounded-2xl p-3 space-y-2.5 ${
            !allowAnon ? 'ring-1 ring-amber-400/40' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-slate-300">Posting identity</span>
              {!allowAnon && (
                <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-200 ring-1 ring-amber-400/35">
                  Required by host
                </span>
              )}
            </div>
            <div className="flex rounded-xl bg-slate-900/90 p-0.5 ring-1 ring-white/10 text-xs">
              {allowAnon && (
                <button
                  type="button"
                  onClick={() => setIsAnonymous(true)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
                    isAnonymous ? 'bg-indigo-600 text-white' : 'text-slate-400'
                  }`}
                >
                  <UserX className="h-3.5 w-3.5" />
                  Anonymous
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsAnonymous(false)}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
                  !isAnonymous || !allowAnon ? 'bg-indigo-600 text-white' : 'text-slate-400'
                }`}
              >
                <User className="h-3.5 w-3.5" />
                Name / Roll No.
              </button>
            </div>
          </div>

          {(!isAnonymous || !allowAnon) && (
            <div className="space-y-1">
              <input
                id="student-author-input"
                type="text"
                maxLength={60}
                required={!allowAnon}
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                placeholder="Enter your Name or Roll No. (e.g. 22BQ1A0542)"
                className={`w-full rounded-xl border bg-slate-900/80 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none ${
                  !allowAnon && authorName.trim().length < 2
                    ? 'border-amber-400/60 focus:border-amber-300'
                    : 'border-white/15 focus:border-indigo-400'
                }`}
              />
              {!allowAnon && (
                <p className="text-[11px] text-amber-200/85">
                  The host disabled anonymous messages. Enter your Name or Roll No. to send questions or poll responses.
                </p>
              )}
            </div>
          )}
        </div>

        {/* TAB 1: Q&A FEED */}
        {activeTab === 'qa' && (
          <div className="space-y-4">
            {/* Ask Question Form */}
            <form onSubmit={handleSubmitQuestion} className="glass-card-elevated rounded-2xl p-4 space-y-3">
              <label htmlFor="student-question-input" className="block text-xs font-semibold text-indigo-300">
                Ask the speaker privately from your seat
              </label>
              <textarea
                id="student-question-input"
                rows={3}
                maxLength={400}
                disabled={lockedOrEnded}
                value={questionText}
                onChange={(e) => setQuestionText(e.target.value)}
                placeholder={
                  lockedOrEnded
                    ? 'Submissions are currently paused'
                    : 'Type your question clearly (max 400 chars)…'
                }
                className="w-full resize-none rounded-xl border border-white/15 bg-slate-900/85 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none disabled:opacity-50"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-400">
                  {questionText.length}/400
                  {session.settings.requireApproval && ' • Moderated'}
                </span>
                <button
                  type="submit"
                  disabled={lockedOrEnded || submittingQ || cooldownSec > 0}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 px-4 py-2 text-xs font-semibold text-white shadow-md transition hover:from-indigo-500 hover:to-purple-500 disabled:opacity-50"
                >
                  {cooldownSec > 0 ? (
                    <>
                      <Clock className="h-3.5 w-3.5" />
                      Wait {cooldownSec}s
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" />
                      {submittingQ ? 'Sending…' : 'Send Question'}
                    </>
                  )}
                </button>
              </div>
            </form>

            {/* Sort Controls */}
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Audience Questions
              </h2>
              <div className="flex rounded-xl bg-slate-900/80 p-0.5 ring-1 ring-white/10 text-xs">
                <button
                  type="button"
                  onClick={() => setSortMode('top')}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium ${
                    sortMode === 'top' ? 'bg-indigo-600 text-white' : 'text-slate-400'
                  }`}
                >
                  <Flame className="h-3.5 w-3.5" />
                  Top Upvoted
                </button>
                <button
                  type="button"
                  onClick={() => setSortMode('newest')}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium ${
                    sortMode === 'newest' ? 'bg-indigo-600 text-white' : 'text-slate-400'
                  }`}
                >
                  <Clock className="h-3.5 w-3.5" />
                  Newest
                </button>
              </div>
            </div>

            {/* Question List */}
            {sortedQuestions.length === 0 ? (
              <div className="glass-card rounded-2xl p-8 text-center text-sm text-slate-400">
                Be the first to break the silence — ask a question above!
              </div>
            ) : (
              <div className="space-y-2.5">
                {sortedQuestions.map((q) => (
                  <article
                    key={q.id}
                    className={`glass-card rounded-2xl p-3.5 flex items-start justify-between gap-3 transition ${
                      q.isPinned ? 'ring-2 ring-purple-400/70 bg-indigo-950/35' : ''
                    } ${q.status === 'answered' ? 'opacity-75' : ''}`}
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                        <span className="font-medium text-slate-300">
                          {q.isAnonymous ? 'Anonymous' : q.authorName || 'Student'}
                        </span>
                        {q.isPinned && (
                          <span className="rounded-full bg-purple-500/25 px-2 py-0.5 text-[10px] font-semibold text-purple-200">
                            Highlighted
                          </span>
                        )}
                        {q.status === 'answered' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" />
                            Answered
                          </span>
                        )}
                      </div>
                      <p className="text-sm leading-relaxed text-slate-100 break-words">
                        {q.content}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleToggleUpvote(q)}
                      disabled={session.status === 'ended'}
                      aria-pressed={Boolean(q.hasUpvoted)}
                      className={`flex shrink-0 flex-col items-center justify-center rounded-xl px-3 py-2 text-xs font-bold transition ring-1 ${
                        q.hasUpvoted
                          ? 'bg-indigo-600 text-white ring-indigo-400 shadow-lg shadow-indigo-600/30'
                          : 'bg-slate-900/70 text-slate-300 ring-white/10 hover:bg-white/10'
                      }`}
                    >
                      <ThumbsUp className="h-4 w-4" />
                      <span className="mt-0.5 tabular-nums">{q.upvoteCount}</span>
                    </button>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: LIVE POLL / PROMPT */}
        {activeTab === 'poll' && (
          <div className="space-y-4">
            {!activePoll ? (
              <div className="glass-card rounded-2xl p-8 text-center space-y-2">
                <BarChart3 className="mx-auto h-9 w-9 text-indigo-400/80" />
                <h2 className="text-base font-bold text-white">No Active Poll Right Now</h2>
                <p className="text-xs text-slate-400">
                  When the speaker pushes a live poll or quick prompt, it will appear here
                  automatically.
                </p>
              </div>
            ) : (
              <div className="glass-card-elevated rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    Live Poll
                  </span>
                  {activePoll.hasResponded && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Submitted
                    </span>
                  )}
                </div>

                <h2 className="text-base font-bold text-white">{activePoll.question}</h2>

                {activePoll.type === 'mcq' && !activePoll.hasResponded ? (
                  <div className="space-y-2">
                    {activePoll.options.map((opt) => (
                      <button
                        key={opt.index}
                        type="button"
                        disabled={submittingPoll || lockedOrEnded}
                        onClick={() => void handleVoteMcq(activePoll, opt.index)}
                        className="flex w-full items-center gap-3 rounded-xl border border-white/15 bg-slate-900/75 px-4 py-3 text-left text-sm font-medium text-white transition hover:border-indigo-400 hover:bg-indigo-600/20 disabled:opacity-50"
                      >
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-indigo-500/25 text-xs font-bold text-indigo-200">
                          {String.fromCharCode(65 + opt.index)}
                        </span>
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                ) : activePoll.type === 'text' && !activePoll.hasResponded ? (
                  <form onSubmit={(e) => void handleSubmitTextPoll(e, activePoll)} className="space-y-3">
                    <textarea
                      rows={3}
                      maxLength={280}
                      disabled={submittingPoll || lockedOrEnded}
                      value={textPollAnswer}
                      onChange={(e) => setTextPollAnswer(e.target.value)}
                      placeholder="Write your short answer…"
                      className="w-full resize-none rounded-xl border border-white/15 bg-slate-900/85 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={submittingPoll || lockedOrEnded || !textPollAnswer.trim()}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Submit Answer
                    </button>
                  </form>
                ) : (
                  <PollBarChart
                    poll={activePoll}
                    size="compact"
                    myOptionIndex={activePoll.myOptionIndex}
                  />
                )}
              </div>
            )}

            {polls.filter((p) => !p.isActive).length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Previous Polls
                </h3>
                {polls
                  .filter((p) => !p.isActive)
                  .map((p) => (
                    <div key={p.id} className="glass-card rounded-2xl p-4 space-y-2.5">
                      <p className="text-sm font-semibold text-slate-200">{p.question}</p>
                      <PollBarChart poll={p} size="compact" myOptionIndex={p.myOptionIndex} />
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
