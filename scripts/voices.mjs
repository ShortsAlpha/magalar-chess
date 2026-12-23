/**
 * Records what the regulars say (shared/cast.ts) with ElevenLabs, see docs/CAST.md sections 4 and 5.
 *
 *   node scripts/voices.mjs --dry             what is missing or changed, and how many characters that costs
 *   node scripts/voices.mjs                   records it into client/public/ses and writes the manifest
 *
 * Needs the key in ELEVENLABS_API_KEY, ffmpeg and ffprobe in the PATH, and a Node that reads TypeScript (22.18 or newer).
 * Nothing on the site needs any of this: the recordings are part of the repository.
 * Mind that ElevenLabs puts every library voice that is used into the list of the account (it takes no voice slot).
 *
 *   --only cirak,usta   these people      --lines hello-1,check-2   these lines
 *   --out DIR           somewhere else    --model eleven_v3         another model
 *   --force             also what is there already
 *   --max N             stop before more than N characters have been charged, 20000 by itself
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { CAST } from '../shared/cast.ts';

/**
 * Native Turkish voices of the public library, all at the normal rate. `steady` 0..1: how even the delivery is, low = livelier.
 * `speed` 1 = as the voice speaks by itself.
 */
const VOICES = {
  cirak: { id: 'xROJDAAwVXltxzeQxuFL', name: 'Ali', steady: 0.3, speed: 1.05 },
  simitci: { id: 'yMOyFeqyzAfjY7SYkSxO', name: 'Mustafa Ozgecen', steady: 0.3, speed: 1 },
  taksici: { id: 'JAVZZYOJHsb1P8jIHzsg', name: 'Serhat Topcu', steady: 0.35, speed: 1.1 },
  bakkal: { id: '5Sv4oz4UmgctrUXTqWne', name: 'Ayla', steady: 0.45, speed: 1 },
  berber: { id: 'UDnouLsS6dHA56XeGEjG', name: 'Adil', steady: 0.35, speed: 1 },
  balikci: { id: 'MuOq11XzQTthwLhmGZ2V', name: 'Nihat', steady: 0.3, speed: 1 },
  emekli: { id: 'V6jwrhELTameIoMZ1qOx', name: 'Dede Hasan', steady: 0.55, speed: 1 },
  terzi: { id: 'uKVeTbj0O6ca7CnOrZXx', name: 'Zeynep', steady: 0.5, speed: 1 },
  ogretmen: { id: '1Iy00CVh3yqYLlZBmEFo', name: 'Amelia', steady: 0.4, speed: 1 },
  hakim: { id: '0DihkedLJYKoWg7H1u4d', name: 'Ergun Kalbak', steady: 0.6, speed: 0.97 },
  kahveci: { id: 'QAABwpMjK3YR9pYW5FDO', name: 'Recep Sağlık', steady: 0.5, speed: 1 },
  kalfa: { id: '8ng6vvUHRpznlJL92xmU', name: 'Selim', steady: 0.35, speed: 1 },
  usta: { id: '0mW2NzhwPkJ7cWxShgXf', name: 'Muzaffer', steady: 0.6, speed: 0.97 },
  ocakci: { id: 'AzN26CGrUucP91YewyFV', name: 'Murat Emre', steady: 0.4, speed: 1 },
  garson: { id: 'oPC5I9GKjMReiaM29gjY', name: 'Gökçe Deniz', steady: 0.3, speed: 1.05 },
  dayi: { id: 'TqNc7APmsiuh2GbDHtCn', name: 'murat ekim', steady: 0.4, speed: 1 },
};
const CAT = { id: 'sound-effect', name: 'ses efekti' };

const API = 'https://api.elevenlabs.io/v1';
const RATE = 44_100;
/** Loudness of every file, and the highest peak. */
const LUFS = -18;
const PEAK_DB = -2;
/** Raise it when the processing changes in a way that needs new recordings. */
const RECIPE = 1;
const AT_ONCE = 3;

const { values: opt } = parseArgs({
  options: {
    dry: { type: 'boolean', default: false }, force: { type: 'boolean', default: false },
    only: { type: 'string' }, lines: { type: 'string' }, out: { type: 'string' }, model: { type: 'string', default: 'eleven_v4' }, max: { type: 'string', default: '20000' },
  },
});
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(opt.out ?? join(root, 'client/public/ses'));
const manifestFile = join(out, 'manifest.json');
/** By line key: what was said, by whom, how long it is, and a mark that changes when it has to be recorded again. */
const manifest = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, 'utf8')) : {};
const pick = (list) => list?.split(',').map((x) => x.trim()).filter(Boolean);
const [people, wanted] = [pick(opt.only), pick(opt.lines)];

const every = CAST.flatMap((who) => who.lines.map((line) => {
  const voice = line.sound ? CAT : VOICES[who.id];
  const model = line.sound ? CAT.id : opt.model;
  const mark = createHash('sha256').update(JSON.stringify([RECIPE, line.sound ?? line.text, voice, model])).digest('hex').slice(0, 12);
  return { key: `${who.id}/${line.id}`, who: who.id, line, voice, model, mark };
}));
const jobs = every.filter((j) => (!people || people.includes(j.who)) && (!wanted || wanted.includes(j.line.id))
  && (opt.force || manifest[j.key]?.mark !== j.mark || !existsSync(join(out, `${j.key}.mp3`))));

const spoken = jobs.filter((j) => !j.line.sound);
const characters = spoken.reduce((n, j) => n + j.line.text.length, 0);
console.log(`${jobs.length} of ${every.length} lines to record: ${characters} characters of speech and ${jobs.length - spoken.length} cat sounds`);
if (opt.dry || !jobs.length) process.exit(0);

