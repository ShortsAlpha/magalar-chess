import { chanceFor, clamp, cpFor, mateFor } from './maths';
import { causeOf, forkBy, loose, matePattern, netOf, offer, outcome, tacticIn, targets, type Man, type Net, type Tactic } from './motifs';
import { afterCheck, letCatch, nearlyQueen, outrun, plainFact, type Reason, reasonFor, rimKnight, strayed, wentHome } from './reasons';
import { between, fileOf, other, type Piece, type Played, Pos, rankOf, slides, sq, uciOf, VALUE, walk } from './pos';
import { chanceAt, colorOf, replay } from './review';
import * as tr from './tr';
import type { Color, EngineLine, Motif, MoveClass, PlyReview, Review, Uci } from './types';
import { castles, demo, losing, mv, NOW, sanOf, standing, tell, THEN, Voice, winning, type Demo, type Say } from './voice';

export type { Claim, Demo, DemoStep, Say } from './voice';

/** The coach: what a move did, what it costs, what was better and what to look for next time. Only facts proven in motifs.ts. */
export interface Coach {
  cls: MoveClass;
  /** Two to four words: what this move was about. */
  head: string;
  body: Say[];
  /** What it costs, in pieces. */
  cost?: Say;
  /** The better move and why. */
  better?: Say & { uci: Uci; san: string };
  /** What to look for next time; only for the reader's own mistakes. */
  lesson?: string;
  /** The refutation, or for good moves the idea. */
  why?: Demo;
  /** The better line. */
  best?: Demo;
  motif?: Motif;
  /** The material behind `cost`, seen from the mover. */
  net?: Net;
}

const NAMES: Record<MoveClass, string> = {
  brilliant: 'Muhteşem', great: 'Çok iyi', best: 'En iyi', excellent: 'Güzel', good: 'İyi', book: 'Kitap',
  inaccuracy: 'Küçük hata', mistake: 'Hata', miss: 'Kaçan fırsat', blunder: 'Ağır hata', forced: 'Zorunlu',
};
export const className = (c: MoveClass): string => NAMES[c];
export const isError = (c: MoveClass): boolean => c === 'inaccuracy' || c === 'mistake' || c === 'miss' || c === 'blunder';

const LESSONS: Partial<Record<Motif, string>> = {
  hanging: 'Taşı bırakmadan önce o kareye kimlerin baktığını say.',
  ignored: 'Kendi planından önce sor: rakip son hamlesiyle neye saldırdı?',
  guard: 'Bir taşı oynatmadan önce sor: şu an neyi koruyor?',
  opened: 'Taşını çekerken arkasında açılan hatta bak.',
  trade: 'Alışverişe girmeden önce iki tarafın alacaklarını sırayla say.',
  fork: 'Rakibin bir hamlede varabileceği karelere bak: oradan iki taşına birden vurabiliyor mu?',
  pin: 'Şahınla aynı hatta duran taş her an açmaza düşebilir.',
  skewer: 'Şahının ve vezirinin arkasında korumasız taş bırakma.',
  discovered: 'Rakibin iki taşı aynı hattaysa, öndeki çekilince ne olacağına bak.',
  trapped: 'Taşını ileri sürmeden önce dönüş yolunu bul.',
  overload: 'Tek koruyucuya güvenme: o taş alınırsa ya da çekilirse ne olur, ona bak.',
  mate: 'Her hamlede önce sor: rakip hangi şahları çekebilir?',
  backRank: 'Rok yaptıktan sonra şahına bir kaçış karesi aç.',
  missedMate: 'Rakip şah sıkışmışsa önce bütün şahları tek tek dene.',
  missedWin: 'Hamleni seçmeden önce şahlara, alışlara ve tehditlere sırayla bak.',
  freeCapture: 'Her hamlede bak: rakibin hangi taşı korumasız?',
  promotion: 'İlerlemiş geçer piyonu erkenden durdur.',
  king: 'Taş kazanmıyorsan önce şahını güvene al.',
  stalemate: 'Çok öndeyken her hamlende bak: rakibin oynayacak hamlesi kalıyor mu?',
  perpetual: 'Öndeyken önce rakibin şahlarını bitir.',
};
/** The same habits as a heading in the personal report. */
export const HABITS: Record<Motif, string> = {
  hanging: 'Taşı alınacak yere koymak', ignored: 'Rakibin tehdidini görmemek', guard: 'Koruyan taşı çekmek', opened: 'Hattı rakibe açmak', trade: 'Zararlı alışveriş',
  fork: 'Çatala düşmek', pin: 'Açmaza düşmek', skewer: 'Şişe düşmek', discovered: 'Açarak saldırıyı görmemek', trapped: 'Taşı kapana sokmak', overload: 'Tek koruyucuya güvenmek',
  mate: 'Mat tehdidini görmemek', backRank: 'Koridor matı', missedMate: 'Matı kaçırmak', missedWin: 'Taktiği kaçırmak', freeCapture: 'Korumasız taşı almamak',
  promotion: 'Geçer piyonu durdurmamak', king: 'Şahı açıkta bırakmak', stalemate: 'Pata düşürmek', perpetual: 'Sürekli şaha izin vermek', position: 'Konumu bozmak',
};
export const lessonOf = (m: Motif): string => LESSONS[m] ?? 'Hamleden önce rakibin en iyi cevabını düşün.';

const TACTIC_MOTIF: Record<Tactic['kind'], Motif> = {
  take: 'hanging', fork: 'fork', pin: 'pin', skewer: 'skewer', discovered: 'discovered', trapped: 'trapped', guardTaken: 'overload', guardLured: 'overload',
};
const MISSED: Record<Tactic['kind'], string> = {
  take: 'kazanç', fork: 'çatal', pin: 'açmaz', skewer: 'şiş', discovered: 'açarak saldırı', trapped: 'kapan', guardTaken: 'taktik', guardLured: 'taktik',
};

