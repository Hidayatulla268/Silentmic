import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  MonitorPlay,
  QrCode,
  ShieldCheck,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';

export function LandingPage() {
  const navigate = useNavigate();
  const [roomInput, setRoomInput] = useState('');

  const handleJoin = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = roomInput.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (!cleaned) return;
    navigate(`/join/${cleaned}`);
  };

  return (
    <div className="min-h-screen px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-5xl">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <BrandLogo subtitle="Google Meet Auditorium Q&A & Live Polling" />
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate('/meet/side-panel')}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-indigo-600/30 transition hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-400"
            >
              <Sparkles className="h-4 w-4" />
              Host Side Panel
            </button>
          </div>
        </header>

        <main className="mt-12 grid gap-8 lg:grid-cols-[1.2fr_0.9fr] lg:items-center">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-300 ring-1 ring-indigo-400/25">
              <Zap className="h-3.5 w-3.5 text-cyan-400" />
              Built for 100+ seat college auditoriums & hybrid Google Meet seminars
            </div>

            <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
              Give every student a{' '}
              <span className="bg-gradient-to-r from-indigo-400 via-purple-400 to-cyan-300 bg-clip-text text-transparent">
                private mic
              </span>{' '}
              from their phone.
            </h1>

            <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-300">
              SilentMic eliminates the single-microphone bottleneck. Students scan the stage QR code
              with zero login, upvote top questions, and vote on live polls synced in real time to
              the host&apos;s Google Meet side panel and projector stage.
            </p>

            <form onSubmit={handleJoin} className="mt-7 flex max-w-md flex-col gap-3 sm:flex-row">
              <label htmlFor="landing-room-code" className="sr-only">
                Room Code
              </label>
              <input
                id="landing-room-code"
                type="text"
                value={roomInput}
                onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
                placeholder="Enter Room Code (e.g. VVIT-402)"
                className="font-mono-code flex-1 rounded-xl border border-white/15 bg-slate-900/80 px-4 py-3 text-sm font-semibold tracking-wider text-white placeholder:font-sans placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/30 transition hover:from-indigo-500 hover:to-purple-500 focus:outline-none focus:ring-2 focus:ring-indigo-400"
              >
                Join Room
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            <div className="mt-6 flex flex-wrap gap-3 text-xs text-slate-400">
              <button
                type="button"
                onClick={() => navigate('/meet/side-panel')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-1.5 text-slate-200 ring-1 ring-white/10 transition hover:bg-white/10"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-indigo-400" />
                Open Moderator Side Panel (/meet/side-panel)
              </button>
              <button
                type="button"
                onClick={() => navigate('/meet/main-stage')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-1.5 text-slate-200 ring-1 ring-white/10 transition hover:bg-white/10"
              >
                <MonitorPlay className="h-3.5 w-3.5 text-purple-400" />
                Preview Projector Stage (/meet/main-stage)
              </button>
            </div>
          </div>

          <div className="glass-card-elevated rounded-3xl p-6 space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-indigo-300">
              How Auditorium Mode Works
            </h2>
            <div className="space-y-3.5">
              <div className="flex items-start gap-3 rounded-2xl bg-slate-900/60 p-3.5 ring-1 ring-white/10">
                <MonitorPlay className="mt-0.5 h-5 w-5 shrink-0 text-indigo-400" />
                <div>
                  <h3 className="text-sm font-semibold text-white">1. Host Opens Meet Add-on</h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Side Panel auto-links a room to the Google Meet ID and launches the QR Stage on
                    the auditorium projector.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-2xl bg-slate-900/60 p-3.5 ring-1 ring-white/10">
                <QrCode className="mt-0.5 h-5 w-5 shrink-0 text-purple-400" />
                <div>
                  <h3 className="text-sm font-semibold text-white">2. Students Scan & Ask</h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Zero-login mobile PWA with persistent device UUID for fair single-upvotes and
                    anonymous or Roll No. identity toggle.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-2xl bg-slate-900/60 p-3.5 ring-1 ring-white/10">
                <Users className="mt-0.5 h-5 w-5 shrink-0 text-cyan-400" />
                <div>
                  <h3 className="text-sm font-semibold text-white">3. Moderate, Poll & Export</h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Pin top questions to the stage, push live MCQ/text polls, and export post-talk
                    CSV/JSON analytics.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
