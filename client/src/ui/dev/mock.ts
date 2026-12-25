/**
 * Development only: the whole server in the browser, so every screen opens by URL.
 *
 *   ?mock=giris | kapilar (the two doors) | lobi | lobi-bos | masa | oyun | sonuc | kopuk | yok | bitti | kapali
 *   &mod=istaka  &n=5  &takim=2v2  &uzun (long names)  &adlar (names for pictures)  &duz (flat table)
 *   &misafir (not the host)  &izle (spectator)  &tek (nobody moves but me; with &saat the clock still runs)  &sure=5000 (turn length)
 *   &ileri=5 (bots play up to that round, or wave in Çaydanlık, before you see anything)
 *   &durum=bekle | sah | mat (I am mated after 5 s) | rakip-sah | elendi | botlar (only bots left) | uzakta | dalga | taht | catlak | hazir | tepki
 *       | dolu (my rack is full: four power tiles, every kind of prisoner, two planned moves; scripts/layout.mjs measures with it)
 *   &kahve=0,2 (these seats drink coffee)  &fal=x (another game id, so other fortunes)
 *   &kadro=tekir,dayi (these bots sit at the table, from the last seat on; in the waiting room at the third)
 *   &yuzsuz (nobody has chosen a character, and I am asked)
 *   &eski (an older server without talk, gestures and orders)
 *   &sohbet (the others talk, throw a slipper, order an ayran, clink glasses)
 *   &gece=zar,taht,esir (a night with this program; &gece alone: four games) &oynanan=2 (so many are behind us)
 *       &planli=4 (so many there were at the first game; with fewer now none counts double)
 *       &gecesonu (it is over; in the lobby a table where one is) &botbirinci (a regular is first) &esit (places are shared)
 *   &bahis (I am out and may bet; with &bahisler the others have bet already; &bahsim=1 I have bet on seat 1 already, &yandi=1,2 these are out as well)  &eskigece (a server from before nights)
 *   &haber (a friend comes in, opens a table, calls me); #davet=ornek-davet opens the door, any other invite is too old
 *   &cozdum | &baktim (the daily puzzle; see daily.ts here)
 *   &son=kazandim | borclu | ikili | takim | coop | coopkayip   (with mock=sonuc)
 */
import {
  applyAction, attackersOf, boardFor, botAction, CAST_IDS, castOf, createGame, FACES, lineFor, lineKey, deflateView, finishNow, legalMoves, MODES, nextWakeAt, setAuto, shiftClock, teamModesFor, teamOf, tick, viewFor,
  type CastId, type ChatLine, type ClientMsg, type FaceId, type DrinkKind, type SeatExtras, type SocialClientMsg, type SocialServerMsg, type GameEvent, type GameResult, type GameState, type LobbyClientMsg, type LobbyServerMsg, type ModeId,
  type LedgerRow, type RoomView, type ServerMsg, type TeamMode,
} from '@shared';
import type { ClassicTable, GamePage, GameSummary } from '@shared/classic/net';
import type { GamePlayer } from '@shared/classic/types';
import { betWin, countsDouble, drawProgram, nightBill, nightRows, NIGHT, whoOf, type NightView } from '@shared/night';
import { context, refreshChecks } from '@shared/rules';
import { backend, type Wire } from '../../net/backend';
import { answerDaily } from './daily';

const q = new URLSearchParams(location.search);
const state = q.get('mock') ?? 'lobi';
const mode = (q.get('mod') ?? 'meydan') as ModeId;
const count = Number(q.get('n') ?? 4);
const takim = (q.get('takim') ?? 'ffa') as TeamMode;
const durum = q.get('durum');
const names = q.has('uzun')
  ? ['Pamukkaleli', 'Karabatakcan', 'Gümüşservi', 'Çınaraltıbeyi', 'Su', 'Yıldızparmak']
  : q.has('adlar') ? ['Ada', 'Deniz', 'Ege', 'Defne', 'Kerem', 'Lale']
  : ['Oyuncu 1', 'Oyuncu 2', 'Oyuncu 3', 'Oyuncu 4', 'Oyuncu 5', 'Oyuncu 6'];
const ids = names.map((_, i) => `p${i + 1}`);
const mine = q.has('izle') ? 'p6' : 'p1';
/** The characters of the players; an older server knows nothing of them. */
const faces: Record<string, FaceId | null> = Object.fromEntries(ids.map((id, i) => [id, q.has('yuzsuz') || i === 2 ? null : FACES[i * 2]!]));
const looks = (id: string | null) => (q.has('eski') || !id ? {} : { face: faces[id] ?? null });
const cast = (q.get('kadro')?.split(',') ?? []).filter((x): x is CastId => CAST_IDS.includes(x as CastId));
/** `&eski`: a server from before talk, gestures and rounds of drinks. */
const EXTRAS = (q.has('eski') ? {} : { offer: null, simit: null }) as SeatExtras;
const clone = <T>(x: T): T => structuredClone(x);
const nights = !q.has('eski') && !q.has('eskigece');

