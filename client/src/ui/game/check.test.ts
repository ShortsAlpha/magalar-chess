import { describe, expect, it, vi } from 'vitest';
import {
  attackersOf, blastOf, boardOf, cellAt, createGame, dropCells, heldTypes, legalMoves, MODES, pieceAt, viewFor,
  type GameView, type ModeId, type Owner, type PieceType,
} from '@shared';
import { newGame, playOut } from '../../../../tests/playout';

let clock = 0;
vi.mock('../../net/store', async () => { const { signal } = await import('@preact/signals'); return { view: signal(null), mySeat: signal(null) }; });
vi.mock('../../net/clock', () => ({ serverNow: () => clock, tick: { value: 0 } }));
const { advice, myCheck } = await import('./check');
const { view, mySeat } = await import('../../net/store') as unknown as { view: { value: GameView | null }; mySeat: { value: number | null } };

const NO_WAY = /çıkış yok|ancak bir güç taşı/;
/** What the site says to `seat`, who is in check. */
function told(v: GameView, seat: number, now: number): string {
  clock = now;
  mySeat.value = seat;
  view.value = v;
  return advice(v, myCheck.value!, true);
}

describe('advice in check', () => {
  it.each(Object.keys(MODES) as ModeId[])('%s: never denies a way out that exists', (mode) => {
    let seen = 0;
    for (const [n, teams, seeds] of [[4, 'ffa', 3], [3, 'ffa', 2], [4, '2v2', 2]] as const) {
      if (!MODES[mode].teams.includes(teams)) continue;
      for (let seed = 1; seed <= seeds; seed++) {
        const s = newGame({ mode, n, teams }, seed * 17);
        const { tempo } = MODES[mode];
        playOut(s, {
          onStep: (_events, _known, _by, now) => {
            if (s.phase === 'over' || s.phase === 'horde') return;
            for (const check of s.checks) {
              if (tempo === 'turn' && s.turn !== check.seat) continue;
              const v = viewFor(s, check.seat);
              if (v.plans.length) continue;
              const legal = v.pieces.filter((p) => p.owner === check.seat && p.cell !== null).flatMap((p) => legalMoves(v, p.id, now).map((to) => ({ p, to })));
              const drops = heldTypes(v, check.seat).some((type) => dropCells(v, check.seat, type).length);
              // In real time one may also move something that does not help; there only the king's own moves are surely a way out.
              const out = tempo === 'realtime' ? legal.some((m) => m.p.type === 'K') : legal.length > 0 || drops;
              if (!out) continue;
              seen++;
              const text = told(v, check.seat, now);
              expect(text, `${mode} seed ${seed} round ${s.round}`).not.toMatch(NO_WAY);
              if (/^Şahını kaçır|^Kaç/.test(text)) expect(legal.some((m) => m.p.type === 'K')).toBe(true);
              if (/aldıranı ye/.test(text)) expect(legal.some((m) => check.by.includes(pieceAt(v, m.to)?.id ?? -1))).toBe(true);
              if (/esir/.test(text)) expect(drops).toBe(true);
              if (/patlama/.test(text)) expect(legal.some((m) => blastOf(v, m.p.id, m.to)?.pieces.some((id) => check.by.includes(id)))).toBe(true);
            }
          },
        });
      }
    }
    // Around the teapot nobody has a king to lose.
    if (mode !== 'caydanlik') expect(seen).toBeGreaterThan(0);
  }, 180_000);

  // Games between bots hardly ever lead to the odd cases; pieces strewn over a small board do.
  it.each(['meydan', 'cokus', 'istaka', 'taht', 'gizli', 'simsek', 'zar', 'esir', 'barut'] as ModeId[])('%s: nor in positions strewn at random', (mode) => {
    let x = 7;
    const random = (n: number) => ((x = (Math.imul(x, 1_103_515_245) + 12_345) & 0x7fffffff) >> 8) % n;
    const s = newGame({ mode, n: 3, teams: 'ffa' }, 5);
    s.config.board = 'hex';
    s.board = boardOf({ kind: 'hex', size: 4, cut: 0 });
    s.dice = null;
    s.movesLeft = 1;
    s.movedThisTurn = [];
    const { tempo } = MODES[mode];
    let seen = 0;
    for (let i = 0; i < 2500; i++) {
      const free = s.board.cells.map((c) => c.id);
      const cell = () => free.splice(random(free.length), 1)[0]!;
      const men: [Owner, PieceType][] = [[0, 'K'], [1, 'K'], [2, 'K'], ...Array.from({ length: 5 + random(12) }, (): [Owner, PieceType] => [random(3), (['Q', 'R', 'B', 'N', 'P', 'P'] as const)[random(6)]!])];
      s.pieces = men.map(([owner, type], id) => { const at = cell(); return { id: id + 1, type, owner, cell: at, home: at, moved: true, forward: owner * 2, hp: 1, shield: false, frozen: 0, readyAt: 0, flight: null, respawnAt: null }; });
      if (mode === 'esir') s.racks = [[{ type: 'N', from: 1 }, { type: 'P', from: 2 }], [], []];
      s.turn = tempo === 'turn' ? 0 : null;
      const by = attackersOf(viewFor(s, 0), s.pieces[0]!.cell!, 0);
      if (!by.length) continue;
      s.checks = [{ seat: 0, by, until: tempo === 'realtime' ? 9e9 : null }];
      const v = viewFor(s, 0);
      const legal = v.pieces.filter((p) => p.owner === 0).flatMap((p) => legalMoves(v, p.id, 1000).map((to) => ({ p, to })));
      const drops = heldTypes(v, 0).some((type) => dropCells(v, 0, type).length);
      if (tempo === 'realtime' ? !legal.some((m) => m.p.type === 'K') : !legal.length && !drops) continue;
      seen++;
      expect(told(v, 0, 1000), `position ${i}`).not.toMatch(NO_WAY);
    }
    expect(seen).toBeGreaterThan(200);
  }, 60_000);

  it('Barut: finds the capture beside the attacker', () => {
    const s = createGame({ mode: 'barut', teams: 'ffa', turnMs: 20_000, seed: 5, seats: [0, 1].map((seat) => ({ seat, name: `S${seat}`, playerId: `p${seat}`, bot: false, team: seat })) }, 1000);
    s.config.board = 'hex';
    s.board = boardOf({ kind: 'hex', size: 6, cut: 0 });
    const at = (q: number, r: number) => cellAt(s.board, q, r, 0)!;
    // My king in the corner, shut in by my own pawns; a rook far down the line, a knight of theirs beside it that my rook can take.
    const men: [Owner, PieceType, number, number][] = [[0, 'K', 0, 6], [1, 'R', 0, 0], [1, 'N', 1, -1], [0, 'R', 5, -1], [1, 'K', 0, -6], [1, 'P', -1, -5]];
    s.pieces = men.map(([owner, type, q, r], i) => ({ id: i + 1, type, owner, cell: at(q, r), home: at(q, r), moved: true, forward: owner === 0 ? 3 : 0, hp: 1, shield: false, frozen: 0, readyAt: 0, flight: null, respawnAt: null }));
    s.checks = [{ seat: 0, by: [2], until: null }];
    const v = viewFor(s, 0);
    expect(legalMoves(v, 4, 1000)).toContain(at(1, -1));
    expect(told(v, 0, 1000)).toMatch(/yanındakini ye, patlama saldıranı götürsün\.$/);
    // Without any other move it stands alone.
    const only = { ...v, holes: v.board.cells.map((c) => c.id).filter((c) => ![at(0, 6), at(0, 5), at(0, 4), at(0, 3), at(0, 2), at(0, 1), at(0, 0), at(1, -1), at(2, -1), at(3, -1), at(4, -1), at(5, -1), at(0, -6), at(-1, -5)].includes(c)) };
    const ways = only.pieces.filter((p) => p.owner === 0).flatMap((p) => legalMoves(only, p.id, 1000));
    expect(ways).toEqual([at(1, -1)]);
    expect(told(only, 0, 1000)).toBe('Yanındakini ye, patlama saldıranı götürsün.');
    expect(told(only, 0, 1000)).not.toMatch(NO_WAY);
  });
});
