import type { Poll } from '../types';

interface PollBarChartProps {
  poll: Poll;
  size?: 'compact' | 'stage';
  myOptionIndex?: number | null;
}

const BAR_GRADIENTS = [
  'from-indigo-500 to-violet-500',
  'from-purple-500 to-fuchsia-500',
  'from-cyan-500 to-indigo-500',
  'from-emerald-500 to-teal-500',
  'from-amber-500 to-orange-500',
  'from-pink-500 to-rose-500',
];

export function PollBarChart({ poll, size = 'compact', myOptionIndex }: PollBarChartProps) {
  const isStage = size === 'stage';

  if (poll.type === 'text') {
    return (
      <div className="space-y-2.5">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>Short-Text Responses</span>
          <span className="font-semibold text-indigo-300">{poll.totalResponses} submitted</span>
        </div>
        {poll.textAnswers.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-700/80 px-4 py-5 text-center text-sm text-slate-400">
            Waiting for audience responses…
          </div>
        ) : (
          <div className={`grid gap-2 ${isStage ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'} max-h-64 overflow-y-auto pr-1`}>
            {poll.textAnswers.slice(0, isStage ? 8 : 20).map((ans) => (
              <div
                key={ans.id}
                className="rounded-xl bg-slate-900/70 px-3.5 py-2.5 ring-1 ring-white/10 transition-all"
              >
                <p className={`${isStage ? 'text-lg' : 'text-sm'} font-medium text-slate-100`}>
                  {ans.text}
                </p>
                <p className="mt-1 text-[11px] text-slate-400">
                  — {ans.isAnonymous ? 'Anonymous' : ans.authorName || 'Student'}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={isStage ? 'space-y-4' : 'space-y-2.5'}>
      {poll.options.map((opt, idx) => {
        const isSelected = myOptionIndex === opt.index;
        const barGradient = BAR_GRADIENTS[idx % BAR_GRADIENTS.length];
        return (
          <div
            key={opt.index}
            className={`relative overflow-hidden rounded-xl bg-slate-900/75 ring-1 transition-all ${
              isSelected ? 'ring-indigo-400/70' : 'ring-white/10'
            }`}
          >
            <div
              className={`absolute inset-y-0 left-0 bg-gradient-to-r ${barGradient} opacity-30 transition-all duration-500 ease-out`}
              style={{ width: `${opt.percentage}%` }}
            />
            <div
              className={`relative flex items-center justify-between gap-3 ${
                isStage ? 'px-5 py-3.5' : 'px-3.5 py-2.5'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`flex shrink-0 items-center justify-center rounded-lg bg-white/10 font-bold text-slate-200 ${
                    isStage ? 'h-8 w-8 text-sm' : 'h-6 w-6 text-xs'
                  }`}
                >
                  {String.fromCharCode(65 + idx)}
                </span>
                <span
                  className={`truncate font-medium text-white ${
                    isStage ? 'text-xl' : 'text-sm'
                  }`}
                >
                  {opt.label}
                </span>
                {isSelected && (
                  <span className="shrink-0 rounded-full bg-indigo-500/30 px-2 py-0.5 text-[10px] font-semibold text-indigo-200 ring-1 ring-indigo-400/40">
                    Your vote
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-baseline gap-2">
                <span
                  className={`font-bold text-white tabular-nums ${
                    isStage ? 'text-2xl' : 'text-sm'
                  }`}
                >
                  {opt.percentage}%
                </span>
                <span className={`text-slate-400 tabular-nums ${isStage ? 'text-sm' : 'text-xs'}`}>
                  ({opt.votes})
                </span>
              </div>
            </div>
          </div>
        );
      })}
      <div className={`text-right text-slate-400 ${isStage ? 'text-sm' : 'text-xs'}`}>
        Total votes: <span className="font-semibold text-slate-200">{poll.totalResponses}</span>
      </div>
    </div>
  );
}