/** `&gece`: the night so far. Its games end in an order that is always the same for the same address. */
function nightOf(seats: RoomView['seats']): NightView | null {
  if (!q.has('gece')) return null;
  const program = (q.get('gece') || 'simsek,esir,meydan,zar').split(',') as ModeId[];
  const played = q.has('gecesonu') ? program.length : Number(q.get('oynanan') ?? 0);
  const n: NightView = { id: 'gece', program, games: [], people: {}, planned: Number(q.get('planli') ?? (played ? program.length : 0)), over: false, bill: null };
  for (const s of seats) if (s.playerId || s.cast) n.people[whoOf(s)] = { name: s.name!, playerId: s.playerId, ...(s.cast ? { cast: s.cast } : {}), ...(s.face !== undefined ? { face: s.face } : {}) };
  for (let g = 0; g < played; g++) endGame(n, seats, `el${g}`, g);
  if (q.has('gecesonu')) { n.over = true; n.bill = nightBill(n); }
  return n;
}
function endGame(n: NightView, seats: { seat: number; playerId: string | null; cast?: CastId }[], gameId: string, g: number): void {
  seats = seats.filter((s) => s.playerId || s.cast).map((s, seat) => ({ ...s, seat }));
  const count = seats.length;
  const place = (seat: number) => (q.has('esit') ? 1 + ((seat + g) % 2) * Math.ceil(count / 2) : 1 + ((q.has('botbirinci') ? count - 1 - seat : seat * (g % 2 ? 2 : 1) + g) % count));
  const used = new Set<number>();
  const placements = seats.map(({ seat }) => { let p = place(seat); while (!q.has('esit') && used.has(p)) p = (p % count) + 1; used.add(p); return { seat, place: p, score: 0 }; });
  const double = countsDouble(n, g);
  n.games.push({ gameId, mode: n.program[g]!, double, rows: nightRows({ placements, winners: placements.filter((p) => p.place === 1).map((p) => p.seat) }, (seat) => whoOf(seats[seat]!), double) });
}

class MockWire implements Wire {
  onopen: Wire['onopen'] = null;
  onmessage: Wire['onmessage'] = null;
  onclose: Wire['onclose'] = null;
  open = true;
  constructor(private readonly hear: (msg: unknown, wire: MockWire) => void) {}
  send(data: string): void { setTimeout(() => this.open && this.hear(JSON.parse(data), this), 50); }
  close(): void { this.open = false; }
  tell(msg: ServerMsg | LobbyServerMsg | SocialServerMsg): void {
    const data = JSON.stringify(msg);
    setTimeout(() => this.open && this.onmessage?.({ data } as MessageEvent), 40);
  }
  drop(code = 1006): void { this.open = false; this.onclose?.({ code } as CloseEvent); }
}

/** Klasik: some games in the archive, against a regular, a friend, somebody from elsewhere, and one between others. */
function shelf(): GamePage {
  const friend = (i: number) => ({ id: ids[i]!, name: names[i]!, ...looks(ids[i]!) });
  const bot = (id: CastId) => ({ name: castOf(id).name, bot: true });
  const one = (n: number, white: GamePlayer, black: GamePlayer, more: Partial<GameSummary>): GameSummary => ({
    id: `ornek${n}`, source: 'friend', white, black, result: '1-0', reason: 'mate', timeControl: { base: 600, increment: 0 }, plies: 61 + n, savedAt: Date.now() - n * 864e5,
    owner: null, side: null, accuracy: null, opening: null, ...more,
  });
  return { games: [
    one(0, friend(0), bot('taksici'), { source: 'bot', owner: friend(0), side: 'w', accuracy: { w: 82, b: 61 } }),
    one(1, bot('emekli'), friend(0), { source: 'bot', owner: friend(0), side: 'b' }), one(2, friend(1), friend(0), { result: '1/2-1/2' }),
    one(3, { name: 'Misafir 81' }, friend(0), { source: 'import', result: '0-1', side: 'b', owner: friend(0) }), one(4, friend(3), friend(2), { accuracy: { w: 77, b: 70 } }),
  ], next: null };
}
const standings = (): ClassicTable => ({
  players: names.map((name, i) => ({ id: ids[i]!, name, ...looks(ids[i]!), elo: 1200 + [40, 95, -30, 12, 0, 0][i]!, games: [5, 9, 4, 2, 0, 0][i]!, wins: 1, draws: 1, losses: 1, results: [12, 31, 4, 2, 0, 0][i]!, grade: [4, 5, null, 2, null, null][i]! })),
  duels: [{ a: 'p1', b: 'p2', aWins: 2, bWins: 3, draws: 1 }],
});

