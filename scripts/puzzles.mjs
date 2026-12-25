/**
 * Chooses the puzzles of the site from the Lichess puzzle database (CC0, https://database.lichess.org/#puzzles):
 *
 *   node scripts/puzzles.mjs path/to/lichess_db_puzzle.csv.zst
 *
 * and writes the daily ones and those of the level test to shared/classic/school/data/, the pool to
 * client/src/classic/puzzle/pool/, one file per theme. The same file gives the same choice again. A newer one, or
 * other numbers below, change the puzzles of days gone by as well, and with them what people have solved: not any more once the site has them.
 */
import { closeSync, mkdirSync, openSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { zstdDecompressSync } from 'node:zlib';
import { Chess } from 'chess.js';
import { eloOf, THEMES, writePuzzle } from '../shared/classic/school/puzzle.ts';

const SEED = 20261225;
const source = process.argv[2];
if (!source) { console.error('Usage: node scripts/puzzles.mjs path/to/lichess_db_puzzle.csv.zst'); process.exit(1); }

// ---- what is wanted ----

/** The classes by Elo, and which themes their exams and lessons ask for most. */
const EDGES = [100, 400, 700, 950, 1200, 1450, 1700, 2000, 2300];
const WANTED = [
  ['mateIn1', 'hangingPiece'],
  ['hangingPiece', 'mateIn1', 'fork'],
  ['fork', 'pin', 'skewer', 'backRankMate', 'mateIn1'],
  ['discoveredAttack', 'capturingDefender', 'mateIn2', 'fork', 'pin'],
  ['deflection', 'attraction', 'mateIn2', 'discoveredAttack', 'rookEndgame'],
  ['intermezzo', 'sacrifice', 'mateIn3', 'defensiveMove', 'kingsideAttack'],
  ['interference', 'quietMove', 'defensiveMove', 'pawnEndgame', 'queenEndgame'],
  ['zugzwang', 'quietMove', 'rookEndgame', 'sacrifice', 'mateIn3'],
];
const USUAL = 13, MORE = 70;
/** Lichess rating by day, Monday first. */
const WEEKDAYS = [1000, 1150, 1300, 1450, 1600, 1800, 2000];
const NEAR = 60, WEEKS = 420, FIRST_WEEKDAY = 2; // 2025-01-01 is a Wednesday
const TEST = { from: 400, to: 2600, step: 100, each: 14 };

// ---- what a puzzle is about ----

const OURS = new Set(THEMES);
const MAPPED = { discoveredCheck: 'discoveredAttack', underPromotion: 'promotion' };
const MATES = new Set(['mateIn1', 'mateIn2', 'mateIn3']);
const ENDINGS = new Set(THEMES.filter((t) => t.endsWith('Endgame')));
/** True of many puzzles, the point of few. */
const SETTING = new Set([...ENDINGS, 'kingsideAttack', 'exposedKing']);
/** The most telling name first. */
const TELLING = [
  'smotheredMate', 'backRankMate', 'mateIn1', 'zugzwang', 'interference', 'intermezzo', 'trappedPiece', 'capturingDefender', 'skewer', 'doubleCheck', 'clearance', 'deflection', 'attraction',
  'discoveredAttack', 'promotion', 'fork', 'pin', 'mateIn2', 'mateIn3', 'sacrifice', 'quietMove', 'defensiveMove', 'hangingPiece',
  'pawnEndgame', 'queenEndgame', 'rookEndgame', 'bishopEndgame', 'knightEndgame', 'kingsideAttack', 'exposedKing',
];
/** Go together by nature. */
const KIN = new Set(['sacrifice+attraction', 'sacrifice+deflection', 'sacrifice+clearance', 'sacrifice+mateIn2', 'sacrifice+mateIn3', 'discoveredAttack+doubleCheck', 'sacrifice+smotheredMate', 'sacrifice+kingsideAttack']);
const kin = (a, b) => KIN.has(`${a}+${b}`) || KIN.has(`${b}+${a}`) || (MATES.has(a) && /backRank|smothered|kingside/.test(b)) || (MATES.has(b) && /backRank|smothered|kingside/.test(a));

/** How far a puzzle is from being about `theme` alone, and from a sensible length for its strength. */
function cost(p, theme) {
  let n = 0;
  for (const t of p.themes) if (t !== theme) n += SETTING.has(t) ? 0.5 : kin(t, theme) ? 0.5 : ENDINGS.has(theme) ? 1 : 2;
  const usual = p.elo < 1100 ? 2 : p.elo < 1500 ? 3 : p.elo < 1900 ? 4 : 5;
  return n + Math.max(0, p.length - usual) * 1.5;
}

/** Order by chance, the same in every run. */
function chance(id) {
  let h = SEED ^ 0x9e3779b9;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Keeps the best few candidates for one place. */
class Bucket {
  constructor(keep) { this.keep = keep; this.list = []; this.seen = 0; }
  add(p, price) { this.seen++; this.list.push({ p, price }); if (this.list.length > this.keep * 3) this.trim(); }
  trim() { this.list.sort((a, b) => a.price - b.price || a.p.chance - b.p.chance || (a.p.id < b.p.id ? -1 : 1)); this.list.length = Math.min(this.list.length, this.keep); }
}
const buckets = new Map();
const bucket = (name, keep) => { let b = buckets.get(name); if (!b) buckets.set(name, b = new Bucket(keep)); return b; };
const quota = (theme, grade) => (WANTED[grade].includes(theme) ? MORE : USUAL);

function consider(row, at) {
  if (Number(row[at.Popularity]) < 90 || Number(row[at.NbPlays]) < 1000 || Number(row[at.RatingDeviation]) > 90) return false;
  const tags = row[at.Themes].split(' ');
  const themes = [...new Set(tags.map((t) => MAPPED[t] ?? t))].filter((t) => OURS.has(t));
  if (!themes.length) return false;
  const moves = row[at.Moves].split(' ');
  const p = {
    id: row[at.PuzzleId], fen: row[at.FEN], moves, rating: Number(row[at.Rating]), themes, length: moves.length / 2,
    game: /lichess\.org\/(\w{8})/.exec(row[at.GameUrl])?.[1] ?? row[at.PuzzleId],
  };
  if (!Number.isInteger(p.length) || p.length > 7) return false;
  p.elo = eloOf(p.rating);
  p.chance = chance(p.id);
  const main = TELLING.find((t) => themes.includes(t));

  const grade = EDGES.findIndex((e, i) => p.elo >= e && p.elo < EDGES[i + 1]);
  if (grade >= 0) for (const t of themes) bucket(`pool ${t} ${grade}`, quota(t, grade) * 8).add(p, cost(p, t));

  if (p.length <= (p.rating < 2200 ? 3 : 4) && p.rating >= TEST.from && p.rating < TEST.to) {
    bucket(`test ${Math.floor((p.rating - TEST.from) / TEST.step)} ${main}`, 24).add(p, cost(p, main));
  }
  const day = WEEKDAYS.findIndex((r) => Math.abs(r - p.rating) <= NEAR);
  if (day >= 0 && Number(row[at.Popularity]) >= 94 && Number(row[at.NbPlays]) >= 3000 && p.length >= 2 && p.length <= (day < 5 ? 4 : 5)) {
    bucket(`day ${day} ${main}`, 220).add(p, Math.floor(cost(p, main) / 2));
  }
  return true;
}

// ---- reading ----

/** The file is a row of frames, each announced by a small one that tells its size (pzstd). */
function* textOf(path) {
  const file = openSync(path, 'r'), size = statSync(path).size, head = Buffer.alloc(12);
  for (let at = 0; at < size;) {
    readSync(file, head, 0, 12, at);
    const announced = head.readUInt32LE(0) === 0x184d2a50 && head.readUInt32LE(4) === 4;
    const from = announced ? at + 12 : at, length = announced ? head.readUInt32LE(8) : size - at;
    if (from + length > size) throw new Error('The file is not complete.');
    const frame = Buffer.alloc(length);
    readSync(file, frame, 0, length, from);
    yield zstdDecompressSync(frame);
    at = from + length;
  }
  closeSync(file);
}

let read = 0, fit = 0, at = null, rest = Buffer.alloc(0);
for (const part of textOf(source)) {
  // Cut at the last line end, in bytes, so no letter is torn apart.
  const all = Buffer.concat([rest, part]), end = all.lastIndexOf(10) + 1;
  rest = all.subarray(end);
  for (let i = 0; i < end;) {
    const stop = all.indexOf(10, i);
    // Every line is a string of its own: a slice of the whole text would keep all of it in memory.
    const row = all.toString('utf8', i, stop).split(',');
    i = stop + 1;
    if (!at) { at = Object.fromEntries(row.map((name, n) => [name.trim(), n])); continue; }
    read++;
    if (consider(row, at)) fit++;
  }
}
for (const b of buckets.values()) b.trim();
console.log(`${read} puzzles read, ${fit} good enough.`);

// ---- choosing ----

const used = new Set();
const place = (fen) => fen.split(' ').slice(0, 4).join(' ');
/** Takes a puzzle unless its position or its game is there already, or it is not what it says. */
function take(p, main) {
  if (used.has(p.id) || used.has(p.game)) return null;
  const chess = new Chess(p.fen), keys = [place(p.fen)];
  try {
    p.moves.forEach((m, i) => { chess.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }); if (!i) keys.push(place(chess.fen())); });
  } catch { return null; }
  const mate = p.themes.find((t) => MATES.has(t));
  if (mate && (!chess.isCheckmate() || p.length !== Number(mate.at(-1)))) return null;
  if (keys.some((k) => used.has(k))) return null;
  for (const k of [p.id, p.game, ...keys]) used.add(k);
  return { ...p, themes: [main, ...TELLING.filter((t) => t !== main && p.themes.includes(t))] };
}
/** Once around the themes, one each, until there are enough. What stands together shares one turn. */
function around(name, count, turns) {
  const of = (t) => (buckets.get(`${name} ${t}`)?.list ?? []).map(({ p }) => ({ p, t }));
  const lists = turns.map((themes) => {
    const all = themes.map(of), list = [];
    for (let i = 0; all.some((l) => i < l.length); i++) for (const l of all) if (l[i]) list.push(l[i]);
    return list;
  });
  const out = [];
  while (out.length < count && lists.some((l) => l.length)) {
    for (const list of lists) {
      let got = null;
      while (!got && list.length && out.length < count) { const { p, t } = list.shift(); got = take(p, t); }
      if (got) out.push(got);
    }
  }
  return out;
}