const key = process.env.ELEVENLABS_API_KEY;
if (!key) throw new Error('ELEVENLABS_API_KEY is not set');
const work = mkdtempSync(join(tmpdir(), 'ses-'));
let used = 0;

async function ask(path, body) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${API}${path}`, {
      method: 'POST', headers: { 'xi-api-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000),
    }).catch((e) => ({ ok: false, status: 0, text: async () => e.message, headers: new Headers() }));
    if (res.ok) {
      used += Number(res.headers.get('character-cost') ?? 0);
      return Buffer.from(await res.arrayBuffer());
    }
    const again = res.status === 0 || res.status === 429 || res.status >= 500;
    if (!again || attempt === 5) throw new Error(`${path.replace(/\?.*/, '')}: ${res.status} ${(await res.text()).slice(0, 300)}`);
    await new Promise((done) => setTimeout(done, 1_500 * attempt));
  }
}

const speak = ({ line, voice, model }) => ask(`/text-to-speech/${voice.id}?output_format=pcm_${RATE}`, {
  text: line.text, model_id: model, language_code: 'tr',
  // The third generation only knows three steps.
  voice_settings: { stability: model.startsWith('eleven_v3') ? (voice.steady < 0.45 ? 0 : 0.5) : voice.steady, similarity_boost: 0.8, speed: voice.speed },
});
// As MP3, because sounds come in stereo and raw samples would not say so.
const meow = ({ line }) => ask(`/sound-generation?output_format=mp3_44100_192`, { text: line.sound, duration_seconds: 2, prompt_influence: 0.6 });

function ffmpeg(...args) {
  const run = spawnSync('ffmpeg', ['-hide_banner', '-nostdin', '-y', ...args], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (run.status !== 0) throw new Error(`ffmpeg: ${(run.error?.message ?? run.stderr).slice(-400)}`);
  return run.stderr;
}
/** Silence off both ends, everything equally loud, small mono MP3. Returns the length in ms. */
function finish(raw, file, name, speech) {
  const [source, cut] = [join(work, `${name}.${speech ? 'pcm' : 'mp3'}`), join(work, `${name}.wav`)];
  writeFileSync(source, raw);
  const input = [...(speech ? ['-f', 's16le', '-ar', String(RATE), '-ac', '1'] : []), '-i', source];
  // Padded for the measurement only: the shortest words would otherwise give none.
  const loudness = (...from) => {
    const loud = Number(/Integrated loudness:\s+I:\s+(-?[\d.]+)/.exec(ffmpeg(...from, '-af', 'apad=whole_dur=1,ebur128', '-f', 'null', '-'))?.[1]);
    if (!Number.isFinite(loud) || loud < -60) throw new Error(`${name}: nothing to be heard`);
    return loud;
  };
  // Measured against how loud the voice is: some come so quiet that a fixed threshold would cut their last syllable.
  const floor = (loudness(...input) - 28).toFixed(1);
  const trim = (rest) => `silenceremove=start_periods=1:start_threshold=${floor}dB:start_silence=${rest},areverse`;
  ffmpeg(...input, '-ac', '1', '-af', `highpass=f=60,${trim(0.03)},${trim(0.08)}`, cut);
  const loud = loudness('-i', cut);
  mkdirSync(dirname(file), { recursive: true });
  const done = join(work, `${name}.mp3`);
  ffmpeg('-i', cut, '-af', `volume=${(LUFS - loud).toFixed(2)}dB,alimiter=limit=${(10 ** (PEAK_DB / 20)).toFixed(3)}:level=false:attack=2:release=40,afade=t=in:d=0.008,areverse,afade=t=in:d=0.03,areverse`,
    '-ac', '1', '-ar', String(RATE), '-c:a', 'libmp3lame', '-b:a', '64k', '-map_metadata', '-1', done);
  const length = Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', done], { encoding: 'utf8' }).stdout);
  rmSync(file, { force: true });
  try { renameSync(done, file); } catch { writeFileSync(file, readFileSync(done)); }
  return Math.round(length * 1_000);
}
function keep() {
  mkdirSync(out, { recursive: true });
  // Only what the cast still says, in its order, so that a change shows as one line.
  const known = every.filter((j) => manifest[j.key]).map((j) => `${JSON.stringify(j.key)}: ${JSON.stringify(manifest[j.key])}`);
  writeFileSync(manifestFile, `{\n${known.join(',\n')}\n}\n`);
}

const failed = [];
const queue = [...jobs];
async function worker() {
  for (let job = queue.shift(); job; job = queue.shift()) {
    if (used + job.line.text.length > Number(opt.max)) {
      failed.push(job.key);
      continue;
    }
    try {
      const raw = await (job.line.sound ? meow(job) : speak(job));
      const ms = finish(raw, join(out, `${job.key}.mp3`), job.key.replace('/', '-'), !job.line.sound);
      manifest[job.key] = { text: job.line.text, voice: job.voice.name, model: job.model, ms, mark: job.mark };
      keep();
      console.log(`${job.key}  ${(ms / 1_000).toFixed(1)} s  ${job.line.text}`);
    } catch (e) {
      failed.push(job.key);
      console.error(`${job.key}: ${e.message}`);
    }
  }
}
await Promise.all(Array.from({ length: AT_ONCE }, worker));
rmSync(work, { recursive: true, force: true });
console.log(`${jobs.length - failed.length} recorded, ${used} characters charged${failed.length ? `, failed: ${failed.join(' ')}` : ''}`);
if (failed.length) process.exitCode = 1;