export interface Scene { review: Review; positions: Pos[]; steps: Played[] }
export function sceneOf(review: Review): Scene {
  return { review, ...replay(review.startFen, review.plies.map((p) => p.uci)) };
}

const homeRank = (c: Color) => (c === 'w' ? 0 : 7);
const develops = ({ move: m }: Played) => (m.piece.t === 'n' || m.piece.t === 'b') && rankOf(m.from) === homeRank(m.piece.c) && rankOf(m.to) !== homeRank(m.piece.c);
const mayCastle = (pos: Pos, c: Color) => (c === 'w' ? /[KQ]/ : /[kq]/).test(pos.castling);
const retakes = (s: Played, prev: Played | undefined) => !!s.move.captured && !!prev?.move.captured && prev.move.to === s.move.to;

/** The same balance from the other side. */
const flip = (n: Net): Net => ({ value: -n.value, taken: -n.taken, won: n.lost, lost: n.won, made: n.theirs, theirs: n.made });
/** How far ahead "this line costs you two pawns" may look, counted from the played move. */
const NEAR = 7;
/** Answers this close to each other, in centipawns, are equally good. */
const SAME = 30;
/** A knight on the rim or a piece gone home is a small thing: neither explains a bigger fall than this, in centipawns. */
const HABIT = 120;
/** The piece is still there after each of the next moves. */
const holds = (line: readonly Played[], s: number, piece: Piece, moves = 4) => line.slice(0, moves).every((x) => x.after.board[s] === piece);

type Error = Pick<Coach, 'head' | 'body' | 'cost' | 'motif' | 'net'>;

/** Everything the coach has to say about one half-move, for a reader who plays `reader`. */
export function explain(scene: Scene, ply: number, reader: Color): Coach {
  return new Lesson(scene, ply, reader).coach();
}

class Lesson {
  private p: PlyReview;
  private step: Played;
  private prev: Played | undefined;
  private side: Color;
  private foe: Color;
  private v: Voice;
  private you: boolean;
  private before: Pos;
  private after: Pos;
  /** The engine's first choice and what follows it. */
  private best: Played[];
  private reply: Played[];
  /** What the reply wins at once, and what the best move would have won. Proven on the board, see also `bears`. */
  private blow: Tactic | null;
  private chance: Tactic | null;
  /** The answer the texts talk about: the engine's first, or one just as good that shows more. */
  private replyLine: EngineLine | undefined;

  constructor(private scene: Scene, private ply: number, reader: Color) {
    const { review, positions, steps } = scene;
    this.p = review.plies[ply]!;
    this.step = steps[ply]!;
    this.prev = steps[ply - 1];
    this.side = colorOf(review, ply);
    this.foe = other(this.side);
    this.v = new Voice(reader);
    this.you = this.v.mine(this.side);
    this.before = positions[ply]!;
    this.after = positions[ply + 1]!;
    this.best = walk(this.before, this.bestLine?.pv ?? []);
    const answers = review.lines[ply + 1] ?? [];
    this.replyLine = answers[0];
    this.reply = walk(this.after, this.replyLine?.pv ?? []);
    this.blow = tacticIn(this.reply, this.step);
    // Two answers of the same strength: the one that takes the dearer piece explains more.
    const top = answers[0]?.score;
    if (top?.cp !== undefined) for (const l of answers.slice(1)) {
      if (l.score.cp === undefined || Math.abs(l.score.cp - top.cp) > SAME) continue;
      const line = walk(this.after, l.pv), t = tacticIn(line, this.step);
      if (t?.key === 0 && VALUE[t.prey.piece.t] >= (this.blow ? VALUE[this.blow.prey.piece.t] : 0) + 2) {
        const kept = [this.replyLine, this.reply, this.blow] as const;
        [this.replyLine, this.reply, this.blow] = [l, line, t];
        if (this.bears(t.net.taken, t.first)) break;
        [this.replyLine, this.reply, this.blow] = kept;
      }
    }
    this.chance = tacticIn(this.best, this.prev);
  }
  /**
   * Whether the evaluation bears out that this move cost so many pawns' worth of material. If it fell by much less, something
   * came back or the material was meant to be given; if it fell by much more, the material is not what the move was about.
   */
  private bears(pawns: number, most = pawns): boolean {
    if (!this.bestLine || !this.replyLine) return false;
    const { was, is, drop } = this.fall();
    // In a decided position the scale is compressed.
    if (Math.max(Math.abs(was), Math.abs(is)) >= 700) return drop >= 25 * pawns;
    // A piece weighs far more than its pawns in an ending; a pawn never explains a lost game.
    return drop >= 55 * pawns && drop <= (most <= 1 ? 250 : 330 * most + 150);
  }
  /** The evaluation before and after, in centipawns for the mover. */
  private fall(): { was: number; is: number; drop: number } {
    const cp = (l: EngineLine | undefined) => (l ? clamp(cpFor(l.score, this.side), -1000, 1000) : 0);
    const was = cp(this.bestLine), is = cp(this.replyLine);
    return { was, is, drop: was - is };
  }
  /** A reason beside a fall that is much bigger than what it explains sounds like the whole story and is not. */
  private explains(pawns: number): boolean {
    const { was, is, drop } = this.fall();
    // In a decided position the scale is compressed.
    return Math.max(Math.abs(was), Math.abs(is)) >= 700 || drop <= 120 + 210 * pawns;
  }
  /** The capture itself begins the harm: it comes with check, or the played move is what allowed it. */
  private telling(t: Tactic): boolean {
    if (t.kind !== 'take' || t.key > 0) return false;
    const why = causeOf(this.step, t.prey.s)?.kind;
    return this.reply[0]!.after.checked() || why === 'leftGuard' || why === 'openedLine';
  }
  private get bestLine() { return this.scene.review.lines[this.ply]?.[0]; }
  /** Text for a move of the opponent, text for the reader's own move. */
  private y(theirs: string, yours: string): string { return this.you ? yours : theirs; }
  private say(text: string): Say { return this.v.say(text); }