const test = [];
for (let i = 0; i < (TEST.to - TEST.from) / TEST.step; i++) test.push(...around(`test ${i}`, TEST.each, TELLING.map((t) => [t])));

const pool = new Map(THEMES.map((t) => [t, []]));
for (const [name, b] of [...buckets].filter(([n]) => n.startsWith('pool ')).sort((x, y) => x[1].seen - y[1].seen || (x[0] < y[0] ? -1 : 1))) {
  const [, theme, grade] = name.split(' ');
  let left = quota(theme, Number(grade));
  for (const { p } of b.list) { if (!left) break; const got = take(p, theme); if (got) { pool.get(theme).push(got); left--; } }
}

/** What makes a good minute in the morning: endgames share one turn, mates and sacrifices come twice. */
const ENDING = [...ENDINGS];
const MORNING = [...TELLING.filter((t) => !SETTING.has(t) && t !== 'mateIn1').map((t) => [t]), ENDING, ['kingsideAttack', 'exposedKing'], ['mateIn2'], ['mateIn3'], ['sacrifice']];
const byDay = WEEKDAYS.map((_, i) => around(`day ${i}`, WEEKS, MORNING).sort((a, b) => a.chance - b.chance));
const daily = [];
for (let i = 0; i < WEEKS * 7; i++) {
  const list = byDay[(i + FIRST_WEEKDAY) % 7], before = daily.slice(-3).map((p) => p.themes[0]);
  // The theme with the most still to come goes first, or the last weeks would be all alike.
  const left = new Map();
  for (const p of list) left.set(p.themes[0], (left.get(p.themes[0]) ?? 0) + 1);
  const weight = (p) => (before.includes(p.themes[0]) ? 0 : left.get(p.themes[0]));
  const most = Math.max(...list.map(weight));
  daily.push(...list.splice(list.findIndex((p) => weight(p) === most || (weight(p) && weight(p) >= most - 1)), 1));
}