export function install(): void {
  let inside = state !== 'giris';
  if (location.pathname === '/' && ['lobi', 'lobi-bos'].includes(state)) {
    history.replaceState(null, '', `/arcade${location.search}`);
    dispatchEvent(new PopStateEvent('popstate'));
  }
  if (!location.pathname.startsWith('/masa/') && ['masa', 'oyun', 'sonuc', 'kopuk', 'yok'].includes(state)) {
    history.replaceState(null, '', `/masa/ÇAY7K${location.search}`.replace('Ç', 'C'));
    dispatchEvent(new PopStateEvent('popstate'));
  }

  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  backend.request = async (path, init) => {
    await new Promise((done) => setTimeout(done, 80));
    if (state === 'kapali') throw new TypeError('offline');
    if (path === '/api/me') return inside ? json({ me: { id: mine, name: names[ids.indexOf(mine)], ...looks(mine) }, invite: 'ornek-davet' }) : json({ error: 'Önce giriş yap.' }, 401);
    if (path === '/api/logout') { inside = false; return json({ ok: true }); }
    if (path === '/api/login') {
      const { code, invite, playerId } = JSON.parse(init!.body as string) as { code?: string; invite?: string; playerId?: string };
      if (invite && invite !== 'ornek-davet') return json({ error: 'Bu davetin süresi dolmuş. Arkadaşından yenisini iste.' }, 401);
      if (!invite && code !== 'cay') return json({ error: 'Kod tutmadı. Gruptan doğrusunu iste.' }, 403);
      if (!playerId) return json({ players: names.map((name, i) => ({ id: ids[i], name, taken: i === 2 || i === 4, ...looks(ids[i]!) })) });
      inside = true;
      return json({ me: { id: playerId, name: names[ids.indexOf(playerId)], ...looks(playerId) }, invite: 'ornek-davet' });
    }
    if (path.startsWith('/api/klasik/games?')) return json(shelf());
    if (path === '/api/klasik/table') return json(standings());
    const daily = answerDaily(path, init?.body as string | undefined, ids.map((id, i) => ({ id, name: names[i]!, ...looks(id) })));
    if (daily) return json(daily.body, daily.status);
    return json({ error: 'yok' }, state === 'yok' ? 404 : 426);
  };

  backend.open = (path) => {
    const wire: MockWire = new MockWire((msg) => (path.includes('/lobby') ? lobbyHears(msg as LobbyClientMsg, wire) : roomHears(msg as ClientMsg | SocialClientMsg, wire)));
    setTimeout(() => {
      if (state === 'yok') return wire.drop();
      if (path.includes('/room/') && state === 'kopuk' && opened++ > 0) return wire.drop();
      wire.onopen?.(new Event('open'));
      // The session runs out while the lobby is open.
      if (state === 'bitti') { inside = false; return wire.drop(4401); }
      if (path.includes('/lobby')) { wire.tell(lobbyState()); if (q.has('haber')) visitors(wire); }
      else roomOpens(wire);
    }, 60);
    return wire;
  };
  Object.assign(window, { sahte: { kopar: () => seat0?.drop(), oyun: () => game } });
}
let opened = 0;

// ---- lobby ----