  coach(): Coach {
    const { p, v } = this;
    const base: Coach = { cls: p.cls, head: NAMES[p.cls], body: [] };
    if (this.after.mated()) {
      const pattern = matePattern(this.after);
      const how = pattern === 'backRank' ? ': koridor matı' : pattern === 'smothered' ? ': boğmaca matı' : '';
      return { ...base, head: 'Şah mat', body: [this.say(`${mv(p.san)} ile oyun bitti${how}.`)] };
    }
    const played = p.uci === this.bestLine?.pv[0];
    // Both lines count from the same moment: when something was just taken and may be taken back, from before that.
    const since = this.prev?.move.captured && [this.best[0]?.move.to, this.step.move.to].includes(this.prev.move.to) ? [this.prev] : [];
    const bestDemo = played ? undefined : demo(v, this.before, this.best, this.side, this.bestLine, this.chance?.plies, since);
    if (!isError(p.cls)) return { ...base, ...this.praise(), ...(bestDemo && p.loss > 0.4 && p.cls !== 'book' ? { best: bestDemo } : {}) };

    const e = this.error();
    const better = played || !this.best[0] ? undefined : this.better(e.motif);
    const why = demo(v, this.after, this.reply, this.foe, this.replyLine, this.blow?.plies, [...since, this.step]);
    return {
      ...base, ...e, ...(better ? { better } : {}), ...(why ? { why } : {}), ...(bestDemo ? { best: bestDemo } : {}),
      ...(e.motif && LESSONS[e.motif] && this.you ? { lesson: LESSONS[e.motif]! } : {}),
    };
  }

  // ---- mistakes ----

  private error(): Error {
    const { side, best, reply } = this;
    if (this.after.stalemated()) {
      return { head: 'Pat!', motif: 'stalemate', body: [this.say(this.y('Oynayacak hamlen yok ama şahın tehdit altında değil: oyun berabere.', 'Rakibin oynayacak hamlesi kalmadı ama şahı tehdit altında değil: oyun berabere.'))] };
    }
    const mate0 = mateFor(this.bestLine?.score, side), mate1 = mateFor(this.replyLine?.score, side);
    if (mate1 !== null && mate1 < 0 && !(mate0 !== null && mate0 < 0) && reply[0]) return this.intoMate(-mate1);

    // Not the fault of this move if the best one loses it as well.
    const anyway = Math.max(0, -(outcome(best, side, NEAR)?.net.taken ?? 0));
    const hit = this.blow && this.blow.net.taken - anyway >= 1 && anyway * 2 < this.blow.net.taken && this.bears(this.blow.net.taken, this.blow.first) ? this.blow : null;
    const missed = this.chance && (this.bears(this.chance.net.taken, this.chance.first) || this.plainMiss()) ? this.chance : null;

    // A mate that slipped away is the news, unless the game went with it.
    if (mate0 !== null && mate0 > 0 && (!hit || this.fall().is >= 500)) {
      const san = sanOf(best[0]!);
      return { head: 'Mat kaçtı', motif: 'missedMate', body: [this.say(mate0 === 1 ? `${san} hemen mattı.` : `${san} ile ${tr.count(mate0)} hamlede mat vardı.`)] };
    }
    const queen = this.queening(best, side, 5);
    if (queen && !hit && this.bears(3)) {
      return { head: 'Vezir çıkmak vardı', motif: 'missedWin', body: [this.say(queen('would'))] };
    }
    if (missed && (this.p.cls === 'miss' || !hit)) {
      const free = missed.kind === 'take' && missed.key === 0;
      return {
        head: free ? `Alınmayan ${tr.piece(missed.prey.piece.t)}` : `Kaçan ${MISSED[missed.kind]}`,
        motif: free ? 'freeCapture' : 'missedWin',
        body: [this.say(tell(this.v, missed, best, 'would').text)],
        ...(hit ? { cost: this.costs(flip(hit.net)), net: flip(hit.net) } : {}),
      };
    }
    if (hit) return { ...this.struck(hit), cost: this.costs(flip(hit.net)), net: flip(hit.net) };
    return this.drift(anyway);
  }
  /**
   * The best move simply takes a piece. That is so whatever the evaluation makes of it afterwards, as long as a fair part
   * of it was lost; the piece may still be there for the next move.
   */
  private plainMiss(): boolean {
    const t = this.chance;
    return !!t && t.kind === 'take' && t.key === 0 && t.net.taken >= 3 && this.fall().drop >= 25 * t.net.taken;
  }
  /** In a pawn ending a level game that is lost now. */
  private lostPawnRace(): boolean { return this.p.before > 35 && this.p.after < 25; }
  /** What this move has cost a few moves later, wherever nobody is taking; null if it changes much after that. */
  private balance(): Net | null {
    const line = [this.step, ...this.reply];
    const still = line.flatMap((x, i) => (i > 0 && !x.move.captured && !line[i + 1]?.move.captured && !x.after.checked() ? [i + 1] : []));
    // One long exchange on a single square counts as one event.
    const swap = this.reply.findIndex((x) => x.move.to !== this.reply[0]!.move.to || !x.move.captured);
    const soon = still.filter((n) => n <= 5).at(-1) ?? (swap >= 3 ? still.find((n) => n === swap + 2) : undefined);
    if (!soon) return null;
    const net = netOf(line.slice(0, soon), this.side);
    const later = still.filter((n) => n > soon).map((n) => netOf(line.slice(0, n), this.side));
    return net.theirs.length || later.some((x) => x.taken > net.taken * 0.66 || x.taken < net.taken * 2 - 1) ? null : net;
  }
  private costs(net: Net): Say {
    return this.say(`${this.y('rakip ', '')}${losing(net, this.you)} ${this.y('kaybeder', 'kaybedersin')}.`);
  }
  /**
   * A pawn of `c` queens in this line within `soon` half-moves, stays alive, and the other side does not queen as well.
   * The answer is a sentence that names the pawn where it stands now.
   */
  private queening(line: readonly Played[], c: Color, soon: number): ((tense: 'will' | 'would') => string) | null {
    const at = line.findIndex((x) => x.move.piece.c === c && !!x.move.promo);
    if (at < 0 || at >= soon || VALUE[line[at]!.move.promo!] < 5) return null;
    const next = line[at + 1]?.move;
    if (next?.captured && next.to === line[at]!.move.to) return null;
    if (line.slice(0, at + 4).some((x) => x.move.promo && x.move.piece.c !== c)) return null;
    // Follow the pawn back to where it stands now.
    let from = line[at]!.move.from;
    for (let i = at - 1; i >= 0; i--) if (line[i]!.move.to === from && line[i]!.move.piece.c === c) from = line[i]!.move.from;
    const now = line[0]!.before, pawn: Man = { s: from, piece: line[at]!.move.piece };
    if (now.board[from] !== pawn.piece) return null;
    const you = this.v.mine(c);
    return (tense) => {
      const san = sanOf(line[at]!);
      if (at === 0) return `${san} ile vezir ${tense === 'will' ? (you ? 'çıkarsın' : 'çıkar') : you ? 'çıkabilirdin' : 'çıkabilirdi'}.`;
      return `${this.v.at(now, pawn, 'nom')} ${tense === 'will' ? 'durdurulamıyor' : 'durdurulamazdı'}: sonunda ${san} ${tense === 'will' ? 'gelir' : 'gelirdi'}.`;
    };
  }

