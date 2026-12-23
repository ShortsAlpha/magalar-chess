import { DurableObject } from 'cloudflare:workers';
import {
  applyAction, BET_MS, bestPeople, betWin, boardFor, CAST_IDS, castOf, countsDouble, createGame, deflateView, DEFAULT_BOT_PACE, DEFAULT_TURN_MS, drawProgram, finishNow,
  hasBets, humansOut, MODES, nextWakeAt, nightBill, nightRows, nightTable, programProblem, sidesLeft, whoOf, Pacer, setAuto, shiftClock, teamModesFor, teamOf, tick, viewFor,
  lineKey, type Action, type Bet, type BetOffer, type CastId, type ChatLine, type ClientMsg, type DrinkKind, type GameEvent, type GameState, type ModeId, type NightView, type RoomConfig, type RoomSummary,
  type RoomView, type Seat, type ServerMsg,
} from '@shared';
import { Chat, tidy } from './chat';
import { Faces, type FaceList } from './faces';
import { hangUp, isClosed, lobbyOf, nameOf, PLAYER_HEADER, send, type Env } from './env';
import type { BetsReport, GameReport, NightReport } from './lobby';
import { MAX_MESSAGE, parseMessage } from './messages';
import { billOf, emptyTab, extrasOf, Rounds, type Outcome, type Tab } from './rounds';
import { FORMER, reviveConfig, reviveGame, saveGame, type SavedGame } from './saved';
import { Talkers, type Remark } from './talkers';

const SECOND = 1_000;
/** A reload should cost nobody the host role, a longer absence should not hold up a running game. */
const HOST_GRACE_MS = 10 * SECOND;
const OFFLINE_MS = 30 * SECOND;
/** Before a game there is no hurry: people leave the page to send the link around. */
const WAITING_GRACE_MS = 3 * 60 * SECOND;
const EMPTY_ROOM_MS = 10 * 60 * SECOND;
/** With a night under way: long enough for a meal. */
const EMPTY_NIGHT_MS = 2 * 60 * 60 * SECOND;
/** Clients ping every 10 s, but browsers slow a hidden tab down to once a minute. After this a socket is dead. */
const SILENT_MS = 90 * SECOND;
/** In a realtime game they ping every 5 s, and whoever goes quiet counts as away; the socket stays open. */
const REALTIME_SILENT_MS = 15 * SECOND;
/** In a realtime game a bot takes over from a human who has not made a move for this long. */
const REALTIME_IDLE_MS = 45 * SECOND;
/** While a game runs, an alarm brings the object back should it be evicted or redeployed. */
const HEARTBEAT_MS = 20 * SECOND;
/** Realtime games change several times a second; losing a few seconds beats writing each change. */
const REALTIME_SAVE_MS = 5 * SECOND;

/** Messages a socket may send: a burst, then a steady rate. */
const BURST = 40;
const PER_SECOND = 15;
const EMOTE_GAP_MS = 500;
/** A bot speaks once people have seen what it is about, and looks at a tray before it takes the glass. */
const REMARK_MS = 1_600;
const BOT_TAKES_MS = 2_500;

type Report = GameReport | BetsReport | NightReport;
const idOf = (x: Report): string => ('nightId' in x ? x.nightId : 'betsOf' in x ? `bets ${x.betsOf}` : x.gameId);

/** `cast`: who the bot on this chair is. */
interface SeatPlan { playerId: string | null; bot: boolean; team: number; cast?: CastId }
/** Someone at the table, seated or watching. `offAt` is when their last connection went away. */
interface Person { id: string; since: number; offAt: number | null }
interface RoomState {
  code: string;
  hostId: string;
  config: RoomConfig;
  status: RoomView['status'];
  seats: SeatPlan[];
  people: Person[];
  seq: number;
  emptySince: number | null;
  gameId: string;
  /** Results the lobby has not confirmed yet: of games, their bets, and a night. */
  reports: Report[];
  /** The first game among them, where the version before the nights looks for it, should we have to go back to that. */
  report?: GameReport | null;
  /** Without the faces, which belong to the view. */
  night?: NightView | null;
  /** Of the running or last game. */
  bets?: Bet[];
  /** The game that `bets` and `outs` are about, and the last one started for the night: that version starts games without them. */
  betsOn?: string;
  /** Seats that have given up in that game: they do not bet. */
  gaveUp?: Seat[];
  /** The game whose bets have been decided and handed over. */
  betsDone?: string;
  nightGame?: string;
  /** When each side went out, by team. Moves on with the game's clock after a pause. */
  outs?: Record<number, number>;
  /** What people asked to drink, by player; tea for everyone else. */
  drinks?: Record<string, DrinkKind>;
  tab?: Tab;
}
interface Conn { tokens: number; at: number; heard: number; emoteAt: number }

