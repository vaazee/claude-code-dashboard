// Run by `ccdash record-limits` with the statusline's JSON on stdin. Stays silent: its caller is a statusline.
import fs from 'node:fs';
import { recordLimits } from './lib/limits.ts';

try {
  recordLimits(JSON.parse(fs.readFileSync(0, 'utf8')));
} catch {}