  private intoMate(n: number): Error {
    const { y, reply } = { y: this.y.bind(this), reply: this.reply };
    const san = sanOf(reply[0]!);
    const end = reply.at(-1)!.after;
    const pattern = end.mated() ? matePattern(end) : 'plain';
    const body = [this.say(n === 1 ? `${san} hemen mat.` : `${san} ile ${tr.count(n)} hamlede mat ${y('edersin', 'olursun')}.`)];
    if (pattern === 'backRank') body.push(this.say(`${y('Rakibin şahı', 'Şahın')} son yatayda kendi taşlarının arkasında kalıyor: koridor matı.`));
    else if (pattern === 'smothered') body.push(this.say(`${y('Rakibin şahının', 'Şahının')} bütün kaçış karelerini kendi taşları kapatıyor: boğmaca matı.`));
    else { const king = this.king(); if (king) body.push(king.say); }
    return { head: n === 1 ? 'Tek hamlede mat' : y('Rakip mat ağında', 'Mat ağına girdin'), motif: pattern === 'backRank' ? 'backRank' : 'mate', body };
  }

  /** The reply wins material: what the played move had to do with it, then the tactic itself. */
  private struck(t: Tactic): Error {
    const { v, step, before, after, side } = this;
    const y = this.y.bind(this);
    const told = tell(v, t, this.reply, 'will');
    const blow = this.say(told.text);
    const body: Say[] = [];
    // "Count the attackers" is the lesson only when the piece can be taken straight away.
    let head = told.head, motif: Motif = t.kind === 'take' && t.key > 0 ? 'position' : TACTIC_MOTIF[t.kind];
    // The prey must have been standing there when the mistake was made.
    const cause = after.board[t.prey.s] === t.prey.piece ? causeOf(step, t.prey.s) : null;
    const own = (c: tr.Case) => tr.piece(t.prey.piece.t, c, this.you ? 'yours' : 'theirs');
    const direct = t.kind === 'take' && t.key === 0;
    const bare = t.why === 'free' || t.why === 'pinnedGuard';
    if (cause?.kind === 'walkedIn') {
      if (direct && step.move.captured) {
        motif = 'trade'; head = 'Zararlı alışveriş';
        body.push(this.say(`${mv(this.p.san)} ile ${tr.piece(step.move.captured.t, 'acc')} ${y('aldı', 'aldın')} ama karşılığı daha büyük.`));
      } else if (direct) {
        motif = 'hanging';
        head = `${y('Rakip ', '')}${y(own('acc'), tr.cap(own('acc')))} ${bare ? y('boşa koydu', 'boşa koydun') : y('ateşe attı', 'ateşe attın')}`;
        if (bare && !after.attackers(step.move.to, side).length) body.push(this.say(`${tr.on(sq(step.move.to))} ${this.you ? '' : 'rakibin '}${own('acc')} koruyan taş yok.`));
      } else body.push(this.say(`${tr.piece(t.prey.piece.t, 'acc')} ${tr.to(sq(step.move.to))} oynamak buna izin verdi.`));
    } else if (cause?.kind === 'leftGuard') {
      if (direct) { motif = 'guard'; head = bare ? `${tr.cap(v.own(t.prey.piece, 'nom'))} korumasız kaldı` : 'Koruma eksildi'; }
      body.push(this.say(`${v.at(before, cause.guard, 'nom')} ${tr.the(sq(t.prey.s))} koruyordu; oynayınca koruma kalktı.`));
    } else if (cause?.kind === 'openedLine') {
      if (direct) { motif = 'opened'; head = y('Rakip yolu açtı', 'Yolu açtın'); }
      body.push(this.say(`${tr.piece(step.move.piece.t)} ${tr.from(sq(step.move.from))} çekilince ${v.at(after, cause.by, 'gen')} yolu açıldı.`));
    } else if (cause?.kind === 'ignored' && direct) {
      motif = 'ignored'; head = y('Rakip tehdidi görmedi', 'Tehdidi görmedin');
      body.push(this.say(`${v.at(after, t.prey, 'nom')} zaten saldırı altındaydı ve orada kaldı.`));
    }
    body.push(blow);
    return { head, motif, body };
  }