function lobbyState(): LobbyServerMsg {
  const empty = state === 'lobi-bos';
  const full = q.has('adlar');
  const teas = empty ? [0, 0, 0, 0, 0, 0] : [3, 11, 0, 5, 7, 1];
  const here = location.pathname.startsWith('/masa/') ? room.seats.map((s) => s.playerId) : [];
  return {
    t: 'lobby', me: { id: mine, name: names[ids.indexOf(mine)]!, ...looks(mine) },
    players: names.map((name, i) => ({ id: ids[i]!, name, ...looks(ids[i]!), online: empty ? i === 0 : full || (i !== 3 && i !== 5), room: here.includes(ids[i]!) ? 'CAY7K' : empty || !i ? null : i < 3 ? 'KAHVE' : full || i === 4 ? 'SEKER' : null })),
    rooms: empty ? [] : [
      { code: 'KAHVE', mode: 'istaka', status: 'waiting', hostName: names[1]!, seated: [names[1]!, names[2]!], seatCount: 4, night: nights ? { game: 2, of: 4, over: false } : null },
      { code: 'SEKER', mode: 'taht', status: 'playing', hostName: names[4]!, seated: [names[4]!, full ? names[3]! : 'Bot Cezve', full ? names[5]! : 'Bot Semaver'], seatCount: 3, night: null },
      ...(nights && q.has('gecesonu') ? [{ code: 'BITTI', mode: 'zar' as const, status: 'over' as const, hostName: names[2]!, seated: [names[2]!], seatCount: 4, night: { game: 2, of: 2, over: true } }] : []),
    ],
    ledger: names.map((name, i) => ({ playerId: ids[i]!, name, games: empty ? 0 : 14 + i, wins: empty ? 0 : [4, 1, 6, 2, 0, 3][i]!, teas: teas[i]! - (q.has('alacakli') && i > 3 ? 9 : 0), ...(nights ? { nights: empty ? 0 : [2, 0, 1, 0, 3, 0][i]! } : {}) })) as LedgerRow[],
    lastNight: empty || !nights ? null : { at: 0, winners: [names[4]!], payers: [names[1]!], teas: 4, games: 4 },
    coopBest: empty ? null : { wave: 6, won: false, names: names.slice(0, 3) },
  };
}
function visitors(wire: MockWire): void {
  const now = lobbyState() as Extract<LobbyServerMsg, { t: 'lobby' }>;
  const host = now.players[3]!;
  setTimeout(() => { host.online = true; host.room = null; wire.tell(now); }, 1500);
  setTimeout(() => { now.rooms.push({ code: 'DEMLK', mode: 'istaka', status: 'waiting', hostName: host.name, seated: [host.name], seatCount: 4, night: null }); host.room = 'DEMLK'; wire.tell(now); }, 5000);
  setTimeout(() => wire.tell({ t: 'invite', from: { id: host.id, name: host.name }, path: '/masa/DEMLK', mode: 'istaka' }), 9000);
}
function lobbyHears(msg: LobbyClientMsg, wire: MockWire): void {
  if (msg.t === 'face') {
    faces[mine] = msg.id;
    for (const s of room.seats) if (s.playerId === mine) s.face = msg.id;
    wire.tell(lobbyState());
    seat0?.tell({ t: 'room', room: clone(room) });
    return;
  }
  if (msg.t !== 'create') return;
  room = freshRoom(msg.mode, 4);
  if (msg.night) room.night = { id: 'gece', program: drawProgram(4, NIGHT.start, [msg.mode]), games: [], people: {}, planned: 0, over: false, bill: null };
  wire.tell({ t: 'created', code: 'CAY7K' });
}

// ---- room ----

let room: RoomView = freshRoom(mode, count);
let game: GameState | null = null;
let seat0: MockWire | null = null;
let seq = 0;
let timers: ReturnType<typeof setTimeout>[] = [];

function freshRoom(m: ModeId, n: number): RoomView {
  const seats = Array.from({ length: n }, (_, seat) => {
    const taken = state !== 'masa' || seat < Math.min(3, n - 1);
    const bot = state === 'masa' && seat === 2 && taken;
    const sits = state === 'masa' ? (bot ? cast[0] : undefined) : cast[n - 1 - seat];
    const spare = !!sits || (q.has('izle') && seat === 5) || (durum === 'botlar' && seat > 0);
    return { seat, playerId: !taken || bot || spare ? null : ids[seat]!, name: !taken ? null : sits ? castOf(sits).short : bot || spare ? 'Bot Cezve' : names[seat]!, ...(sits ? { cast: sits } : {}), ...looks(!taken || bot || spare ? null : ids[seat]!), bot: bot || spare, team: teamOf(m, takim, seat), online: seat !== 1 || state !== 'masa', drink: (q.get('kahve')?.includes(String(seat)) ? 'kahve' : 'cay') as DrinkKind, ...EXTRAS };
  });
  const evening = nightOf(seats);
  const next = evening && !evening.over && state !== 'sonuc' ? evening.program[evening.games.length]! : m;
  return {
    ...((nights ? { night: evening, bets: [], offers: [] } : {}) as Pick<RoomView, 'night' | 'bets' | 'offers'>),
    code: 'CAY7K', gameId: q.get('fal') ?? 'ornek', hostId: q.has('misafir') || q.has('izle') ? 'p2' : mine, status: state === 'masa' || state === 'lobi' ? 'waiting' : 'playing',
    config: { mode: next, board: boardFor(next, n).kind, teams: takim, turnMs: Number(q.get('sure') ?? 20_000), seatCount: n, botPace: 'sakin' },
    seats, bill: { drunk: [], orders: [] }, spectators: q.has('izle') ? [{ playerId: 'p6', name: names[5]! }] : [],
  };
}

function roomOpens(wire: MockWire): void {
  seat0 = wire;
  wire.tell({ t: 'room', room: clone(room) });
  if (room.status === 'waiting') return;
  if (!game) start();
  send([], true);
  if (state === 'kopuk') setTimeout(() => wire.drop(), 900);
  if (q.has('sohbet')) chatter();
  if (durum === 'tepki') {
    const say = () => room.seats.forEach((s, i) => s.playerId && wire.tell({ t: 'emote', playerId: s.playerId, id: (['cay', 'eyvah', 'helal', 'hadi', 'kahkaha', 'nazar'] as const)[i]! }));
    setTimeout(say, 700);
    setInterval(say, 2700);
  }
}

