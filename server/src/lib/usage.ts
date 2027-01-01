import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA_DIR } from '../paths.ts';
import { exists } from './fsx.ts';
import { type StoredLimits, saveLimits, type WindowKey } from './limits.ts';

// The statusline only runs in terminal sessions, so usage from the Claude app, claude.ai or another
// machine never reaches it. `claude -p /usage` reports the whole account and uses no tokens.

const LINES: [WindowKey, RegExp][] = [
  ['five_hour', /^Current session: ([\d.]+)% used.*?resets (.+?)(?: \(([^)]+)\))?$/m],
  ['seven_day', /^Current week \(all models\): ([\d.]+)% used.*?resets (.+?)(?: \(([^)]+)\))?$/m],
];

/** "Jan 1 at 2:30pm", "Jan 4 at 7am" or "2:30pm", in local time. The text has no year, so take the nearest. */
export function parseReset(text: string, now: number): number | null {
  const m = text.match(/^(?:([A-Z][a-z]{2}) (\d{1,2}) at )?(\d{1,2})(?::(\d{2}))?(am|pm)$/);
  if (!m) return null;
  const [, mon, day, hour, min, half] = m;
  const h = (Number(hour) % 12) + (half === 'pm' ? 12 : 0);
  const today = new Date(now);
  if (!mon) {
    const at = (offset: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset, h, Number(min ?? 0)).getTime();
    return at(0) > now ? at(0) : at(1);
  }
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].indexOf(mon);
  if (month < 0) return null;
  const y = today.getFullYear();
  return [y - 1, y, y + 1]
    .map((year) => new Date(year, month, Number(day), h, Number(min ?? 0)).getTime())
    .reduce((a, b) => (Math.abs(b - now) < Math.abs(a - now) ? b : a));
}

/** Read the windows out of /usage text; anything that doesn't match is skipped. */
export function parseUsage(text: string, now: number): StoredLimits {
  const out: StoredLimits = {};
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
  for (const [key, re] of LINES) {
    const m = text.match(re);
    if (!m || (m[3] && m[3] !== local)) continue;
    const resetsAt = parseReset(m[2], now);
    if (resetsAt) out[key] = { usedPct: Number(m[1]), resetsAt, seenAt: now };
  }
  return out;
}

function childEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  // Started from inside a Claude Code session, we inherit that session's settings and short-lived login.
  if (env.CLAUDECODE) for (const k of Object.keys(env)) if (k === 'CLAUDECODE' || k.startsWith('CLAUDE_CODE_')) delete env[k];
  return env;
}

const MIN_GAP_MS = 110_000;
let lastRun = 0;
let lastError = '';
let stopped = false;

/** True if answering took a model call, which /usage never should. */
export const usedModel = (reply: any): boolean => Object.keys(reply?.modelUsage ?? {}).length > 0 || (reply?.total_cost_usd ?? 0) > 0;

/** Ask Claude Code for the current limits and save them. Skips if it ran in the last two minutes or so. */
export function refreshLimits(): void {
  if (stopped || process.env.CCDASH_USAGE === 'off' || Date.now() - lastRun < MIN_GAP_MS) return;
  lastRun = Date.now();
  const own = path.join(os.homedir(), '.local/bin/claude');
  // No settings or MCP servers, so no hooks fire. Running in DATA_DIR lets live.ts recognise and hide it.
  // /usage is answered by Claude Code itself, without a model. Haiku and no tools are a backstop: if a
  // version ever treats it as a prompt, that costs next to nothing, and we stop asking (below).
  const args = ['-p', '/usage', '--output-format', 'json', '--model', 'haiku', '--tools', '', '--no-session-persistence', '--setting-sources', '', '--strict-mcp-config'];
  const child = execFile(exists(own) ? own : 'claude', args, { cwd: fs.realpathSync(DATA_DIR), env: childEnv(), timeout: 30_000 }, (err, stdout) => {
    let problem = err ? `${err.code ?? err.message}` : '';
    try {
      const reply = JSON.parse(stdout);
      if (usedModel(reply)) {
        stopped = true;
        console.warn('[ccdash] Claude Code sent /usage to a model, so plan limit checks are off until restart');
        return;
      }
      const found = parseUsage(reply.result, Date.now());
      if (Object.keys(found).length) saveLimits(found);
      else problem ||= 'no limits in the reply';
    } catch {
      problem ||= 'unreadable reply';
    }
    if (problem && problem !== lastError) console.warn(`[ccdash] could not read plan limits from Claude Code: ${problem}`);
    lastError = problem;
  });
  child.stdin?.end();
}