  /** No tactic that wins at once: perpetual check, a runaway pawn, an open king, a chased queen, or simply a worse position. */
  private drift(anyway: number): Error {
    const { v, reply, side, foe, p } = this;
    const y = this.y.bind(this);
    const r = reply[0];
    const body: Say[] = [];
    let head = '', motif: Motif = 'position';

    const theirs = reply.filter((_, i) => i % 2 === 0);
    if (p.before >= 65 && p.after > 42 && p.after < 58 && theirs.length >= 4 && theirs.every((s) => s.after.checked())) {
      return { head: 'Sürekli şah', motif: 'perpetual', body: [this.say(`${sanOf(r!)} ile başlayıp arka arkaya şah ${y('çekersin', 'çeker')}; ${y('rakip kurtulamaz', 'kurtulamazsın')} ve oyun beraberliğe gider.`)] };
    }
    const queen = this.queening(reply, foe, 6);
    if (queen && this.bears(3)) return { head: 'Piyon vezir çıkıyor', motif: 'promotion', body: [this.say(queen('will'))] };
    const runner = p.after < 20 || this.lostPawnRace() ? outrun(this.step) : null;
    if (runner) return { head: 'Piyon vezir çıkıyor', motif: 'promotion', body: [this.say(`${v.at(this.after, runner, 'dat')} ${y('rakibin şahı', 'şahın')} artık yetişemez; bu hamleden önce yetişebiliyordu.`)] };

    const caught = letCatch(this.step, this.best[0]);
    if (caught && p.before > 75) return { head: 'Geç kalan piyon', motif: 'missedWin', body: [this.say(`${v.at(this.before, caught, 'dat')} ${y('şahın', 'rakibin şahı')} yetişemezdi; şimdi yetişiyor.`)] };

    // What the answer wins is true, but not enough to explain so big a fall: told without a price.
    const part = this.blow && !anyway && this.fall().drop >= 55 * this.blow.net.taken && (this.explains(this.blow.first) || this.telling(this.blow)) ? this.struck(this.blow) : null;
    const king = this.king();
    if (king) { head = king.head; motif = 'king'; body.push(king.say); }
    if (r) {
      // A move that takes something is not about what it attacks next.
      const chased = r.move.captured ? undefined : targets(r.after, r.move.to).find((m) => m.piece.t === 'q');
      const aim = r.move.captured ? undefined : chased ?? targets(r.after, r.move.to).find((m) => m.piece.t !== 'p' && m.piece.t !== 'k');
      const then = reply[2];
      const fits = (x: Reason | null) => (x && (x.worth === undefined || this.explains(x.worth)) ? x : null);
      const reason = fits(reasonFor(v, reply, 'will', this.step));
      if (part) body.push(...part.body);
      else if (!king && r.after.checked() && reply[1]?.move.piece.t === 'k' && !castles(reply[1]) && mayCastle(r.after, side)) {
        head = y('Rakibin şahı ortada kalıyor', 'Şahın ortada kalıyor'); motif = 'king';
        body.push(this.say(`${sanOf(r)} şah çeker; ${y('rakibin şahı', 'şahın')} oynayınca rok hakkı da gider.`));
      } else if (reason) {
        head ||= reason.head ?? '';
        if (reason.motif && motif === 'position') motif = reason.motif;
        body.push(reason.say);
      } else if (r.after.checked()) { const more = fits(afterCheck(v, reply, this.step)); if (more) body.push(more.say); } else if (aim && !r.after.exchange(r.move.to)) {
        if (chased) head ||= y('Rakibin veziri hedefte', 'Vezirin hedefte');
        body.push(this.say(`${sanOf(r)} ${v.at(r.after, aim, 'dat')} saldırır${develops(r) ? ' ve aynı anda yeni bir taşı oyuna sokar' : ''}.`));
      }
      // Slow material: only what is gone soon and shows in the evaluation.
      const road = this.balance();
      const less = road && !anyway ? -road.taken : 0;
      if (road && less >= 1 && this.bears(less)) {
        head ||= y('Rakip taş kaybediyor', road.lost.every((t) => t === 'p') ? 'Piyon gidiyor' : 'Taş gidiyor');
        body.push(this.say(`${sanOf(r)} ile başlayan yolda ${y('rakip ', '')}${losing(road, this.you)} ${y('kaybeder', 'kaybedersin')}.`));
      }
      if (!body.length && this.fall().drop <= HABIT && wentHome(this.step)) {
        head ||= 'Geri giden taş';
        body.push(this.say(`${y('Rakip ', '')}${tr.piece(this.step.move.piece.t, 'acc', this.you ? 'yours' : 'theirs')} başladığı kareye geri ${y('götürdü', 'götürdün')}; bu bir hamle kaybı.`));
      }
      if (!body.length && this.fall().drop <= HABIT && rimKnight(this.step)) {
        const n = this.after.attacks(this.step.move.to).length;
        body.push(this.say(`Kenardaki at az kare görür: ${tr.from(sq(this.step.move.to))} yalnız ${tr.count(n)} kareye bakar, ortadaki bir at sekiz kareye.`));
      }
      if (!body.length && strayed(this.step, this.best[0])) body.push(this.say(`Piyon finalinde şah ortada güçlüdür; ${sanOf(this.step)} ${y('rakibin şahını', 'şahını')} ortadan uzaklaştırdı.`));
      const plain = body.length ? null : fits(plainFact(v, reply, this.step));
      if (plain) { if (plain.motif && motif === 'position') motif = plain.motif; body.push(plain.say); }
      const near = body.length ? null : nearlyQueen(this.after, foe);
      if (near) { motif = 'promotion'; body.push(this.say(`${v.at(this.after, near.pawn, 'gen')} vezir çıkmasına ${tr.count(near.left)} adım kaldı ve önü boş.`)); }
      if (!body.length && r.after.checked() && !(reply[1]?.move.captured && reply[1].move.to === r.move.to)) body.push(this.say(`${sanOf(r)} şah çeker${then ? `, ardından ${sanOf(then)} gelir` : ''}.`));
      if (!body.length) body.push(this.say(`${y('Senin en iyi cevabın', 'Rakibin en iyi cevabı')} ${sanOf(r)}.`));
    }
    const s0 = standing(p.before), s1 = standing(p.after), me = this.you ? 1 : 0;
    if (s0 !== s1) body.push(this.say(`${THEN[s0]![me]}, bu hamleden sonra ${NOW[s1]![me]}.`));
    else if (p.loss >= 5) body.push(this.say(`${y('rakibin kazanma şansı', 'kazanma şansın')} %${tr.ablative(String(Math.round(p.before)))} %${tr.dative(String(Math.round(p.after)))} indi.`));
    head ||= p.cls === 'miss' ? 'Fırsat kaçtı' : s1 < s0 && p.cls !== 'inaccuracy' ? (s0 > 3 ? 'Üstünlük eridi' : y('Rakip konumunu bozdu', 'Konumun bozuldu')) : 'Daha iyisi vardı';
    return { head, motif, body };
  }