let lineCount = 0;
const social = (msg: SocialServerMsg) => seat0?.tell(msg);
/** What the server would add to the table for drinks and simit, and what the others would do. */
function company(msg: SocialClientMsg, tellRoom: () => void): void {
  const r = room;
  const from = r.seats.findIndex((s) => s.playerId === mine);
  const line = (by: string, name: string, seat: number | null, text: string, more: Partial<ChatLine> = {}): void =>
    social({ t: 'chat', fresh: true, lines: [{ id: ++lineCount, at: Date.now(), by, name, seat, bot: false, scope: 'all', text, ...more }] });
  switch (msg.t) {
    case 'chat': return line(mine, names[ids.indexOf(mine)]!, from < 0 ? null : from, msg.text, msg.team ? { scope: 'team' } : {});
    case 'throw': case 'gesture': return social({ t: 'gesture', from, to: msg.t === 'throw' ? msg.to : null, kind: msg.kind });
    case 'answer': {
      const s = r.seats[from]!;
      if (msg.yes && s.offer) s.drink = s.offer.kind;
      s.offer = null;
      return tellRoom();
    }
    case 'order': {
      const s = r.seats[msg.to]!;
      if (msg.kind === 'simit') s.simit = 6; else s.offer = { from, kind: msg.kind };
      r.bill ??= { drunk: [], orders: [] };
      if (from !== msg.to) r.bill.orders.push({ from, to: msg.to, kind: msg.kind });
      social({ t: 'order', from, to: msg.to, kind: msg.kind });
      tellRoom();
      // The others are polite and drink it.
      if (msg.kind !== 'simit' && msg.to !== from) setTimeout(() => { if (s.offer) { s.drink = s.offer.kind; s.offer = null; tellRoom(); } }, 1500);
    }
  }
}
/** `&sohbet`: the others talk, throw and order all by themselves. */
function chatter(): void {
  const r = room;
  const name = (i: number) => r.seats[i]?.name ?? '';
  const talk: [number, () => void][] = [
    [800, () => social({ t: 'chat', fresh: true, lines: [{ id: ++lineCount, at: 0, by: 'p2', name: name(1), seat: 1, bot: false, scope: 'all', text: 'Çayın soğudu' }] })],
    [2200, () => social({ t: 'gesture', from: 1, to: 0, kind: 'terlik' })],
    [4200, () => { r.seats[0]!.offer = { from: 1, kind: 'ayran' }; social({ t: 'order', from: 1, to: 0, kind: 'ayran' }); seat0?.tell({ t: 'room', room: clone(room) }); }],
    [6500, () => social({ t: 'chat', fresh: true, lines: [{ id: ++lineCount, at: 0, by: 'bot-2', name: name(2), seat: 2, bot: true, scope: 'all', text: 'Vezirini aldım, çayı ben ısmarlarım.' }] })],
    [8500, () => { wireSip(1); social({ t: 'clink', a: 0, b: 1 }); }],
    [10_500, () => social({ t: 'gesture', from: 2, to: null, kind: 'alkis' })],
  ];
  for (const [ms, run] of talk) setTimeout(run, ms);
  for (const s of r.seats) {
    if (!s.cast) continue;
    const speak = (moment: 'hello' | 'capture') => {
      const what = lineFor(s.cast!, moment, [], Math.random())!;
      social({ t: 'chat', fresh: true, lines: [{ id: ++lineCount, at: 0, by: `bot-${s.seat}`, name: s.name!, seat: s.seat, bot: true, scope: 'all', text: what.text, cast: s.cast!, line: lineKey(s.cast!, what) }] });
    };
    setTimeout(() => speak('hello'), 1000 + s.seat * 2500);
    setTimeout(() => speak('capture'), 16_000 + s.seat * 2500);
  }
}
const wireSip = (seat: number) => seat0?.tell({ t: 'sip', seat });

