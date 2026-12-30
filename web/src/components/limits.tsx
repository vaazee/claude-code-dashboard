import { Panel, useNow } from '@/components/ui';
import { useLimits } from '@/lib/api';
import { ago, duration, time, tokens, usd } from '@/lib/format';
import type { LimitWindow } from '@shared/types.ts';

const NAMES = { five_hour: '5-hour limit', seven_day: '7-day limit' };

/** Same thresholds as the usual statusline bars: amber from 50%, red from 80%. */
function level(pct: number): { color: string; label: string } {
  if (pct >= 100) return { color: 'var(--critical)', label: 'Limit reached' };
  if (pct >= 80) return { color: 'var(--critical)', label: 'Nearly used up' };
  if (pct >= 50) return { color: 'var(--warning)', label: 'Over half used' };
  return { color: 'var(--good)', label: 'Plenty left' };
}

function resetTime(ts: number, now: number): string {
  if (new Date(ts).toDateString() === new Date(now).toDateString()) return time(ts);
  return new Date(ts).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function Window({ w, now }: { w: LimitWindow; now: number }) {
  const name = NAMES[w.key];
  if (w.resetsAt <= now) {
    return (
      <div className="min-w-0 p-5">
        <div className="text-[13px] font-medium text-ink-2">{name}</div>
        <div className="display mt-1 text-[24px] font-[650] text-ink">Reset</div>
        <div className="mt-3 h-2.5 rounded-full bg-surface-3" />
        <p className="mt-3 text-[12.5px] text-ink-3">Reset {resetTime(w.resetsAt, now)}. New numbers arrive with Claude Code's next response.</p>
      </div>
    );
  }
  const pct = Math.round(w.usedPct);
  const elapsed = Math.min(100, Math.max(0, ((now - w.startsAt) / (w.resetsAt - w.startsAt)) * 100));
  const { color, label } = level(w.usedPct);
  return (
    <div className="min-w-0 p-5">
      <div className="flex items-center justify-between gap-3 text-[13px]">
        <span className="font-medium text-ink-2">{name}</span>
        <span className="flex items-center gap-1.5 text-[12.5px] text-ink-2">
          <span className="size-2 rounded-full" style={{ background: color }} aria-hidden />
          {label}
        </span>
      </div>
      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="display num text-[24px] font-[650] text-ink">
          {pct}% <span className="text-[13px] font-medium text-ink-3">used</span>
        </span>
        <span className="num text-[13px] text-ink-2">
          Resets in <span className="font-semibold text-ink">{duration(w.resetsAt - now)}</span>
        </span>
      </div>
      <div className="relative mt-3">
        <div
          role="progressbar"
          aria-label={`${name} used`}
          aria-valuenow={Math.min(100, pct)}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-2.5 overflow-hidden rounded-full bg-surface-3"
        >
          <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.min(100, w.usedPct)}%`, background: color }} />
        </div>
        <span className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-ink-2" style={{ left: `${elapsed}%` }} aria-hidden />
      </div>
      <div className="num mt-3 flex flex-wrap justify-between gap-x-4 gap-y-1 text-[12.5px] text-ink-3">
        <span>{Math.round(elapsed)}% of the time has passed</span>
        <span>{resetTime(w.resetsAt, now)}</span>
      </div>
      <div className="num mt-1 text-[12.5px] text-ink-3">
        {tokens(w.tokens)} tokens, {usd(w.cost)} on this machine
      </div>
    </div>
  );
}

export function LimitsPanel() {
  const { data } = useLimits();
  const now = useNow(15_000);
  if (!data) return null;
  const seen = Math.max(0, ...data.map((w) => w.seenAt));
  return (
    <Panel
      title={
        <span className="flex items-center gap-2">
          <span aria-hidden>⏳</span>
          Plan limits
        </span>
      }
      aside={seen ? `Last change ${ago(seen)}` : undefined}
      bodyClassName="p-0"
    >
      {data.length ? (
        <div className="grid grid-cols-1 divide-y divide-line md:grid-cols-2 md:divide-x md:divide-y-0">
          {data.map((w) => (
            <Window key={w.key} w={w} now={now} />
          ))}
        </div>
      ) : (
        <div className="p-5 text-[13.5px] text-ink-2">
          Claude Code only shares plan limits with its statusline. Add this after your statusline script reads its input, and they show up here:
          <code className="mt-2 block overflow-x-auto rounded-lg bg-surface-3 px-3 py-2 font-mono text-[12.5px]">
            {`printf '%s' "$input" | ccdash record-limits >/dev/null 2>&1 &`}
          </code>
        </div>
      )}
    </Panel>
  );
}
