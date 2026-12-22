import { chanceFor, mateFor } from './maths';
import { forkBy, netOf, quiet, targets, type Man, type Net, type Outcome, type Tactic } from './motifs';
import { other, sq, uciOf, type Piece, type Played, type Pos } from './pos';
import * as tr from './tr';
import type { Color, EngineLine, PieceType, Square, Uci } from './types';

/**
 * How the coach speaks. Moves are written as [[Nxe5]] and drawn with piece figurines by the screen.
 * Every sentence keeps the list of men it names and the position they stand in; the tests check each one.
 */

export interface Claim { square: Square; piece: Piece; pos: Pos }
export interface Say { text: string; claims: Claim[] }
export interface DemoStep { uci: Uci; san: string; fen: string; caption: string }
export interface Demo { startFen: string; steps: DemoStep[]; /** Where the line has led. */ end: string }

export const mv = (san: string) => `[[${san}]]`;
export const sanOf = (s: Played) => mv(s.before.san(s.move));
export const castles = (s: Played) => s.move.piece.t === 'k' && Math.abs(s.move.to - s.move.from) === 2;

/** Speaks to one of the two players: that side is "sen", the other one "rakip". */
export class Voice {
  private claims: Claim[] = [];
  constructor(readonly reader: Color) {}
  mine(c: Color): boolean { return c === this.reader; }
  /** "e5'teki atını" (the reader's) or "rakibin e5'teki atını"; `plain`: "e5'teki atı". */
  at(pos: Pos, m: Man, c: tr.Case, plain = false): string {
    this.claims.push({ square: sq(m.s), piece: m.piece, pos });
    const place = tr.onWhich(sq(m.s));
    if (plain) return `${place} ${tr.piece(m.piece.t, c)}`;
    const mine = this.mine(m.piece.c);
    return `${mine ? '' : 'rakibin '}${place} ${tr.piece(m.piece.t, c, mine ? 'yours' : 'theirs')}`;
  }
  own(p: Piece, c: tr.Case): string { return this.mine(p.c) ? tr.piece(p.t, c, 'yours') : `rakibin ${tr.piece(p.t, c, 'theirs')}`; }
  /** The king is named without its square. */
  man(pos: Pos, m: Man, c: tr.Case): string { return m.piece.t === 'k' ? this.own(m.piece, c) : this.at(pos, m, c); }
  say(text: string): Say {
    const claims = this.claims;
    this.claims = [];
    return { text: tr.cap(text.trim()), claims };
  }
}

// ---- pieces won and lost ----

function pieces(ts: readonly PieceType[], c: tr.Case, whose: tr.Whose, article: boolean): string {
  return tr.list((['q', 'r', 'b', 'n', 'p'] as const).flatMap((t) => {
    const n = ts.filter((x) => x === t).length;
    if (!n) return [];
    const word = tr.piece(t, c, whose);
    return [n > 1 ? `${tr.count(n)} ${word}` : article || t === 'p' ? `bir ${word}` : word];
  }));
}
/** "bir piyon karşılığında atını"; `net` is seen from the side that loses. */
export function losing(net: Net, mine: boolean): string {
  const swap = net.won.length ? `${pieces(net.won, 'nom', 'bare', true)} karşılığında ` : '';
  return `${swap}${pieces(net.lost, 'acc', mine ? 'yours' : 'theirs', false)}`;
}
/** "bir piyon karşılığında bir at" */
export function winning(net: Net): string {
  const swap = net.lost.length ? `${pieces(net.lost, 'nom', 'bare', true)} karşılığında ` : '';
  return `${swap}${pieces(net.won, 'nom', 'bare', true)}`;
}

// ---- a tactic in words ----