  /** What the move did to the mover's own king. */
  private king(): { head: string; say: Say } | null {
    const { step: { move: m }, before, after, side, foe, v } = this;
    const y = this.y.bind(this);
    if (before.checked()) return null;
    const k = before.king(side);
    if (m.piece.t === 'k' && !castles(this.step) && before.count(foe).q && mayCastle(before, side) && !mayCastle(after, side)) {
      return { head: y('Rakip rok hakkını yaktı', 'Rok hakkın gitti'), say: this.say(y('Rakip şahını oynattı, artık rok yapamaz.', 'Şahını oynattın, artık rok yapamazsın.')) };
    }
    const ahead = rankOf(m.from) - rankOf(k) === (side === 'w' ? 1 : -1) && Math.abs(fileOf(m.from) - fileOf(k)) <= 1;
    // Only a king that has gone to the side hides behind these pawns, and only if the answer goes for him.
    const tucked = fileOf(k) >= 6 || fileOf(k) <= 2;
    const near = (s: number) => Math.max(Math.abs(fileOf(s) - fileOf(k)), Math.abs(rankOf(s) - rankOf(k))) <= 1;
    const stormed = this.reply.slice(0, 5).some((x, i) => i % 2 === 0 && (x.after.checked() || near(x.move.to)));
    if (m.piece.t === 'p' && ahead && tucked && stormed && rankOf(k) === homeRank(side) && before.count(foe).q) {
      return { head: y('Rakip şahının önünü açtı', 'Şahının önünü açtın'), say: this.say(`${v.at(before, { s: m.from, piece: m.piece }, 'nom')} şahın hemen önünde duruyordu; ilerleyince şahın önü açıldı.`) };
    }
    return null;
  }