/** One table: seats, settings, and the authoritative game. */
export class Room extends DurableObject<Env> {
  private room: RoomState | null;
  private game: GameState | null = null;
  private readonly conns = new Map<WebSocket, Conn>();
  private readonly bots = new Pacer();
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Set while nobody is connected (or right after a restart): game time stands still. */
  private pausedAt: number | null = null;
  private savedAt = 0;
  private alarmAt: number | null = null;
  private toldLobby = '';
  /** When results were last sent to the lobby. */
  private reportedAt = 0;
  /** Realtime: when each human last did something in the game. */
  private readonly actedAt = new Map<string, number>();
  private readonly rounds = new Rounds();
  /** The offers everybody has been told about. */
  private shownOffers = '[]';
  private readonly talkers = new Talkers();
  private readonly chat: Chat;
  private readonly faces: Faces;
  private readonly scale: number;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.scale = Number(env.WAIT_SCALE ?? 1);
    this.chat = new Chat(ctx.storage.kv);
    this.faces = new Faces(ctx.storage.kv);
    this.room = ctx.storage.kv.get<RoomState>('room') ?? null;
    if (!this.room) return;
    this.room.config = reviveConfig(this.room.config);
    const { report } = this.room;
    this.room.reports ??= [];
    if (report && !this.room.reports.some((x) => idOf(x) === report.gameId)) this.room.reports.push(report);
    this.room.seats.forEach((s, i) => { if (s.bot) s.cast ??= FORMER[i]!; });
    const saved = ctx.storage.kv.get<SavedGame>('game');
    this.game = reviveGame(saved);
    if (this.game) {
      if (this.playing) this.pausedAt = saved!.at;
    } else {
      this.room.status = 'waiting';
      this.setBoard();
    }
    this.catchUp();
    const now = Date.now();
    const lost = this.room.people.filter((p) => p.offAt === null && !this.socketsOf(p.id).length);
    for (const p of lost) p.offAt = now;
    if (this.anyoneOnline()) this.resume(now);
    else if (this.room.emptySince === null) this.room.emptySince = now;
    // Saved, because the object may be evicted and start over many times before the wait is up.
    if (lost.length) this.saveRoom();
  }

  /** Puts right what the version before the nights may have left: it plays on, but knows neither bets nor a program. */
  private catchUp(): void {
    const room = this.room!;
    const result = this.game?.result;
    if (!this.game || room.betsOn !== room.gameId) {
      this.clearBets();
      // Nobody noted how those went out who are out already.
      if (this.playing && this.noteOut(0)) this.saveRoom();
    } else if (room.status === 'over' && result && room.betsDone !== room.gameId) {
      // On points means that somebody may have ended it.
      if (result.reason === 'points') this.voidBets(null);
      this.settleBets();
      this.saveRoom();
    }
    if (room.status === 'waiting') this.followProgram();
  }

  private get playing(): boolean {
    return this.room?.status === 'playing' && this.game !== null;
  }

  private get realtime(): boolean {
    return this.playing && MODES[this.game!.config.mode].tempo === 'realtime';
  }

  private get hostGrace(): number {
    return (this.room!.status === 'waiting' ? WAITING_GRACE_MS : HOST_GRACE_MS) * this.scale;
  }

  private get seatGrace(): number {
    return (this.room!.status === 'waiting' ? WAITING_GRACE_MS : OFFLINE_MS) * this.scale;
  }

  /** How long the table waits for somebody to come back. */
  private get emptyFor(): number {
    const { night, status } = this.room!;
    const underWay = night && !night.over && (night.games.length > 0 || status === 'playing');
    return (underWay ? EMPTY_NIGHT_MS : EMPTY_ROOM_MS) * this.scale;
  }

  // ---- called by the lobby ----

  open(code: string, hostId: string, mode: ModeId, night = false): void {
    if (this.room) return;
    const now = Date.now();
    this.room = {
      code, hostId, status: 'waiting', seats: [], people: [{ id: hostId, since: now, offAt: now }], seq: 0, emptySince: now, gameId: '',
      reports: [],
      config: { mode, seatCount: 4, board: boardFor(mode, 4).kind, teams: 'ffa', turnMs: DEFAULT_TURN_MS, botPace: DEFAULT_BOT_PACE },
    };
    this.fitSeats();
    if (night) this.room.night = this.newNight(drawProgram(4, undefined, [mode]));
    this.room.seats[0]!.playerId = hostId;
    this.changed();
    this.run();
  }

  /** The characters people have chosen, whenever one of them changes. */
  setFaces(list: FaceList): void {
    if (this.room && this.faces.take(list)) this.sayAll({ t: 'room', room: this.view() });
  }

  // ---- sockets ----

  override async fetch(request: Request): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    const response = new Response(null, { status: 101, webSocket: client });
    const { room } = this;
    if (!room) {
      hangUp(server, 4404, 'Böyle bir masa yok.');
      return response;
    }
    const now = Date.now();
    const id = request.headers.get(PLAYER_HEADER)!;
    server.serializeAttachment(id);
    this.connOf(server, now);

    const person = room.people.find((p) => p.id === id);
    const wasAway = person !== undefined && person.offAt !== null;
    if (person) person.offAt = null;
    else room.people.push({ id, since: now, offAt: null });
    room.emptySince = null;
    this.actedAt.set(id, now);
    const paused = this.pausedAt !== null;
    this.resume(now);
    // Coming back takes the seat back from the bot; whoever sat here idle has to do something first.
    const seat = this.seatOf(id);
    let events: GameEvent[] = [];
    if (this.playing && seat !== null && wasAway) events = setAuto(this.game!, seat, false);
    this.passHostOn(now);

    this.say(server, { t: 'room', room: this.view() });
    if (this.game) {
      this.say(server, {
        t: 'game', seq: room.seq, now, events: [], view: deflateView(viewFor(this.game, seat)), full: true,
      });
    }
    this.say(server, { t: 'chat', lines: this.chat.heardBy((line) => this.mayHear(id, line)), fresh: false });
    this.changed();
    if (events.length || paused) this.publish(events, now, paused);
    this.run();
    this.ctx.waitUntil(lobbyOf(this.env).faces().then((list) => this.setFaces(list), () => undefined));
    return response;
  }

  override webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): void {
    const now = Date.now();
    const id = ws.deserializeAttachment() as string | null;
    if (!this.room || id === null) return hangUp(ws, 4404);

    const conn = this.connOf(ws, now);
    conn.heard = now;
    conn.tokens = Math.min(BURST, conn.tokens + ((now - conn.at) / SECOND) * PER_SECOND);
    conn.at = now;
    if (--conn.tokens < 0) {
      if (conn.tokens < -BURST * 4) hangUp(ws, 1008);
      else if (conn.tokens > -2) this.refuse(ws, 'Biraz yavaşla.');
      return;
    }
    this.heardFrom(id, now);
    const msg = typeof message === 'string' && message.length <= MAX_MESSAGE ? parseMessage(message) : null;
    if (!msg) return this.refuse(ws, 'Bu mesaj anlaşılmadı.');
    try {
      this.handle(ws, conn, id, msg, now);
    } catch (e) {
      console.error(e);
      this.refuse(ws, 'Bu olmadı. Sayfayı yenileyip yeniden dene.');
    }
    // After a restart the first message gets the game going again.
    if (this.playing && this.timer === undefined) this.run();
  }

  override webSocketClose(ws: WebSocket): void {
    hangUp(ws, 1000);
    this.gone(ws);
  }

  override webSocketError(ws: WebSocket): void {
    this.gone(ws);
  }

  private gone(ws: WebSocket): void {
    this.conns.delete(ws);
    const id = ws.deserializeAttachment() as string | null;
    if (!this.room || id === null || this.socketsOf(id, ws).length) return;
    if (this.markAway(id, Date.now())) this.run();
  }

  private markAway(id: string, now: number): boolean {
    const room = this.room!;
    const person = room.people.find((p) => p.id === id);
    if (!person || person.offAt !== null) return false;
    person.offAt = now;
    if (!this.anyoneOnline()) {
      room.emptySince = now;
      if (this.playing) this.pausedAt = now;
      this.save(now);
    }
    this.changed();
    return true;
  }

  /** A socket that had gone quiet speaks again. A bot in the seat stays until its human makes a move. */
  private heardFrom(id: string, now: number): void {
    const room = this.room!;
    const person = room.people.find((p) => p.id === id);
    if (person && person.offAt === null) return;
    if (person) person.offAt = null;
    else room.people.push({ id, since: now, offAt: null });
    room.emptySince = null;
    const paused = this.pausedAt !== null;
    this.resume(now);
    this.changed();
    // All times have moved, so everyone needs the state again.
    if (paused) this.publish([], now, true);
    this.run();
  }

  // ---- messages ----

  private handle(ws: WebSocket, conn: Conn, id: string, msg: ClientMsg, now: number): void {
    const room = this.room!;
    switch (msg.t) {
      case 'ping':
        return this.say(ws, { t: 'pong', c: msg.c, now });
      case 'emote':
        if (now - conn.emoteAt < EMOTE_GAP_MS) return;
        conn.emoteAt = now;
        return this.sayAll({ t: 'emote', playerId: id, id: msg.id });
      case 'drink':
        if ((room.drinks?.[id] ?? 'cay') === msg.kind) return;
        room.drinks = { ...room.drinks, [id]: msg.kind };
        return this.changed();
      case 'sip': {
        const seat = this.seatOf(id);
        const done = seat === null ? null : this.rounds.sip(this.tab, id, seat, this.drinkOf(id), now);
        if (seat === null || !done) return;
        this.sayAll({ t: 'sip', seat });
        for (const news of done.news ?? []) this.sayAll(news);
        // Not worth a write: the next one takes it along.
        if (done.changed) this.sayAll({ t: 'room', room: this.view() });
        return;
      }
      case 'chat':
        return this.speak(ws, id, msg.text, msg.team === true, now);
      case 'order':
      case 'answer':
      case 'throw':
      case 'gesture':
        return this.serve(ws, id, msg, now);
      case 'act':
        return this.act(ws, id, msg.id, msg.action, now);
      case 'finish':
        if (!this.playing) return this.refuse(ws, 'Şu an oyun yok.');
        if (this.seatOf(id) === null) return this.refuse(ws, 'Bu elde izleyicisin.');
        this.advance(now);
        if (!this.playing) return;
        if (!humansOut(this.game!)) return this.refuse(ws, 'Oyunda hâlâ biri var, bitirmek için onu bekle.');
        this.voidBets(id);
        return this.publish(finishNow(this.game!, now), now);
      case 'bet': {
        const error = this.bet(id, msg.on, now);
        if (error) this.refuse(ws, error);
        return;
      }
      case 'sit': {
        const seat = room.seats[msg.seat];
        if (room.status !== 'waiting') return this.refuse(ws, 'Oyun sürerken yer değiştiremezsin.');
        if (!seat || (seat.playerId !== null && seat.playerId !== id)) return this.refuse(ws, 'Bu koltuk dolu, başka birine otur.');
        for (const s of room.seats) if (s.playerId === id) s.playerId = null;
        seat.playerId = id;
        seat.bot = false;
        delete seat.cast;
        return this.changed();
      }
      case 'stand':
        if (room.status !== 'waiting') return this.refuse(ws, 'Oyun sürerken kalkamazsın, istersen çekil.');
        for (const s of room.seats) if (s.playerId === id) s.playerId = null;
        return this.changed();
      default: {
        if (room.hostId !== id) return this.refuse(ws, 'Bunu yalnız masayı kuran yapabilir.');
        const error = this.hostAction(msg, now);
        if (error) this.refuse(ws, error);
      }
    }
  }

  private hostAction(msg: Extract<ClientMsg, { t: 'bot' | 'team' | 'config' | 'start' | 'again' | 'night' | 'next' | 'endNight' }>, now: number): string | null {
    const room = this.room!;
    const { night } = room;
    if (msg.t === 'again') {
      // A night can also be ended in the waiting room; from there this is the way to the next one.
      if (room.status !== 'over' && !(room.status === 'waiting' && night?.over)) return 'Bu el daha bitmedi.';
      if (night?.over) room.night = this.newNight(night.program);
      this.clearTable(now);
      this.changed();
      this.run();
      return null;
    }
    if (msg.t === 'next') {
      if (!night) return 'Gece yok, tek el oynuyorsunuz.';
      if (night.over) return 'Gece bitti. Yeni gece başlat.';
      if (room.status === 'playing') return 'Bu el daha bitmedi.';
      if (room.status === 'waiting') return 'Sıradaki el hazır, başlat düğmesine bas.';
      this.clearTable(now);
      const error = this.start(now);
      if (!error) return null;
      this.changed();
      this.run();
      return error;
    }
    if (msg.t === 'endNight') {
      if (!night) return 'Gece yok, tek el oynuyorsunuz.';
      if (night.over) return 'Gece zaten bitti.';
      if (room.status === 'playing') return 'Önce bu el bitsin, sonra geceyi bitir.';
      if (!night.games.length) return 'Daha hiç el oynanmadı. Vazgeçtiysen tek ele dön.';
      this.endNight();
      this.changed();
      this.deliverReports();
      this.run();
      return null;
    }
    if (msg.t === 'night' && room.status === 'over') return 'Önce masayı düzenlemeye geç.';
    if (room.status !== 'waiting') return 'Oyun başladı, ayarlar artık değişmez.';
    switch (msg.t) {
      case 'bot': {
        const seat = room.seats[msg.seat];
        if (!seat) return 'Böyle bir koltuk yok.';
        if (seat.playerId !== null) return 'Bu koltukta biri oturuyor.';
        if (msg.cast && room.seats.some((s) => s !== seat && s.bot && s.cast === msg.cast)) return `${castOf(msg.cast).short} zaten masada.`;
        if (msg.on && seat.bot && !msg.cast) break;
        seat.bot = msg.on;
        if (msg.on) seat.cast = msg.cast ?? this.newcomer();
        else delete seat.cast;
        this.forget(`bot-${msg.seat}`);
        break;
      }
      case 'team': {
        const seat = room.seats[msg.seat];
        const teams = { ffa: 0, '2v2': 2, '3v3': 2, '2v2v2': 3 }[room.config.teams];
        if (!seat || msg.team >= teams) return 'Böyle bir takım yok.';
        seat.team = msg.team;
        break;
      }
      case 'night': {
        const played = night && !night.over ? night.games.map((g) => g.mode) : [];
        if (msg.program === null) {
          if (played.length) return 'Gece başladı. Tek ele dönmek için önce geceyi bitir.';
          room.night = null;
          break;
        }
        const error = programProblem(msg.program, room.config.seatCount, played);
        if (error) return error;
        if (night && !night.over) night.program = msg.program;
        else room.night = this.newNight(msg.program);
        this.followProgram();
        break;
      }
      case 'config': {
        if (night) {
          if (msg.patch.mode !== undefined) return night.over ? 'Gece bitti. Yeni gece başlat ya da tek ele dön.' : 'Gecede modu program belirler. Programı değiştir.';
          const { seatCount } = msg.patch;
          const error = seatCount === undefined || night.over ? null : programProblem(night.program, seatCount, night.games.map((g) => g.mode));
          if (error) return error;
        }
        const error = this.configure(msg.patch);
        if (error) return error;
        break;
      }
      case 'start':
        return this.start(now);
    }
    this.changed();
    return null;
  }

  // ---- a night: section 14 of the design ----

  private newNight(program: ModeId[]): NightView {
    return { id: crypto.randomUUID(), program: [...program], games: [], people: {}, planned: 0, over: false, bill: null };
  }

  /** Back to the waiting room, set for what comes next. */
  private clearTable(now: number): void {
    this.room!.status = 'waiting';
    this.game = null;
    this.ctx.storage.kv.delete('game');
    this.clearBets();
    this.followProgram();
    this.seatOffline(now);
  }

  /** Sets the table for the next game of the program. A mode that needs more seats gets them. */
  private followProgram(): void {
    const { night, config } = this.room!;
    if (!night || night.over) return;
    const rest = night.program.slice(night.games.length);
    const mode = rest[0];
    if (!mode) return;
    const seatCount = Math.max(config.seatCount, ...rest.map((x) => MODES[x].minSeats));
    if (mode === config.mode && seatCount === config.seatCount) return;
    const { seats } = this.room!;
    const [teams, sides] = [config.teams, seats.map((s) => s.team)];
    this.configure({ mode, seatCount });
    // Partners stay partners through the night.
    if (teams !== 'ffa' && config.teams === teams && seats.length === sides.length) seats.forEach((s, i) => { s.team = sides[i]!; });
  }

  /** Writes the game that has just ended into the table of the night. */
  private countGame(night: NightView): void {
    const { seats, result, config } = this.game!;
    for (const { name, playerId, cast } of seats) {
      night.people[whoOf({ playerId, cast })] = { name, playerId, ...(cast ? { cast } : {}) };
    }
    const double = countsDouble(night);
    night.games.push({ gameId: this.room!.gameId, mode: config.mode, double, rows: nightRows(result!, (seat) => whoOf(seats[seat]!), double) });
    if (night.games.length >= night.program.length) this.endNight();
  }

  private endNight(): void {
    const room = this.room!;
    const night = room.night!;
    night.over = true;
    night.bill = nightBill(night);
    // As with single games, the notebook is for evenings among friends.
    if (Object.values(night.people).filter((x) => x.playerId !== null).length < 2) return;
    const first = nightTable(night).filter((r) => r.rank === 1).map((r) => r.who);
    const best = bestPeople(night).filter((who) => first.includes(who));
    room.reports.push({
      nightId: night.id, best, winners: first.map((who) => night.people[who]!.name),
      payers: night.bill?.who ?? [], teas: night.bill?.teas ?? 0, games: night.games.length,
    });
  }

  // ---- tea bets ----

  private clearBets(): void {
    const room = this.room!;
    room.bets = [];
    room.outs = {};
    room.gaveUp = [];
    room.betsOn = room.gameId;
  }

  /** Remembers which sides have gone out, and that bets on them are lost; true when there is a new one. */
  private noteOut(now: number): boolean {
    const { seats, config } = this.game!;
    if (!hasBets(config.mode)) return false;
    const outs = (this.room!.outs ??= {});
    const left = sidesLeft(seats);
    const gone = [...new Set(seats.map((x) => x.team))].filter((team) => !left.includes(team) && outs[team] === undefined);
    for (const team of gone) outs[team] = now;
    for (const bet of this.room!.bets ?? []) if (bet.state === 'open' && gone.includes(seats[bet.on]!.team)) bet.state = 'lost';
    return gone.length > 0;
  }

  private offers(at: number): BetOffer[] {
    if (!this.playing) return [];
    const { bets = [], outs = {}, gaveUp = [] } = this.room!;
    const { seats, phase } = this.game!;
    const now = this.pausedAt ?? at;
    if (phase === 'over' || seats.filter((x) => x.playerId !== null).length < 2 || sidesLeft(seats).length < 2) return [];
    return seats.flatMap(({ seat, playerId, team }) => {
      const until = (outs[team] ?? -Infinity) + BET_MS * this.scale;
      return playerId !== null && until > now && !gaveUp.includes(seat) && !bets.some((x) => x.by === seat) ? [{ seat, until, win: betWin(seats) }] : [];
    });
  }

  private bet(id: string, on: Seat, now: number): string | null {
    if (!this.playing) return 'Şu an oyun yok.';
    // Catch up first: what is over by now cannot be bet on.
    this.advance(now);
    if (!this.playing) return 'Oyun bitti, bahis kapandı.';
    const room = this.room!;
    const { seats, config } = this.game!;
    const me = seats.find((x) => x.playerId === id);
    if (!me) return 'Bu elde izleyicisin, bahse yalnız oynayanlar girer.';
    if (!hasBets(config.mode)) return 'Bu modda bahis yok.';
    if (room.bets?.some((x) => x.by === me.seat)) return 'Bu elde bahsini yaptın, artık değişmez.';
    if (room.gaveUp?.includes(me.seat)) return 'Pes ettin. Bahis yalnız elenenlere açık.';
    const left = sidesLeft(seats);
    if (left.includes(me.team)) return me.alive ? 'Daha oyundasın. Bahis elenince açılır.' : 'Takımın daha oyunda. Bahis o da elenince açılır.';
    const offer = this.offers(now).find((x) => x.seat === me.seat);
    if (!offer) return seats.filter((x) => x.playerId !== null).length < 2 ? 'Bahis için oyunda en az iki kişi olmalı.' : 'Bahis süresi doldu.';
    const target = seats[on];
    if (!target || !left.includes(target.team)) return 'O artık oyunda değil. Hâlâ oynayan birini seç.';
    (room.bets ??= []).push({ by: me.seat, on, win: offer.win, state: 'open' });
    this.save(now);
    this.changed();
    this.run();
    return null;
  }

  /** The game is cut short: whoever does it can see who leads, so their own open bet is lost and those of the others are void. */
  private voidBets(by: string | null): void {
    for (const bet of this.room!.bets ?? []) {
      if (bet.state === 'open') bet.state = by !== null && this.game!.seats[bet.by]!.playerId === by ? 'lost' : 'void';
    }
  }

  /** Decides the bets of the finished game that are still open and notes what all of them change in the notebook. */
  private settleBets(): void {
    const { seats, result } = this.game!;
    const teas: Record<string, number> = {};
    for (const bet of this.room!.bets ?? []) {
      if (bet.state === 'open') bet.state = result!.winners.some((x) => seats[x]!.team === seats[bet.on]!.team) ? 'won' : 'lost';
      if (bet.state !== 'void') teas[seats[bet.by]!.playerId!] = bet.state === 'won' ? -bet.win : 1;
    }
    this.room!.betsDone = this.room!.gameId;
    if (Object.keys(teas).length) this.room!.reports.push({ betsOf: this.room!.gameId, teas });
  }

  /** Takes a patch and brings every other setting in line with it. */
  private configure(patch: Partial<Omit<RoomConfig, 'board'>>): string | null {
    const { config } = this.room!;
    const before = { ...config };
    const { name, minSeats, maxSeats } = MODES[patch.mode ?? config.mode];
    if (patch.mode && isClosed(this.env, patch.mode)) return 'Bu mod daha hazır değil.';
    if (patch.seatCount !== undefined && patch.seatCount < minSeats) return `${name} en az ${minSeats} kişiyle oynanır.`;
    Object.assign(config, patch);
    config.seatCount = Math.min(maxSeats, Math.max(minSeats, config.seatCount));
    this.setBoard();
    if (!teamModesFor(config.mode, config.seatCount).includes(config.teams)) config.teams = 'ffa';
    this.fitSeats(before.teams !== config.teams || before.mode !== config.mode);
    return null;
  }

  private setBoard(): void {
    const { config } = this.room!;
    config.board = boardFor(config.mode, config.seatCount).kind;
  }

  /** Matches the seats to the seat count; people on a seat that goes away move to a free one if there is one. */
  private fitSeats(resetTeams = false): void {
    const { seats, config } = this.room!;
    const { mode, teams, seatCount } = config;
    const homeless = seats.splice(seatCount).filter((s) => s.playerId !== null);
    while (seats.length < seatCount) seats.push({ playerId: null, bot: false, team: teamOf(mode, teams, seats.length) });
    for (const { playerId } of homeless) {
      const free = seats.find((s) => s.playerId === null && !s.bot) ?? seats.find((s) => s.playerId === null);
      if (!free) continue;
      Object.assign(free, { playerId, bot: false });
      delete free.cast;
    }
    if (resetTeams || teams === 'ffa') seats.forEach((s, i) => { s.team = teamOf(mode, teams, i); });
  }

  /** Somebody who is not at the table yet. */
  private newcomer(): CastId {
    const free = CAST_IDS.filter((x) => !this.room!.seats.some((s) => s.bot && s.cast === x));
    return free[Math.floor(Math.random() * free.length)]!;
  }

  /** Somebody else sits here now: glass, simit and bill of the one before go with them. */
  private forget(who: string): void {
    const { tab } = this;
    const room = this.room!;
    if (room.drinks) delete room.drinks[who];
    for (const list of [tab.offers, tab.simit, tab.sips, tab.simits]) delete list[who];
    tab.orders = tab.orders.filter((x) => x.to !== who);
  }

  private start(now: number): string | null {
    const room = this.room!;
    const { config, seats } = room;
    if (room.night?.over) return 'Gece bitti. Yeni gece başlat ya da tek ele dön.';
    const { name, minSeats } = MODES[config.mode];
    if (seats.length < minSeats) return `${name} en az ${minSeats} kişiyle oynanır.`;
    if (seats.some((s) => s.playerId === null && !s.bot)) return 'Boş koltuk var. Bot oturt ya da koltuk sayısını azalt.';
    if (!seats.some((s) => s.playerId !== null)) return 'Oyuna en az bir kişi oturmalı.';
    if (config.teams !== 'ffa') {
      const size = config.teams === '3v3' ? 3 : 2;
      const teams = [...new Set(seats.map((s) => s.team))];
      if (teams.some((t) => seats.filter((s) => s.team === t).length !== size)) return 'Takımlar eşit değil. Her takımda aynı sayıda kişi olmalı.';
    }
    this.game = createGame({
      mode: config.mode, teams: config.teams, turnMs: config.turnMs,
      seed: crypto.getRandomValues(new Int32Array(1))[0]!,
      seats: seats.map((s, seat) => ({
        seat, name: this.seatName(s)!, playerId: s.playerId, bot: s.bot, team: s.team, ...(s.bot && s.cast ? { cast: s.cast } : {}),
      })),
    }, now);
    room.status = 'playing';
    room.gameId = crypto.randomUUID();
    room.tab = emptyTab();
    if (room.night) {
      room.nightGame = room.gameId;
      if (!room.night.games.length) room.night.planned = room.night.program.length;
    }
    this.clearBets();
    this.chat.clear();
    this.sayAll({ t: 'chat', lines: [], fresh: false });
    this.remark(this.talkers.hello(this.game, now));
    this.bots.reset();
    this.actedAt.clear();
    for (const p of room.people) this.actedAt.set(p.id, now);
    this.pausedAt = null;
    this.changed();
    this.publish([], now, true);
    this.save(now);
    this.run();
    return null;
  }

  private act(ws: WebSocket, id: string, msgId: number, action: Action, now: number): void {
    const seat = this.seatOf(id);
    const { game } = this;
    if (!this.playing || !game || seat === null) {
      return this.say(ws, { t: 'reject', id: msgId, error: this.playing ? 'Bu elde izleyicisin.' : 'Şu an oyun yok.' });
    }
    // Catch up first, so a move that arrives after the deadline does not count.
    this.advance(now);
    if (!this.playing) return this.say(ws, { t: 'reject', id: msgId, error: 'Oyun bitti.' });

    this.actedAt.set(id, now);
    // Any sign of life takes the seat back from the bot.
    const back = setAuto(game, seat, false);
    const readyBefore = game.seats.map((s) => s.ready).join();
    this.stir();
    const done = applyAction(game, seat, action, now);
    if (!done.ok) {
      this.say(ws, { t: 'reject', id: msgId, error: done.error });
      if (back.length) this.publish(back, now);
      return this.run();
    }
    if (action.type === 'resign') (this.room!.gaveUp ??= []).push(seat);
    const events = [...back, ...done.events];
    // A secret plan is nobody else's business, not even that there is one.
    const quiet = events.length === 0 && game.phase === 'plan' && game.seats.map((s) => s.ready).join() === readyBefore;
    this.publish(events, now, false, quiet ? id : undefined);
    // Together with the game, which realtime does not save at every step.
    if (action.type === 'resign' && this.playing) this.save(now);
    this.run();
  }

  // ---- talk, drinks and gestures: section 12 of the design, never part of the game ----

  private get tab(): Tab {
    return (this.room!.tab ??= emptyTab());
  }

  /** Who sits where, for everything that belongs to a person and not to a place. */
  private get persons(): (string | null)[] {
    return this.room!.seats.map((s, seat) => s.playerId ?? (s.bot ? `bot-${seat}` : null));
  }

  private drinkOf(who: string | null): DrinkKind {
    if (who === null) return 'cay';
    const cast = who.startsWith('bot-') ? this.room!.seats[Number(who.slice(4))]?.cast : undefined;
    return this.room!.drinks?.[who] ?? (cast ? castOf(cast).drink : 'cay');
  }

  private mayHear(id: string, line: ChatLine): boolean {
    if (line.scope !== 'team' || line.by === id) return true;
    const seat = this.seatOf(id);
    return seat !== null && line.seat !== null && this.room!.seats[seat]!.team === this.room!.seats[line.seat]?.team;
  }

  private speak(ws: WebSocket, id: string, raw: string, team: boolean, now: number): void {
    const text = tidy(raw);
    if (!text) return;
    if (!this.chat.allow(id, now)) return this.refuse(ws, 'Biraz soluklan, sonra yazarsın.');
    const { teams, mode } = this.room!.config;
    const seat = this.seatOf(id);
    const scope = team && seat !== null && teams !== 'ffa' && MODES[mode].tempo !== 'coop' ? 'team' : 'all';
    this.tellChat(this.chat.add({ at: now, by: id, name: nameOf(this.env, id), seat, bot: false, scope, text }));
  }

  private tellChat(line: ChatLine): void {
    for (const ws of this.sockets()) {
      if (this.mayHear(ws.deserializeAttachment() as string, line)) this.say(ws, { t: 'chat', lines: [line], fresh: true });
    }
  }

  private remark(remark: Remark | null): void {
    if (!remark) return;
    const { seat, cast, line } = remark;
    const { gameId } = this.room!;
    setTimeout(() => {
      const plan = this.room?.seats[seat];
      if (!plan?.bot || plan.cast !== cast || this.room!.gameId !== gameId) return;
      this.tellChat(this.chat.add({
        at: Date.now(), by: `bot-${seat}`, name: castOf(cast).short, seat, bot: true, scope: 'all', text: line.text, cast, line: lineKey(cast, line),
      }));
    }, REMARK_MS);
  }

  private serve(ws: WebSocket, id: string, msg: Extract<ClientMsg, { t: 'order' | 'answer' | 'throw' | 'gesture' }>, now: number): void {
    const seat = this.seatOf(id);
    if (seat === null) return this.refuse(ws, 'Bunun için masada oturman gerek.');
    if (msg.t === 'answer') return this.answer(id, msg.yes);
    const { persons } = this;
    const game = this.playing ? this.game : null;
    const done: Outcome = msg.t === 'order'
      ? this.rounds.order(this.tab, persons, seat, msg.to, msg.kind, now)
      : this.rounds.gesture(game, persons, seat, msg.t === 'throw' ? msg.to : null, msg.kind, now);
    if (done.error) return this.refuse(ws, done.error);
    if (done.changed) this.changed();
    for (const news of done.news ?? []) this.sayAll(news);
    if (msg.t !== 'order' || !this.room!.seats[msg.to]!.bot) return;
    const bot = persons[msg.to]!;
    this.remark(this.talkers.thanks(game, msg.to, this.room!.seats[msg.to]!.cast!, now));
    if (msg.kind !== 'simit') setTimeout(() => { if (this.room) this.answer(bot, true); }, BOT_TAKES_MS);
  }

  private answer(who: string, yes: boolean): void {
    const { tab } = this;
    const { drink, changed } = this.rounds.answer(tab, who, yes);
    if (drink) this.room!.drinks = { ...this.room!.drinks, [who]: drink };
    // Nobody hears a bot sip, so its glass goes on the bill when it takes it.
    if (drink && who.startsWith('bot-')) tab.sips[who] = { ...tab.sips[who], [drink]: (tab.sips[who]?.[drink] ?? 0) + 6 };
    if (changed) this.changed();
  }

  // ---- the game loop ----

  /** Brings everything up to date and arranges to be called again when the next thing is due. */
  private run(): void {
    const now = Date.now();
    if (!this.room) return;
    this.checkPeople(now);
    this.advance(now);
    // While a game runs the alarm never comes, so this looks after what the lobby has missed.
    if (this.room.reports.length && now - this.reportedAt >= HEARTBEAT_MS) this.deliverReports();
    // An offer has run out, without anything having happened in the game.
    if (JSON.stringify(this.offers(now)) !== this.shownOffers) this.sayAll({ t: 'room', room: this.view() });
    this.schedule(now);
  }

  /** Fresh randomness for the engine's small generator, which could be worked out from a few open dice. */
  private stir(): void {
    this.game!.hidden.rng ^= crypto.getRandomValues(new Int32Array(1))[0]!;
  }

  /** Runs the engine and the bots up to `now`, one published batch per step. */
  private advance(now: number): void {
    // Bounded, so that a clock that jumped cannot keep one call busy for long; the rest follows at once.
    for (let i = 0; i < 50 && this.playing && this.pausedAt === null; i++) {
      const game = this.game!;
      const wake = nextWakeAt(game);
      const { botPace } = this.room!.config;
      const botAt = this.bots.next(game, now, botPace);
      if (wake !== null && wake <= now && (botAt === null || wake <= botAt)) {
        this.stir();
        const events = tick(game, now);
        // An empty hill is worth nothing, not even a message.
        if (events.length) this.publish(events, now);
      } else if (botAt !== null && botAt <= now) {
        const { seat, action } = this.bots.take(game, now, botPace)!;
        if (!action) continue;
        const readyBefore = game.seats.map((s) => s.ready).join();
        this.stir();
        const done = applyAction(game, seat, action, now);
        if (!done.ok) continue;
        const quiet = !done.events.length && game.seats.map((s) => s.ready).join() === readyBefore;
        this.publish(done.events, now, false, quiet ? (game.seats[seat]!.playerId ?? '') : undefined);
      } else break;
    }
    const waiting = this.playing && this.pausedAt === null ? this.talkers.waitingAt(this.game!) : null;
    if (waiting !== null && waiting <= now) this.remark(this.talkers.waiting(this.game!, now));
  }

  /** Sends the state after a step to everyone, each with their own view; `only` limits it to one player. */
  private publish(events: GameEvent[], now: number, full = false, only?: string): void {
    const room = this.room!;
    const game = this.game!;
    room.seq++;
    this.bots.saw(events, now);
    const texts = new Map<Seat | null, string>();
    for (const ws of this.sockets()) {
      const id = ws.deserializeAttachment() as string;
      if (only !== undefined && id !== only) continue;
      const seat = this.seatOf(id);
      let text = texts.get(seat);
      if (text === undefined) {
        const msg: ServerMsg = { t: 'game', seq: room.seq, now, events, view: deflateView(viewFor(game, seat)), full };
        texts.set(seat, (text = JSON.stringify(msg)));
      }
      send(ws, text);
    }
    if (events.length) this.remark(this.talkers.about(game, events, now));
    if (game.phase === 'over') this.finish(now);
    else if (this.noteOut(now)) {
      // Game and offers are always saved together, so that nobody has bet on a game they are still in.
      this.save(now);
      this.changed();
    } else if (game.config.mode !== 'simsek' && game.config.mode !== 'taht') this.save(now);
    else if (now - this.savedAt >= REALTIME_SAVE_MS) this.save(now);
  }

  private finish(now: number): void {
    const room = this.room!;
    const { seats, result } = this.game!;
    if (room.status !== 'playing' || !result) return;
    room.status = 'over';
    this.bots.reset();
    const human = (seat: Seat) => (seats[seat]!.bot ? null : seats[seat]!.playerId);
    const ids = (list: Seat[]) => list.map(human).filter((x) => x !== null);
    const night = room.night && !room.night.over && room.nightGame === room.gameId ? room.night : null;
    room.reports.push({
      gameId: room.gameId, humans: ids(seats.map((s) => s.seat)), winners: ids(result.winners),
      // A night has one bill, at its end.
      tea: night ? [] : ids(result.tea), coop: result.coop,
    });
    this.settleBets();
    if (night) this.countGame(night);
    this.save(now);
    this.changed();
    this.deliverReports();
  }

  /** The lobby ignores a game or a night it already knows, so trying again is safe. */
  private deliverReports(): void {
    this.reportedAt = Date.now();
    const lobby = lobbyOf(this.env);
    for (const report of this.room?.reports ?? []) {
      this.ctx.waitUntil(
        ('nightId' in report ? lobby.reportNight(report) : 'betsOf' in report ? lobby.reportBets(report) : lobby.report(report)).then(
          () => {
            const { room } = this;
            if (!room?.reports.some((x) => idOf(x) === idOf(report))) return;
            room.reports = room.reports.filter((x) => idOf(x) !== idOf(report));
            this.saveRoom();
          },
          (e: unknown) => console.error('report failed, the next alarm tries again', e),
        ),
      );
    }
  }

  // ---- people ----

  private checkPeople(now: number): void {
    const room = this.room!;
    for (const ws of this.sockets()) {
      if (now - this.connOf(ws, now).heard < SILENT_MS) continue;
      hangUp(ws, 4408);
      this.gone(ws);
    }
    if (this.realtime) {
      for (const p of room.people) {
        const quiet = this.socketsOf(p.id).every((ws) => now - this.connOf(ws, now).heard >= REALTIME_SILENT_MS);
        if (p.offAt === null && quiet) this.markAway(p.id, now);
      }
    }
    let changed = this.passHostOn(now);
    if (room.status !== 'playing') changed = this.seatOffline(now) || changed;
    else if (this.pausedAt === null) {
      for (const p of room.people) {
        const seat = this.seatOf(p.id);
        if (seat === null || !this.game!.seats[seat]!.alive || this.game!.seats[seat]!.auto) continue;
        if (now < this.takeoverAt(p, now)) continue;
        this.publish(setAuto(this.game!, seat, true), now);
      }
    }
    if (changed) this.changed();
  }

  /** When a bot takes over from this person if nothing changes; Infinity when nothing points that way. */
  private takeoverAt(p: Person, now: number): number {
    const gone = p.offAt === null ? Infinity : p.offAt + this.seatGrace;
    if (!this.realtime) return gone;
    const acted = this.actedAt.get(p.id);
    if (acted === undefined) this.actedAt.set(p.id, now);
    return Math.min(gone, (acted ?? now) + REALTIME_IDLE_MS);
  }

  /** Before and after a game, people who have been away for a while lose their seat. */
  private seatOffline(now: number): boolean {
    const room = this.room!;
    if (room.status !== 'waiting') return false;
    const left = room.people.filter((p) => p.offAt !== null && now - p.offAt >= this.seatGrace).map((p) => p.id);
    if (!left.length) return false;
    room.people = room.people.filter((p) => !left.includes(p.id));
    for (const s of room.seats) if (s.playerId !== null && left.includes(s.playerId)) s.playerId = null;
    return true;
  }

  /** Gives the host role to whoever has been here longest once the host has been gone for a while. */
  private passHostOn(now: number): boolean {
    const room = this.room!;
    const host = room.people.find((p) => p.id === room.hostId);
    if (host ? host.offAt === null || now - host.offAt < this.hostGrace : room.people.length === 0) return false;
    const next = room.people.filter((p) => p.offAt === null).sort((a, b) => a.since - b.since)[0];
    if (!next) return false;
    room.hostId = next.id;
    return true;
  }

  private anyoneOnline(): boolean {
    return this.room!.people.some((p) => p.offAt === null);
  }

  /** Continues a paused game as if no time had passed. */
  private resume(now: number): void {
    if (this.pausedAt === null) return;
    const away = Math.max(0, now - this.pausedAt);
    shiftClock(this.game!, away);
    const { outs = {} } = this.room!;
    for (const team of Object.keys(outs)) outs[Number(team)]! += away;
    this.pausedAt = null;
    this.bots.reset();
    // Everyone gets their full grace period from here.
    for (const p of this.room!.people) if (p.offAt !== null) p.offAt = now;
    for (const id of this.actedAt.keys()) this.actedAt.set(id, now);
  }

  // ---- waking up again ----

  private schedule(now: number): void {
    clearTimeout(this.timer ?? null);
    this.timer = undefined;
    const room = this.room!;
    const due: number[] = [];
    const running = this.playing && this.pausedAt === null;
    for (const p of room.people) {
      if (p.offAt !== null && p.id === room.hostId && this.anyoneOnline()) due.push(p.offAt + this.hostGrace);
      if (p.offAt !== null && room.status === 'waiting') due.push(p.offAt + this.seatGrace);
      const seat = running ? this.seatOf(p.id) : null;
      if (seat !== null && this.game!.seats[seat]!.alive && !this.game!.seats[seat]!.auto) due.push(this.takeoverAt(p, now));
    }
    if (this.realtime) {
      const online = this.sockets().map((ws) => this.connOf(ws, now).heard + REALTIME_SILENT_MS);
      due.push(...online.filter((at) => at > now));
    }
    if (room.emptySince !== null) due.push(room.emptySince + this.emptyFor);
    if (room.reports.length) due.push(now + HEARTBEAT_MS);

    if (running) {
      const wake = nextWakeAt(this.game!);
      if (wake !== null) due.push(wake);
      const botAt = this.bots.next(this.game!, now, room.config.botPace);
      if (botAt !== null) due.push(botAt);
      const waiting = this.talkers.waitingAt(this.game!);
      if (waiting !== null) due.push(waiting);
      due.push(...this.offers(now).map((x) => x.until));
      this.timer = setTimeout(() => this.onTimer(), Math.max(0, Math.min(...due, now + HEARTBEAT_MS) - now));
      if (this.alarmAt === null || this.alarmAt < now + HEARTBEAT_MS / 2) this.setAlarm(now + HEARTBEAT_MS);
      return;
    }
    // No timer here: an idle table may hibernate, and the alarm wakes it.
    for (const ws of this.sockets()) due.push(this.connOf(ws, now).heard + SILENT_MS);
    const next = Math.max(now + SECOND, Math.min(...due));
    if (next === Infinity) return;
    // An alarm that comes too early only looks around and sets the next one, which saves writes.
    if (this.alarmAt === null || this.alarmAt > next || this.alarmAt <= now) this.setAlarm(next);
  }

  private onTimer(): void {
    this.timer = undefined;
    try {
      this.run();
    } catch (e) {
      console.error(e);
      this.timer = setTimeout(() => this.onTimer(), 5 * SECOND);
    }
  }

  private setAlarm(at: number): void {
    this.alarmAt = at;
    this.ctx.waitUntil(this.ctx.storage.setAlarm(at));
  }

  override async alarm(): Promise<void> {
    this.alarmAt = null;
    const { room } = this;
    if (!room) return;
    const now = Date.now();
    if (room.emptySince !== null && now - room.emptySince >= this.emptyFor && !room.reports.length) {
      await lobbyOf(this.env).updateRoom(room.code, null, []);
      clearTimeout(this.timer ?? null);
      this.room = null;
      this.game = null;
      this.chat.drop();
      await this.ctx.storage.deleteAll();
      return;
    }
    this.deliverReports();
    this.run();
  }

  // ---- telling and saving ----

  /** After any change to the table itself: save it, show it to everyone here and in the lobby. */
  private changed(): void {
    const room = this.room!;
    this.saveRoom();
    this.sayAll({ t: 'room', room: this.view() });
    const present = room.people.filter((p) => p.offAt === null).map((p) => p.id);
    const { night } = room;
    const summary: RoomSummary = {
      code: room.code, mode: room.config.mode, status: room.status, hostName: nameOf(this.env, room.hostId),
      seated: room.seats.map((s) => this.seatName(s)).filter((x) => x !== null),
      seatCount: room.config.seatCount,
      night: night ? { game: night.games.length + (night.over || room.status === 'over' ? 0 : 1), of: night.program.length, over: night.over } : null,
    };
    const news = JSON.stringify([summary, present]);
    if (news === this.toldLobby) return;
    this.toldLobby = news;
    this.ctx.waitUntil(
      lobbyOf(this.env).updateRoom(room.code, summary, present).catch((e: unknown) => {
        console.error('lobby update failed', e);
        this.toldLobby = '';
      }),
    );
  }

  private saveRoom(): void {
    const room = this.room!;
    room.report = room.reports.find((x) => 'gameId' in x) ?? null;
    this.ctx.storage.kv.put('room', room);
  }

  private save(now: number): void {
    this.saveRoom();
    if (!this.game) return;
    this.ctx.storage.kv.put('game', saveGame(this.game, now));
    this.savedAt = now;
  }

  private view(): RoomView {
    const room = this.room!;
    const { persons } = this;
    const online = (id: string) => room.people.some((p) => p.id === id && p.offAt === null);
    const offers = this.offers(Date.now());
    this.shownOffers = JSON.stringify(offers);
    return {
      code: room.code, gameId: room.gameId, hostId: room.hostId, config: room.config, status: room.status,
      seats: room.seats.map((s, seat) => ({
        seat, playerId: s.playerId, name: this.seatName(s), bot: s.bot, team: s.team,
        online: s.bot || (s.playerId !== null && online(s.playerId)), ...(s.bot && s.cast ? { cast: s.cast } : {}),
        face: s.playerId === null ? null : this.faces.of(s.playerId), drink: this.drinkOf(persons[seat]!), ...extrasOf(this.tab, persons, persons[seat]!),
      })),
      bill: billOf(this.tab, persons),
      spectators: room.people
        .filter((p) => p.offAt === null && !room.seats.some((s) => s.playerId === p.id))
        .map((p) => ({ playerId: p.id, name: nameOf(this.env, p.id), face: this.faces.of(p.id) })),
      night: room.night ? { ...room.night, people: this.nightPeople(room.night) } : null,
      bets: room.bets ?? [], offers,
    };
  }

  private nightPeople({ people }: NightView): NightView['people'] {
    return Object.fromEntries(Object.entries(people).map(([who, x]) => [who, { ...x, face: x.playerId === null ? null : this.faces.of(x.playerId) }]));
  }

  private seatName(s: SeatPlan): string | null {
    if (s.playerId !== null) return nameOf(this.env, s.playerId);
    return s.bot && s.cast ? castOf(s.cast).short : null;
  }

  private seatOf(id: string): Seat | null {
    const seat = this.room!.seats.findIndex((s) => s.playerId === id);
    return seat < 0 ? null : seat;
  }

  private sockets(): WebSocket[] {
    return this.ctx.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN && ws.deserializeAttachment() !== null);
  }

  private socketsOf(id: string, except?: WebSocket): WebSocket[] {
    return this.sockets().filter((ws) => ws !== except && ws.deserializeAttachment() === id);
  }

  /** Per-connection bookkeeping; lost on hibernation, which only makes it start fresh. */
  private connOf(ws: WebSocket, now: number): Conn {
    let conn = this.conns.get(ws);
    if (!conn) this.conns.set(ws, (conn = { tokens: BURST, at: now, heard: now, emoteAt: 0 }));
    return conn;
  }

  private say(ws: WebSocket, msg: ServerMsg): void {
    send(ws, JSON.stringify(msg));
  }

  private sayAll(msg: ServerMsg): void {
    const text = JSON.stringify(msg);
    for (const ws of this.sockets()) send(ws, text);
  }

  private refuse(ws: WebSocket, error: string): void {
    this.say(ws, { t: 'error', error });
  }
}