/** It will come, it was there but was not played, or it is on the board now. */
export type Tense = 'will' | 'would' | 'now';
export function tell(v: Voice, t: Tactic, steps: readonly Played[], tense: Tense): { head: string; text: string } {
  const key = steps[t.key]!, fall = steps[t.falls]!;
  const you = v.mine(key.move.piece.c);
  const w = (will: string, would: string, now = will) => (tense === 'will' ? will : tense === 'would' ? would : now);
  const lead = t.key > 2 ? `${sanOf(steps[0]!)} ile başlayan yolda ${sanOf(key)}` : t.key > 0 ? `önce ${sanOf(steps[0]!)}, ardından ${sanOf(key)}` : sanOf(key);
  const falls = w('düşer', 'düşerdi');
  const hits = w('saldırır', 'saldırırdı', 'saldırıyor');
  const name = tr.cap(tr.piece(t.prey.piece.t));
  const cell = tr.the(sq(t.prey.s));
  const prey = (c: tr.Case) => v.man(key.after, t.prey, c);
  const plain = (c: tr.Case) => v.at(key.after, t.prey, c, true);
  switch (t.kind) {
    case 'fork': {
      // One "rakibin" is enough for both.
      const both = [v.man(key.after, t.second!, 'dat'), prey('dat')];
      const same = both.every((x) => x.startsWith('rakibin '));
      return {
        head: `${tr.cap(tr.piece(t.by.piece.t))} çatalı`,
        text: `${lead} ${same ? 'rakibin ' : ''}hem ${both.map((x) => (same ? x.slice(8) : x)).join(' hem ')} ${hits}; ikisi birden ${w('kurtulamaz', 'kurtulamazdı')}.`,
      };
    }
    case 'pin':
      return {
        head: 'Açmaz',
        text: t.second!.piece.t === 'k'
          ? `${lead} ${prey('acc')} şaha ${w('bağlar', 'bağlardı', 'bağlıyor')}; o hattan ${w('çıkamaz ve düşer', 'çıkamaz ve düşerdi')}.`
          : `${lead} ${prey('acc')} arkasındaki ${tr.piece(t.second!.piece.t, 'dat')} ${w('bağlar', 'bağlardı', 'bağlıyor')}: kaçarsa ${tr.piece(t.second!.piece.t)} ${w('gider', 'giderdi')}.`,
      };
    case 'skewer':
      return { head: 'Şiş', text: `${lead} ${v.man(key.after, t.second!, 'dat')} ${hits}; o çekilince arkasındaki ${plain('nom')} ${falls}.` };
    case 'discovered':
      if (t.check === 'double') return { head: 'Çifte şah', text: `${lead} ile iki taş birden şah ${w('çeker', 'çekerdi', 'çekiyor')}; ardından ${prey('nom')} ${falls}.` };
      if (t.check) return { head: 'Açarak şah', text: `${lead} oynanınca ${v.at(key.after, t.by, 'nom', true)} şah ${w('çeker', 'çekerdi', 'çekiyor')}; ardından ${prey('nom')} ${falls}.` };
      return { head: 'Açarak saldırı', text: `${lead} ile ${tr.piece(key.move.piece.t)} yoldan ${w('çekilir', 'çekilirdi', 'çekiliyor')}, ${v.at(key.after, t.by, 'nom', true)} de ${prey('dat')} ${hits}.` };
    case 'trapped':
      return { head: `${name} kapana kısıldı`, text: `${lead} ${prey('dat')} ${hits}; onun güvenli kaçış karesi ${w('yok', 'yoktu')}.` };
    case 'guardTaken':
      return { head: 'Koruyan taş gidiyor', text: `${lead} ${v.at(key.before, t.guard!, 'acc')} ${w('alır', 'alırdı', 'alıyor')}. ${tr.cap(cell)} koruyan oydu; ardından ${plain('nom')} ${falls}.` };
    case 'guardLured':
      return { head: 'Koruyan taş çekiliyor', text: `${lead} ${v.at(key.after, t.guard!, 'acc')} yerinden ${w('oynatır', 'oynatırdı', 'oynatıyor')}. ${tr.cap(cell)} koruyan oydu; ardından ${plain('nom')} ${falls}.` };
    case 'take': {
      const it = (c: tr.Case) => v.at(fall.before, t.prey, c);
      if (t.key > 0) return { head: `${name} düşüyor`, text: `${sanOf(steps[0]!)} ile başlayan yolda ${sanOf(key)} ${it('acc')} ${w('alır', 'alırdı')}.` };
      const takes = you ? w('alırsın', 'alabilirdin', 'alıyorsun') : w('alır', 'alabilirdi', 'alıyor');
      if (t.why === 'free') return { head: `Korumasız ${tr.piece(t.prey.piece.t)}`, text: `${lead} ile ${it('acc')} bedavaya ${takes}.` };
      if (t.why === 'pinnedGuard') return { head: 'Koruyan taş açmazda', text: `${lead} ile ${it('acc')} ${takes}; ${v.at(key.after, t.guard!, 'nom')} şahına bağlı olduğu için geri ${w('alamaz', 'alamazdı', 'alamıyor')}.` };
      if (t.why === 'cheaper') return { head: `${name} hedefte`, text: `${lead} ile ${it('acc')} ${takes}; karşılığında en fazla bir ${tr.piece(t.by.piece.t)} ${w('gider', 'giderdi')}.` };
      return { head: `${name} yeterince korunmuyor`, text: `${lead} ile ${it('acc')} ${takes}; ${cell} koruyanlar ${w('yetmez', 'yetmezdi', 'yetmiyor')}.` };
    }
  }
}

// ---- lines to play through ----