function roomHears(msg: ClientMsg | SocialClientMsg, wire: MockWire): void {
  const tellRoom = () => wire.tell({ t: 'room', room: clone(room) });
  switch (msg.t) {
    case 'ping': wire.tell({ t: 'pong', c: msg.c, now: Date.now() }); return;
    case 'emote': wire.tell({ t: 'emote', playerId: mine, id: msg.id }); return;
    case 'drink': for (const s of room.seats) if (s.playerId === mine) s.drink = msg.kind; return tellRoom();
    case 'sip': {
      const s = room.seats.find((x) => x.playerId === mine)!;
      wire.tell({ t: 'sip', seat: s.seat });
      const r = room;
      r.bill ??= { drunk: [], orders: [] };
      const mineOf = r.bill.drunk.find((d) => d.seat === s.seat) ?? r.bill.drunk[r.bill.drunk.push({ seat: s.seat, items: [] }) - 1]!;
      if (!mineOf.items.some((i) => i.kind === s.drink)) mineOf.items.push({ kind: s.drink, n: 1 });
      if (s.simit) s.simit--;
      return tellRoom();
    }
    case 'chat': case 'throw': case 'gesture': case 'answer': case 'order': return company(msg, tellRoom);
    case 'sit':
      for (const s of room.seats) if (s.playerId === mine) Object.assign(s, { playerId: null, name: null });
      Object.assign(room.seats[msg.seat]!, { playerId: mine, name: names[0]!, bot: false, online: true, cast: undefined, ...looks(mine) });
      return tellRoom();
    case 'stand':
      for (const s of room.seats) if (s.playerId === mine) Object.assign(s, { playerId: null, name: null });
      return tellRoom();
    case 'bot': {
      const who = msg.cast ?? CAST_IDS.filter((x) => !room.seats.some((s) => s.cast === x))[Math.floor(Math.random() * 11)]!;
      Object.assign(room.seats[msg.seat]!, { bot: msg.on, name: msg.on ? castOf(who).short : null, cast: msg.on ? who : undefined });
      return tellRoom();
    }
    case 'team': room.seats[msg.seat]!.team = msg.team; return tellRoom();
    case 'config': {
      const c = { ...room.config, ...msg.patch };
      c.board = boardFor(c.mode, c.seatCount).kind;
      if (!teamModesFor(c.mode, c.seatCount).includes(c.teams)) {
        wire.tell({ t: 'error', error: 'Bu ayar bu kişi sayısına uymuyor.' });
        return;
      }
      room.config = c;
      room.seats = Array.from({ length: c.seatCount }, (_, seat) => ({
        ...(room.seats[seat] ?? { seat, playerId: null, name: null, bot: false, online: false, drink: 'cay' as const, ...EXTRAS }), team: teamOf(c.mode, c.teams, seat),
      }));
      return tellRoom();
    }
    case 'start': case 'next':
      if (msg.t === 'next') toNext();
      room.status = 'playing';
      if (room.night && !room.night.games.length) room.night.planned = room.night.program.length;
      room.bets = [];
      room.offers = [];
      room.gameId = `oyun${++opened}`;
      tellRoom();
      start();
      return send([], true);
    case 'again':
      room.status = 'waiting';
      game = null;
      timers.forEach(clearTimeout);
      if (room.night?.over) Object.assign(room.night, { games: [], planned: 0, over: false, bill: null });
      toNext();
      return tellRoom();
    case 'night':
      room.night = msg.program && { ...(room.night ?? { id: 'gece', games: [], people: {}, planned: 0, over: false, bill: null }), program: msg.program };
      toNext();
      return tellRoom();
    case 'endNight':
      if (room.night) Object.assign(room.night, { over: true, bill: nightBill(room.night) });
      return tellRoom();
    case 'bet': {
      const seat = room.seats.findIndex((s) => s.playerId === mine);
      room.bets.push({ by: seat, on: msg.on, win: room.offers[0]?.win ?? 1, state: 'open' });
      room.offers = [];
      return tellRoom();
    }
    case 'finish': {
      const ev = game ? finishNow(game, Date.now()) : [];
      if (!ev.length) { wire.tell({ t: 'error', error: 'El daha bitmedi.' }); return; }
      room.status = 'over';
      tellRoom();
      send(ev);
      return run();
    }
    case 'act': {
      if (!game) return;
      const seat = game.seats.find((s) => s.playerId === mine)?.seat;
      if (seat === undefined) return;
      const back = setAuto(game, seat, false);
      const did = applyAction(game, seat, msg.action, Date.now());
      if (!did.ok) wire.tell({ t: 'reject', id: msg.id, error: did.error });
      if (did.ok || back.length) send([...back, ...(did.ok ? did.events : [])]);
      run();
    }
  }
}

// ---- game: the real engine, bots in the other seats ----

/** The mode of the next game follows the program. */
function toNext(): void {
  const n = room.night;
  const m = n && !n.over ? n.program[n.games.length] : undefined;
  if (m) room.config = { ...room.config, mode: m, board: boardFor(m, room.config.seatCount).kind };
}
/** `&bahis`: my king is down, and what the server then sends. */
function betting(g: GameState): void {
  applyAction(g, 0, { type: 'resign' }, Date.now());
  room.offers = [{ seat: 0, until: Date.now() + Number(q.get('bahis') || 60) * 1000, win: betWin(g.seats) }];
  for (const seat of q.get('yandi')?.split(',') ?? []) applyAction(g, Number(seat), { type: 'resign' }, Date.now());
  if (q.has('bahsim')) { room.offers = []; room.bets = [{ by: 0, on: Number(q.get('bahsim')), win: 1, state: g.seats[Number(q.get('bahsim'))]?.alive ? 'open' : 'lost' }]; }
  if (q.has('bahisler')) room.bets.push(...g.seats.filter((s) => s.seat && s.playerId).slice(0, 3).map((s, i) => ({ by: s.seat, on: g.seats.length - 1, win: 3 - i, state: 'open' as const })));
}

