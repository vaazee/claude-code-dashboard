import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../paths.ts';
import { readJson } from './fsx.ts';

// Claude Code doesn't store plan limits. They get here from `claude -p /usage` (usage.ts) and, for
// terminal sessions, from `ccdash record-limits` inside the statusline script.
export const LIMITS_FILE = 'limits.json';
export const LIMITS_PATH = path.join(DATA_DIR, LIMITS_FILE);

export const WINDOW_MS = { five_hour: 5 * 3600_000, seven_day: 7 * 86400_000 } as const;
export type WindowKey = keyof typeof WINDOW_MS;
export const WINDOW_KEYS = Object.keys(WINDOW_MS) as WindowKey[];

/** usedPct is 0-100; times are epoch ms. */
export type StoredWindow = { usedPct: number; resetsAt: number; seenAt: number };
export type StoredLimits = Partial<Record<WindowKey, StoredWindow>>;

/** Pull the limit windows out of the statusline's stdin JSON; anything malformed is skipped. */
export function parseLimits(input: any, now: number): StoredLimits {
  const out: StoredLimits = {};
  for (const key of WINDOW_KEYS) {
    const w = input?.rate_limits?.[key];
    if (!Number.isFinite(w?.used_percentage) || !Number.isFinite(w?.resets_at)) continue;
    out[key] = { usedPct: w.used_percentage, resetsAt: w.resets_at * 1000, seenAt: now };
  }
  return out;
}

/**
 * Every open session re-renders its statusline with the limits from its own last response, so an
 * idle one can report old numbers. A later reset is a newer window; within a window usage only
 * grows, so the higher figure is the newer one.
 */
export function mergeLimits(prev: StoredLimits, next: StoredLimits): StoredLimits {
  const out: StoredLimits = { ...prev };
  for (const key of WINDOW_KEYS) {
    const a = prev[key];
    const b = next[key];
    if (!b) continue;
    const sameWindow = a && Math.abs(a.resetsAt - b.resetsAt) < 60_000;
    if (!a || (sameWindow ? b.usedPct > a.usedPct : b.resetsAt > a.resetsAt)) out[key] = b;
  }
  return out;
}

export const readLimits = (): StoredLimits => readJson<StoredLimits>(LIMITS_PATH) ?? {};

export function recordLimits(input: unknown, now = Date.now()): void {
  const prev = readLimits();
  const next = mergeLimits(prev, parseLimits(input, now));
  if (JSON.stringify(next) !== JSON.stringify(prev)) write(next);
}

/** For figures fetched just now: they replace what's stored. */
export const saveLimits = (fresh: StoredLimits): void => write({ ...readLimits(), ...fresh });

function write(next: StoredLimits): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  // Rename so a reader never sees half a file, even with several sessions writing.
  const tmp = `${LIMITS_PATH}.${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(next));
  fs.renameSync(tmp, LIMITS_PATH);
}
