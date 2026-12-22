import { COLLAPSE, HILL, MODES, type GameView } from '@shared';
import { ModeArt, Symbol } from '../art';
import { clockText, secondsLeft } from '../bits';

/** The one thing this mode is about, always in the same place. */
export function Strip({ v }: { v: GameView }) {
  const mode = v.config.mode;
  const info = MODES[mode];
  return (
    <section class="serit" aria-label="Oyunun durumu">
      <span class="serit-ad"><ModeArt mode={mode} /><b>{info.name}</b></span>
      {mode === 'taht' ? <Race v={v} /> : mode === 'caydanlik' ? <Pot v={v} /> : <Fall v={v} />}
    </section>
  );
}

function Fall({ v }: { v: GameView }) {
  const realtime = MODES[v.config.mode].tempo === 'realtime';
  const seconds = secondsLeft(realtime ? v.crackFallsAt : null);
  const ready = v.phase === 'plan' ? v.seats.filter((s) => s.alive && s.ready).length : null;
  const living = v.seats.filter((s) => s.alive).length;
  let fall: { text: string; near: boolean } | null = null;
  if (v.crackFallsAt !== null && v.cracked.length) {
    const rounds = v.crackFallsAt - v.round;
    fall = realtime ? { text: `Kenar ${seconds} sn sonra düşüyor`, near: (seconds ?? 99) <= 10 }
      : { text: rounds <= 1 ? 'Kenar bu tur sonunda düşüyor' : `Kenar ${rounds} tur sonra düşüyor`, near: rounds <= 1 };
  } else if (v.config.mode === 'cokus' && v.round < COLLAPSE.firstCrackRound) {
    fall = { text: `Kenar ${COLLAPSE.firstCrackRound}. turda çatlar`, near: false };
  }
  return (
    <span class="serit-durum">
      {!realtime && <span>{v.round}. tur</span>}
      {ready !== null && <span>{ready}/{living} hazır</span>}
      {!fall && ready === null && <span>{living} oyuncu kaldı</span>}
      {fall && <span class={fall.near ? 'dusuyor yakin' : 'dusuyor'}>{fall.text}</span>}
    </span>
  );
}

function Race({ v }: { v: GameView }) {
  const left = secondsLeft(v.endsAt);
  const teams = v.config.teams !== 'ffa';
  const score = (team: number) => v.seats.filter((s) => s.team === team).reduce((sum, s) => sum + s.score, 0);
  return (
    <div class="yaris">
      <div class="yaris-pist" role="img" aria-label={v.seats.map((s) => `${s.name}: ${teams ? score(s.team) : s.score}`).join(', ')}>
        {v.seats.map((s) => {
          const points = teams ? score(s.team) : s.score;
          return (
            <span key={s.seat} class="yarisci" style={{ '--p': Math.min(1, points / HILL.target), '--s': s.seat / Math.max(1, v.seats.length - 1) }}>
              <Symbol seat={s.seat} />
            </span>
          );
        })}
      </div>
      <span class="yaris-son">{HILL.target}</span>
      {left !== null && <b class="yaris-saat">{clockText(left)}</b>}
    </div>
  );
}

function Pot({ v }: { v: GameView }) {
  return (
    <div class="demlik">
      <span class={v.potHp <= 3 ? 'canlar az' : 'canlar'} role="img" aria-label={`Çaydanlığın ${v.potHp} canı var`}>
        {Array.from({ length: v.potMaxHp }, (_, i) => <i key={i} class={i < v.potHp ? 'var' : ''} />)}
      </span>
      <span class="serit-durum"><span>{v.wave}/{v.waves}. dalga</span></span>
    </div>
  );
}