/** 0 lost … 3 level … 6 won */
export const standing = (w: number): number => (w >= 92 ? 6 : w >= 72 ? 5 : w >= 58 ? 4 : w > 42 ? 3 : w > 28 ? 2 : w > 8 ? 1 : 0);
/** How a side stands, as [the opponent, you]. */
export const NOW: readonly (readonly [string, string])[] = [
  ['rakip kaybediyor', 'kaybediyorsun'], ['rakip zor durumda', 'zor durumdasın'], ['rakip biraz geride', 'biraz geridesin'], ['konum dengede', 'konum dengede'],
  ['rakip biraz önde', 'biraz öndesin'], ['rakip açık üstün', 'açık üstünsün'], ['rakip kazanıyor', 'kazanıyorsun'],
];
export const THEN: readonly (readonly [string, string])[] = [
  ['rakip kaybediyordu', 'kaybediyordun'], ['rakip zor durumdaydı', 'zor durumdaydın'], ['rakip biraz gerideydi', 'biraz gerideydin'], ['konum dengedeydi', 'konum dengedeydi'],
  ['rakip biraz öndeydi', 'biraz öndeydin'], ['rakip açık üstündü', 'açık üstündün'], ['rakip kazanıyordu', 'kazanıyordun'],
];

export function caption(v: Voice, step: Played, prev: Played | undefined): string {
  const { move, before, after } = step;
  const you = v.mine(move.piece.c);
  const y = (theirs: string, yours: string) => (you ? yours : theirs);
  const who = y('rakip ', '');
  const to = sq(move.to);
  const line = (s: string) => `${tr.cap(s)}.`;
  if (after.mated()) return 'Şah mat.';
  const check = after.checked() ? ` ve şah ${y('çeker', 'çekersin')}` : '';
  if (move.promo) return line(`${who}piyonu ${tr.piece(move.promo)} ${y('yapar', 'yaparsın')}${check}`);
  if (move.captured) {
    const back = prev?.move.captured && prev.move.to === move.to;
    return line(back
      ? `${who}${tr.on(to)} geri ${y('alır', 'alırsın')}${check}`
      : `${who}${tr.onWhich(sq(move.capturedAt!))} ${tr.piece(move.captured.t, 'acc')} ${y('alır', 'alırsın')}${check}`);
  }
  const fork = forkBy(after, move.to);
  if (fork) return line(`${who}hem ${tr.piece(fork.prey[0]!.piece.t, 'dat')} hem ${tr.piece(fork.prey[1]!.piece.t, 'dat')} ${y('saldırır', 'saldırırsın')}: çatal`);
  if (castles(step)) return line(`${who}rok ${y('yapar', 'yaparsın')}${check}`);
  if (before.checked()) return move.piece.t === 'k' ? line(`${y('rakibin şahı', 'şahın')} ${tr.to(to)} kaçar`) : line(`${who}şahı ${tr.piece(move.piece.t, 'ins')} ${y('kapatır', 'kapatırsın')}`);
  if (check) return line(move.piece.t === 'p' ? `${who}piyonla şah ${y('çeker', 'çekersin')}` : `${who}${tr.on(to)} şah ${y('çeker', 'çekersin')}`);
  const aim = targets(after, move.to)[0];
  if (aim) return line(`${who}${tr.piece(move.piece.t, 'ins')} ${tr.onWhich(sq(aim.s))} ${tr.piece(aim.piece.t, 'dat')} ${y('saldırır', 'saldırırsın')}`);
  return line(`${who}${tr.piece(move.piece.t, 'acc')} ${tr.to(to)} ${move.piece.t === 'p' ? y('sürer', 'sürersin') : y('oynar', 'oynarsın')}`);
}

/** The line up to the point where it has made its point, seen from `side`. */
export function demo(v: Voice, start: Pos, steps: readonly Played[], side: Color, line: EngineLine | undefined, result: Outcome | null): Demo | undefined {
  if (!steps.length) return undefined;
  const mated = steps.at(-1)!.after.mated();
  const need = result?.net.value ? result.plies : 0;
  const shown = mated ? steps : steps.slice(0, Math.max(need, Math.min(steps.length, 5)));
  const mine = v.mine(side);
  const w = line ? chanceFor(line.score, side) : 50;
  const mate = line ? mateFor(line.score, side) : null;
  let end = '';
  if (!mated && mate !== null) end = mine === mate > 0 ? 'Buradan sonrası mat.' : 'Buradan sonrası mat; kaçışın yok.';
  else if (!mated) {
    const calm = quiet(shown.at(-1)!.after, steps[shown.length]?.move);
    // Told from the reader's side: "you lost a rook" says more than "the opponent won a rook".
    const reader = mine ? side : other(side);
    const net = calm ? netOf(start, shown.at(-1)!.after, reader) : undefined;
    const now = NOW[standing(mine ? w : 100 - w)]![1];
    if (net && net.value >= 1) end = `Sonuç: ${winning(net)} kazandın; ${now}.`;
    else if (net && net.value <= -1) end = `Sonuç: ${losing(net, true)} kaybettin; ${now}.`;
    else end = `Sonuç: ${now}.`;
  }
  return {
    startFen: start.fen(), end,
    steps: shown.map((s, i): DemoStep => ({ uci: uciOf(s.move), san: s.before.san(s.move), fen: s.after.fen(), caption: caption(v, s, shown[i - 1]) })),
  };
}
