import fs from 'node:fs';

// Claude Code's registry only says busy or idle, and a session left open in the Claude app stays idle
// for days. Whether one actually needs an answer has to come from the end of its transcript.

const TAIL_BYTES = 512 * 1024;
/** Tools that stop and wait for the person. */
const ASKING_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode']);
/** The Claude app's end-of-turn recap. Its `ask` is a question shown with a button; `blocked` means it can't go on without you. */
const WRAP_UP = /__wrap_up$/;

/** True if the closing paragraph of a message asks something. Code and URLs don't count. */
export function endsWithQuestion(text: string): boolean {
  const prose = text
    .replace(/```[\s\S]*?(```|$)/g, '')
    .replace(/`[^`\n]*`/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .trim();
  const last = prose.split(/\n\s*\n/).pop() ?? '';
  return /\?["'”’)*_]*(\s|$)/.test(last);
}

/** 'card': a question or plan approval is on screen. 'message': the last reply ends by asking. */
export type OpenQuestion = 'card' | 'message' | null;

/** What, if anything, this transcript leaves for the person to answer. */
export function findOpenQuestion(lines: string[]): OpenQuestion {
  const answered = new Set<string>();
  let sawFinalText = false;
  for (let i = lines.length - 1; i >= 0; i--) {
    let rec: any;
    try {
      rec = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    if (rec?.isSidechain || rec?.isMeta) continue;
    const content = rec?.message?.content;
    if (rec?.type === 'user') {
      const results = Array.isArray(content) ? content.filter((b: any) => b?.type === 'tool_result') : [];
      if (!results.length) return null; // the person spoke last
      for (const r of results) answered.add(r.tool_use_id);
    } else if (rec?.type === 'assistant' && Array.isArray(content)) {
      // Parallel calls are separate records, so keep looking past finished ones.
      const calls = content.filter((b: any) => b?.type === 'tool_use');
      if (calls.some((b: any) => ASKING_TOOLS.has(b.name) && !answered.has(b.id))) return 'card';
      const wrapUp = calls.find((b: any) => WRAP_UP.test(b.name ?? ''));
      if (wrapUp) return wrapUp.input?.ask || wrapUp.input?.blocked === true ? 'message' : null;
      if (calls.length) continue;
      const text = content.filter((b: any) => b?.type === 'text').map((b: any) => b.text ?? '').join('\n\n');
      if (!text.trim() || sawFinalText) continue;
      if (answered.size === 0 && endsWithQuestion(text)) return 'message';
      sawFinalText = true; // no question in the text, but this turn's wrap-up may hold one
    }
  }
  return null;
}

const cache = new Map<string, { sig: string; open: OpenQuestion }>();

/** findOpenQuestion for a file, re-read only when the file changes. */
export function openQuestion(file: string): OpenQuestion {
  try {
    const st = fs.statSync(file);
    const sig = `${st.size}:${st.mtimeMs}`;
    const hit = cache.get(file);
    if (hit?.sig === sig) return hit.open;
    const length = Math.min(st.size, TAIL_BYTES);
    const buf = Buffer.alloc(length);
    const fd = fs.openSync(file, 'r');
    try {
      fs.readSync(fd, buf, 0, length, st.size - length);
    } finally {
      fs.closeSync(fd);
    }
    const open = findOpenQuestion(buf.toString('utf8').split('\n'));
    cache.set(file, { sig, open });
    return open;
  } catch {
    return null;
  }
}