  private better(motif: Motif | undefined): Coach['better'] {
    const { v, before, step, side, foe, prev, best } = this;
    const y = this.y.bind(this);
    const b = best[0]!;
    const m = sanOf(b), to = b.move.to;
    const pack = (text: string, ready?: Say): Coach['better'] => ({ ...(ready ?? this.say(text)), uci: uciOf(b.move), san: b.before.san(b.move) });
    // Already said in the main text.
    if (motif === 'freeCapture' || motif === 'missedWin' || motif === 'missedMate') return undefined;
    const mate = mateFor(this.bestLine!.score, side);
    if (mate !== null && mate > 0) return pack(mate === 1 ? `${m} hemen mattı.` : `${m} ile ${tr.count(mate)} hamlede mat vardı.`);
    const queen = this.queening(best, side, 5);
    if (queen) return pack(queen('would'));

    const won = this.chance && this.bears(this.chance.net.taken, this.chance.first) ? this.chance : null;
    const caught = b.move.captured ? { s: b.move.capturedAt!, piece: b.move.captured } : null;
    const back = best[1]?.move.captured && best[1].move.to === to ? b.move.piece.t : null;
    // The piece the reply wins; the best move may take it away, protect it, or remove the attacker.
    const t = this.blow;
    const prey: Man | null = t && before.board[t.prey.s] === t.prey.piece ? t.prey : null;
    const moved = prey && b.move.from === prey.s && !b.move.promo && holds(best, to, b.after.board[to]!, 2) && !b.after.exchange(to) ? prey : null;
    const same = caught && caught.s === step.move.capturedAt;
    if (moved && caught) return pack(`${m} ile ${v.at(before, caught, 'acc')} alırken ${v.at(before, moved, 'acc')} ${tr.too(tr.piece(moved.piece.t, 'acc', this.you ? 'yours' : 'theirs'))} kurtarır${y('dı', 'dın')}.`);
    // The same piece was taken, with the wrong man.
    if (same) return pack(`${v.at(before, caught, 'acc')} ${m} ile ${y('almalıydı', 'almalıydın')}.`);
    if (moved && (!won || VALUE[won.prey.piece.t] <= VALUE[moved.piece.t])) return pack(`${m} ${v.at(before, moved, 'acc')} kurtarıyordu.`);
    if (won) return pack(tell(v, won, best, 'would').text);
    if (retakes(b, prev)) return pack(`${m} ile geri almak gerekiyordu.`);
    if (caught && back) {
      // An exchange is an exchange, whatever else it protects.
      if (back === caught.piece.t) return pack(`${m} ile ${tr.pair(back)} değiştirmek daha iyiydi.`);
      if (VALUE[back] === VALUE[caught.piece.t]) return pack(`${m} ile ${tr.on(sq(to))} taş değişmek daha iyiydi.`);
    }
    if (prey && t) {
      if (caught && !back && caught.s === this.reply[t.falls]!.move.from) return pack(`${m} saldıran ${tr.piece(caught.piece.t, 'acc')} ortadan kaldırıyordu.`);
      if (!caught && !before.checked() && !b.after.checked() && before.pass().exchange(prey.s) > 0 && !b.after.exchange(prey.s) && b.after.attacks(to).includes(prey.s) && holds(best, prey.s, prey.piece)) return pack(`${m} ${v.at(before, prey, 'acc')} koruyordu.`);
    }
    if (caught && (!back || VALUE[caught.piece.t] > VALUE[back]) && before.gain(b.move) > 0) return pack(`${m} ile ${v.at(before, caught, 'acc')} ${y('almalıydı', 'almalıydın')}.`);
    const stands = !caught && holds(best, to, b.after.board[to]!, 2) && !b.after.exchange(to);
    const reason = reasonFor(v, best, 'would', prev);
    if (reason) return pack(reason.say.text, reason.say);
    const fork = stands ? forkBy(b.after, to) : null;
    if (fork) return pack(`${m} hem ${v.man(b.after, fork.prey[0]!, 'dat')} hem ${v.man(b.after, fork.prey[1]!, 'dat')} saldırıyordu.`);
    if (castles(b)) return pack(`${m} ile ${y('rakibin şahı', 'şahın')} güvene geçiyordu.`);
    const aim = stands ? targets(b.after, to).find((x) => x.piece.t !== 'p' && x.piece.t !== 'k') : undefined;
    if (aim) return pack(`${m} ${b.after.checked() ? 'şah çekerken ' : ''}${v.at(b.after, aim, 'dat')} saldırıyordu.`);
    // A pawn that shuts the line of a bishop, rook or queen.
    if (b.move.piece.t === 'p' && !caught && stands) {
      const shut = before.squares(foe).find((x) => slides(before.board[x]!.t) && b.after.attacks(x).length <= before.attacks(x).length - 3 && before.attacks(x).some((z) => between(x, z)?.includes(to)));
      if (shut !== undefined) return pack(`${m} ${v.at(before, { s: shut, piece: before.board[shut]! }, 'gen')} yolunu kapatıyordu.`);
    }
    const s0 = standing(this.p.before);
    const same0 = s0 === standing(this.p.after);
    const keeps = same0 ? '' : s0 === 3 ? 'dengeyi korurdu' : s0 > 3 ? 'üstünlüğü korurdu' : 'daha dirençli olurdu';
    const and = keeps && ` ve ${keeps}`;
    if (b.after.checked()) return pack(`${m} önce şah çekerdi${and}.`);
    if (develops(b) && !caught) return pack(`${m} yeni bir taşı oyuna sokardı${and}.`);
    if (step.move.from === b.move.from && !back) return pack(`${tr.piece(b.move.piece.t)} ${tr.on(sq(to))} daha iyi dururdu: ${m}.`);
    return pack(keeps ? `${m} ${keeps}.` : `Motorun ilk tercihi ${m}.`);
  }

  // ---- good moves ----

  private praise(): Partial<Coach> {
    const { p, v, before, step, reply, side, ply } = this;
    const y = this.y.bind(this);
    const { review } = this.scene;
    if (p.cls === 'book') return ply + 1 === review.opening?.plies ? { body: [this.say('Buraya kadarı bilinen açılış teorisi.')] } : {};
    if (p.cls === 'brilliant') return this.brilliant();
    if (p.cls === 'forced') return { body: [this.say(before.checked() ? 'Şahtan çıkmanın tek yolu buydu.' : 'Oynanabilecek tek hamle buydu.')] };

    const line = [step, ...reply];
    const mate = mateFor(this.replyLine?.score, side);
    const won = tacticIn(line, this.prev);
    let head = NAMES[p.cls];
    const body: Say[] = [];
    if (mate !== null && mate > 0) { head = 'Mat geliyor'; body.push(this.say(mate === 1 ? y('Rakibin sonraki hamlesi mat.', 'Sonraki hamlen mat.') : `Mat artık kaçınılmaz: en geç ${tr.count(mate)} hamle içinde.`)); } else if (won?.key === 0 && !retakes(step, this.prev)) {
      const told = tell(v, won, line, 'now');
      head = told.head;
      body.push(this.say(told.text));
    } else {
      const note = this.note();
      if (note) body.push(note);
    }
    if (p.cls === 'great') {
      const second = review.lines[ply]?.[1];
      const alt = second && walk(before, second.pv)[0];
      const w = Math.max(p.before, p.after);
      if (head === NAMES.great) head = 'Tek iyi hamle';
      if (alt) {
        body.push(this.say(`${w >= 75 ? 'Kazandıran' : w >= 58 ? 'Üstünlüğü koruyan' : 'Dengeyi tutan'} tek hamle buydu: sıradaki en iyi ${sanOf(alt)} ile ${y('rakibin kazanma şansı', 'kazanma şansın')} %${Math.round(w)} yerine %${Math.round(chanceFor(second.score, side))} olurdu.`));
      }
      const why = demo(v, before, line, side, this.replyLine, won?.plies, this.prev?.move.captured && this.prev.move.to === step.move.to ? [this.prev] : []);
      return { head, body, ...(why ? { why } : {}) };
    }
    if ((p.cls === 'good' || p.cls === 'excellent') && this.best[0] && p.uci !== this.bestLine?.pv[0] && p.loss > 1) body.push(this.say(`${sanOf(this.best[0])} biraz daha iyiydi.`));
    return { head, body };
  }

