/**
 * Asks the audio servers (headers only, nothing is downloaded) whether the first and last ayah
 * of every surah exist for each reciter. Run by hand, for all reciters or some:
 *   node scripts/check-audio.mjs [husary] [afasy] ...
 */
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { RECITERS, ayahAudioUrl } from '../src/audio/reciters.ts';
import { SURAH_AYAH_COUNTS } from '../src/learning/constants.ts';

// Node gives up on an address after 250 ms, which a distant server needs just to answer.
setDefaultAutoSelectFamilyAttemptTimeout(5000);

const chosen = process.argv.slice(2);
/** Gentle on the servers: this many requests at a time in one run. */
const AT_ONCE = chosen.length > 0 ? 1 : 4;
const PAUSE_MS = 20;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const jobs = RECITERS.filter((r) => chosen.length === 0 || chosen.includes(r.id)).flatMap((r) =>
  SURAH_AYAH_COUNTS.flatMap((count, i) =>
    [...new Set([1, count])].map((ayah) => ({ reciter: r.id, url: ayahAudioUrl(r.id, i + 1, ayah) }))
  )
);
const bad = [];
const seen = {};

async function head(url) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(20000) });
      const size = Number(res.headers.get('content-length'));
      if (res.ok && /audio/.test(res.headers.get('content-type') ?? '') && size > 2000) return null;
      if (res.status < 500 || attempt === 3) return `${res.status} ${res.headers.get('content-type')} ${size}`;
    } catch (err) {
      if (attempt === 3) return String(err);
    }
    await wait(1500 * attempt);
  }
}

let next = 0;
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      const problem = await head(job.url);
      seen[job.reciter] = (seen[job.reciter] ?? 0) + 1;
      if (problem) bad.push(`${job.url}  ${problem}`);
      await wait(PAUSE_MS);
    }
  })
);
console.log('Checked', seen);
console.log(bad.length ? `Missing:\n${bad.join('\n')}` : 'Nothing missing.');
process.exitCode = bad.length ? 1 : 0;