function start(): void {
  const { config, seats } = room;
  game = createGame({
    mode: config.mode, board: config.board, teams: config.teams, turnMs: config.turnMs, seed: 7,
    seats: seats.map((s) => ({ seat: s.seat, name: s.name ?? 'Bot Cezve', playerId: s.playerId, bot: !s.playerId, team: s.team, ...(s.cast ? { cast: s.cast } : {}) })),
  }, Date.now());
  if (q.has('ileri')) forward(game, Number(q.get('ileri')));
  pose(game);
  if (q.has('bahis')) { betting(game); seat0?.tell({ t: 'room', room: clone(room) }); }
  run();
}

function send(events: GameEvent[], full = false): void {
  if (!game) return;
  const me = game.seats.find((s) => s.playerId === mine)?.seat ?? null;
  seat0?.tell({ t: 'game', seq: ++seq, now: Date.now(), events, view: deflateView(viewFor(game, me)), full });
}

function run(): void {
  timers.forEach(clearTimeout);
  timers = [];
  if (!game || game.phase === 'over' || state === 'sonuc') return;
  if (q.has('tek') && !q.has('saat')) return;
  const now = Date.now();
  const wake = nextWakeAt(game);
  if (wake !== null) timers.push(setTimeout(() => { const ev = tick(game!, Date.now()); if (ev.length) send(ev); run(); }, Math.max(10, wake - now)));
  if (q.has('tek')) return;
  for (const s of game.seats) {
    if (s.playerId === mine && !s.auto) continue;
    const plan = botAction(game, s.seat, now);
    if (plan) timers.push(setTimeout(() => {
      const again = game && botAction(game, s.seat, Date.now());
      const did = again && applyAction(game!, s.seat, again.action, Date.now());
      if (did?.ok) send(did.events);
      run();
    }, plan.delayMs));
  }
}

/** Lets bots play on in no time. */
function forward(g: GameState, goal: number): void {
  let now = Date.now();
  const there = () => (g.config.mode === 'caydanlik'
    ? g.wave >= goal && g.phase === 'players' && g.pieces.filter((p) => p.owner === -2).length > 11
    : g.round >= goal);
  for (let i = 0; i < 6000 && !there() && g.phase !== 'over'; i++) {
    const next = g.seats.map((s) => ({ seat: s.seat, plan: botAction(g, s.seat, now) })).filter((x) => x.plan)
      .sort((a, b) => a.plan!.delayMs - b.plan!.delayMs)[0];
    const wake = nextWakeAt(g);
    if (next && (wake === null || now + next.plan!.delayMs < wake)) {
      now += next.plan!.delayMs;
      applyAction(g, next.seat, next.plan!.action, now);
    } else if (wake !== null) tick(g, now = Math.max(now, wake));
    else break;
  }
  shiftClock(g, Date.now() - now);
}

/** Puts the game into the situation the URL asks for. */
function pose(g: GameState): void {
  const seats = g.seats;
  const now = Date.now();
  if (durum === 'bekle' && seats[1]) {
    g.turn = 1;
    seats[0]!.deadline = null;
    seats[1].deadline = g.deadline = now + g.config.turnMs * 0.6;
  }
  if (durum === 'uzakta') setAuto(g, 0, true);
  if (durum === 'elendi' || durum === 'botlar') applyAction(g, 0, { type: 'resign' }, now);
  if (durum === 'hazir') for (const s of seats.slice(1, 3)) s.ready = true;
  if (durum === 'sah') {
    // Some room around the king, so that running, blocking and taking are all possible.
    const pawns = g.pieces.filter((p) => p.owner === 0 && p.type === 'P');
    g.pieces = g.pieces.filter((p) => !pawns.includes(p) || pawns.indexOf(p) % 2 === 0);
    threaten(g, 0, 1);
  }
  if (durum === 'rakip-sah') threaten(g, 1, 0);
  if (durum === 'mat') {
    corner(g);
    g.turn = seats.length - 1;
    if (MODES[g.config.mode].tempo === 'turn') setTimeout(() => {
      const plan = botAction(g, seats.length - 1, Date.now());
      const did = plan && applyAction(g, seats.length - 1, plan.action, Date.now());
      if (did?.ok) send(did.events);
      run();
    }, 5000);
  }
  if (durum === 'taht') seats.forEach((s, i) => { s.score = [31, 12, 44, 27, 8, 19][i]!; });
  if (durum === 'dolu') {
    if (g.config.mode === 'istaka') g.hidden.hands[0] = (['cift', 'kalkan', 'isinlan', 'bomba'] as const).map((tile, i) => ({ uid: 900 + i, tile }));
    if (g.racks?.length) g.racks = seats.map((s) => (['Q', 'R', 'B', 'N', 'P', 'P', 'P'] as const).map((type) => ({ type, from: (s.seat + 1) % seats.length })));
    if (g.config.mode === 'gizli') {
      for (const p of g.pieces.filter((x) => x.owner === 0 && x.type === 'P').slice(0, 2)) applyAction(g, 0, { type: 'move', piece: p.id, to: legalMoves(g, p.id, now)[0]! }, now);
    }
  }
  if (durum === 'dalga') { g.wave = 4; g.potHp = 3; }
  if (durum === 'catlak') {
    const rim = Math.max(...g.board.cells.map((c) => c.ring));
    g.cracked = g.board.cells.filter((c) => c.ring === rim).map((c) => c.id);
    g.round = 6;
    g.crackFallsAt = MODES[g.config.mode].tempo === 'realtime' ? now + 9000 : 7;
  }
  refreshChecks(context(g, now));
  if (state === 'sonuc') finish(g);
}