// ---- writing ----

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const lines = (list) => list.map(writePuzzle).join('\n');
const data = here('../shared/classic/school/data/'), files = here('../client/src/classic/puzzle/pool/');
mkdirSync(data, { recursive: true });
rmSync(files, { recursive: true, force: true });
mkdirSync(files, { recursive: true });
const module = (name, text, list) => `// Made by scripts/puzzles.mjs from the Lichess puzzle database (CC0). ${text}\nexport const ${name} = \`\n${lines(list)}\n\`;\n`;
writeFileSync(`${data}daily.ts`, module('DAILY', 'One line per day, from the first day on.', daily));
writeFileSync(`${data}placement.ts`, module('PLACEMENT', 'From easy to hard.', test.sort((a, b) => a.rating - b.rating)));
for (const [theme, list] of pool) {
  const text = `${lines(list.sort((a, b) => a.rating - b.rating))}\n`;
  writeFileSync(`${files}${theme}.txt`, text);
  const counts = EDGES.slice(1).map((e, i) => list.filter((p) => p.elo >= EDGES[i] && p.elo < e).length);
  console.log(`${theme.padEnd(18)} ${String(list.length).padStart(4)}  ${counts.map((n) => String(n).padStart(3)).join(' ')}  ${(text.length / 1000).toFixed(1)} kB`);
}
console.log(`pool ${[...pool.values()].reduce((n, l) => n + l.length, 0)}, level test ${test.length}, daily ${daily.length}`);