  /** One short line for an ordinary move, if there is something true and useful to say. */
  private note(): Say | null {
    const { step, before, after, prev, side, v } = this;
    const y = this.y.bind(this);
    const m = step.move;
    if (castles(step)) return this.say(`${y('Rakibin şahı', 'Şahın')} köşeye çekildi, kale oyuna girdi.`);
    if (retakes(step, prev)) return this.say(`${tr.on(sq(m.to))} geri ${y('aldı', 'aldın')}.`);
    const hung = before.checked() ? undefined : loose(before, side)[0];
    if (hung && VALUE[hung.piece.t] >= 3) {
      if (hung.s === m.from && !m.captured && !after.exchange(m.to) && holds(this.reply, m.to, after.board[m.to]!, 1)) return this.say(`${v.at(before, hung, 'nom')} tehdit altındaydı; güvenli bir yere geçti.`);
      if (after.board[hung.s] === hung.piece && !after.checked() && !after.exchange(hung.s) && after.attacks(m.to).includes(hung.s) && holds(this.reply, hung.s, hung.piece, 1)) return this.say(`${v.at(after, hung, 'nom')} tehdit altındaydı; artık korunuyor.`);
    }
    const fork = forkBy(after, m.to);
    if (fork) return this.say(`Hem ${v.man(after, fork.prey[0]!, 'dat')} hem ${v.man(after, fork.prey[1]!, 'dat')} ${y('saldırıyor', 'saldırıyorsun')}.`);
    const aim = targets(after, m.to).find((x) => x.piece.t !== 'p' && x.piece.t !== 'k');
    if (aim && !after.exchange(m.to)) return this.say(`${v.at(after, aim, 'dat')} ${y('saldırıyor', 'saldırıyorsun')}.`);
    if (develops(step) && this.ply < 24) return this.say(`Yeni bir taş oyuna girdi.`);
    return null;
  }

  private brilliant(): Partial<Coach> {
    const { p, v, step, before, after, side, foe } = this;
    const y = this.y.bind(this);
    const gift = offer(step);
    if (!gift) return {};
    const me = this.you ? 1 : 0;
    const body: Say[] = [this.say(`${v.at(after, gift.piece, 'acc')} bilerek ${y('veriyor', 'veriyorsun')}.`)];
    const run = p.taken ? walk(after, p.taken.pv) : [];
    let why: Demo | undefined;
    if (p.taken && run.length > 1) {
      const mate = mateFor(p.taken.score, side);
      const now = NOW[standing(chanceFor(p.taken.score, side))]![me];
      const lead = `${sanOf(run[0]!)} ile ${y('alırsan', 'alırsa')} ${sanOf(run[1]!)} gelir`;
      const total = outcome([step, ...run], side, 14)?.net;
      if (mate !== null && mate > 0) body.push(this.say(run[1]!.after.mated() ? `${lead} ve mat olur.` : `${lead}; gerisi ${tr.count(mate)} hamlede mat.`));
      else {
        const rest = run.slice(1);
        const t = tacticIn(rest, run[0]);
        body.push(this.say(`${lead}.`));
        if (t && (t.key === 0 || (t.key === 2 && t.kind !== 'take'))) body.push(this.say(tell(v, t, rest, 'will').text));
        if (run.some((s, i) => i % 2 === 0 && s.move.piece.t === 'k' && !castles(s) && mayCastle(s.before, foe))) body.push(this.say(`${y('Şahın', 'Rakibin şahı')} rok yapamadan ortaya çıkar.`));
        if (total && total.taken >= 1) body.push(this.say(`Hesabın sonunda ${y('rakip ', '')}${winning(total)} ${y('kazanır', 'kazanırsın')}.`));
        else if (total?.value === 0) body.push(this.say(`Verilen taş geri gelir ve ${now}.`));
        else body.push(this.say(`Eksik taşa rağmen ${now}.`));
      }
      why = demo(v, before, [step, ...run], side, p.taken);
    }
    const second = this.scene.review.lines[this.ply]?.find((l) => l.pv[0] !== p.uci);
    const alt = second && walk(before, second.pv)[0];
    const w = Math.max(p.before, p.after);
    if (alt && w - chanceFor(second.score, side) >= 6) {
      body.push(this.say(`Başka hiçbir hamle bu kadarını vermiyordu: ${sanOf(alt)} ile ${y('rakibin kazanma şansı', 'kazanma şansın')} %${Math.round(w)} yerine %${Math.round(chanceFor(second.score, side))} olurdu.`));
    }
    return { head: `${tr.cap(tr.piece(gift.piece.piece.t))} fedası`, body, ...(why ? { why } : {}) };
  }
}

/** Winning chance of White in every position, `null` where the engine has not been. */
export function chances(scene: Scene): (number | null)[] {
  return scene.positions.map((pos, i) => chanceAt(pos, scene.review.lines[i], 'w'));
}
/** The motif of every mistake, to be stored with the review for the personal report. */
export function withMotifs(review: Review): Review {
  const scene = sceneOf(review);
  return {
    ...review,
    plies: review.plies.map((p, i): PlyReview => {
      const motif = isError(p.cls) ? explain(scene, i, colorOf(review, i)).motif : undefined;
      return motif ? { ...p, motif } : p;
    }),
  };
}
/** Two hints for "find the better move": first the piece, then the square. */
export function hints(scene: Scene, ply: number): [string, string] {
  const b = walk(scene.positions[ply]!, scene.review.lines[ply]?.[0]?.pv.slice(0, 1) ?? [])[0];
  if (!b) return ['', ''];
  return [
    b.move.piece.t === 'k' ? 'Bu kez iş şahında.' : `${tr.onWhich(sq(b.move.from))} ${tr.piece(b.move.piece.t, 'dat', 'yours')} bak.`,
    castles(b) ? 'Rok yapmayı düşün.' : `Hedef kare ${sq(b.move.to)}.`,
  ];
}