const kingCell = (g: GameState, seat: number) => g.pieces.find((p) => p.owner === seat && p.type === 'K')!.cell!;
const escapes = (g: GameState, seat: number) => {
  refreshChecks(context(g, Date.now()));
  return g.pieces.filter((p) => p.owner === seat && legalMoves(g, p.id, Date.now()).length);
};

/** Moves one piece of `by` to where it gives check, leaving as many ways out as the position allows. */
function threaten(g: GameState, seat: number, by: number): void {
  const king = kingCell(g, seat);
  let best = { cell: -1, piece: g.pieces[0]!, score: 0 };
  for (const type of ['B', 'R', 'Q', 'N'] as const) {
    const piece = g.pieces.find((p) => p.owner === by && p.type === type);
    if (!piece) continue;
    const was = piece.cell;
    for (const { id } of g.board.cells) {
      if (g.pieces.some((p) => p.cell === id) || g.holes.includes(id)) continue;
      piece.cell = id;
      if (!attackersOf(g, king, seat).includes(piece.id)) continue;
      const score = 1 + new Set(escapes(g, seat).map((p) => p.type)).size;
      if (score > best.score) best = { cell: id, piece, score };
    }
    piece.cell = was;
  }
  if (best.score) best.piece.cell = best.cell;
}

/** My king with two pawns against pieces set at random, until nothing helps any more. */
function corner(g: GameState): void {
  const king = kingCell(g, 0);
  const pawns = g.pieces.filter((p) => p.owner === 0 && p.type === 'P').slice(0, 2);
  g.pieces = g.pieces.filter((p) => p.owner !== 0 || p.type === 'K' || pawns.includes(p));
  const hunters = (['Q', 'R', 'N'] as const).map((type) => g.pieces.find((p) => p.owner === 1 && p.type === type)!);
  const free = g.board.cells.filter((c) => !g.pieces.some((p) => p.cell === c.id)).map((c) => c.id);
  for (let i = 0; i < 20_000; i++) {
    const cells = new Set(hunters.map(() => free[Math.floor(Math.random() * free.length)]!));
    if (cells.size < hunters.length) continue;
    hunters.forEach((p, n) => { p.cell = [...cells][n]!; });
    if (attackersOf(g, king, 0).length && !escapes(g, 0).length) return;
  }
}

function finish(g: GameState): void {
  const son = q.get('son') ?? 'kazandim';
  const order = son === 'borclu' ? [...g.seats].reverse() : [...g.seats];
  const coop = son.startsWith('coop') ? { won: son === 'coop', wave: 6 } : null;
  const teams = g.config.teams !== 'ffa';
  const placements = order.map((s, i) => ({ seat: s.seat, place: teams ? (s.team === 0 ? 1 : 2) : i + 1, score: [41, 27, 19, 12, 6, 2][i]! }));
  const last = placements.at(-1)!.place;
  const result: GameResult = {
    placements: placements.sort((a, b) => a.place - b.place), winners: placements.filter((p) => p.place === 1).map((p) => p.seat),
    tea: coop ? (coop.won ? [] : g.seats.map((s) => s.seat)) : son === 'ikili' ? placements.slice(-2).map((p) => p.seat) : placements.filter((p) => p.place === last).map((p) => p.seat),
    coop, reason: coop ? 'coop' : 'last',
  };
  g.phase = 'over';
  g.turn = null;
  g.result = result;
  room.status = 'over';
  if (room.night && !room.night.over) {
    const n = room.night;
    const double = countsDouble(n);
    n.games.push({ gameId: room.gameId, mode: g.config.mode, double, rows: nightRows(result, (seat) => whoOf(room.seats[seat]!), double) });
    if (n.games.length === n.program.length) { n.over = true; n.bill = nightBill(n); }
  }
  if (q.has('bahisler')) room.bets = [{ by: 2, on: 0, win: 2, state: 'won' }, { by: 1, on: 3 % g.seats.length, win: 1, state: 'lost' }];
  seat0?.tell({ t: 'room', room: clone(room) });
}
