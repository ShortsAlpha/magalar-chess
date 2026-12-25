import { useEffect } from 'preact/hooks';
import type { PieceType } from '@shared/classic/types';
import { sound } from '../audio';
import { SHAPES } from '../classic/board/pieces';
import { KLASIK } from '../net/doors';
import { me } from '../net/store';
import { Icon } from './art';
import { askDaily, openDaily, silent, today, wasDone } from './daily';
import { andList } from './ek';
import { Portrait } from './Portrait';
import './DailySlip.css';

/**
 * A page torn from the notebook: today's puzzle, and who has it already. Small once it is done. It says nothing when the
 * server does not answer, and until it does an empty page keeps the place.
 */
export function DailySlip() {
  const who = me.value?.id;
  useEffect(() => { if (KLASIK && who) void askDaily(); }, [who]);
  if (!KLASIK || silent.value) return null;
  const view = today.value;
  if (!view) return <div class={wasDone() ? 'gunluk bitti bekler' : 'gunluk bekler'} aria-hidden="true" />;
  const open = () => { sound.page(); openDaily(); };
  const { mine, streak, puzzle } = view;
  if (mine) {
    return (
      <button type="button" class="gunluk bitti" onClick={open}>
        <span class="gunluk-tik"><Icon name={mine.solved ? 'tamam' : 'goz'} /></span>
        <span class="gunluk-yazi"><b>{mine.solved ? 'Günün bulmacası tamam' : 'Günün çözümüne baktın'}</b><small>{streak.now > 1 ? `${streak.now} gün üst üste` : 'Bir tane daha?'}</small></span>
      </button>
    );
  }
  const others = view.solvers.filter((s) => s.id !== me.value?.id);
  return (
    <button type="button" class="gunluk" onClick={open}>
      <TinyBoard fen={puzzle.fen} />
      <span class="gunluk-yazi">
        <b>Günlük bulmacanı çözdün mü?</b>
        {others.length > 0 ? (
          <small class="gunluk-kim">
            <span>{others.slice(0, 3).map((s) => <Portrait key={s.id} player={s.id} name={s.name} face={s.face} size={22} />)}</span>
            {others.length > 2 ? `${others.length} kişi çözdü` : `${andList(others.map((s) => s.name))} çözdü`}
          </small>
        ) : <small>Daha kimse çözmedi, ilk sen ol.</small>}
      </span>
    </button>
  );
}

const DARK = Array.from({ length: 32 }, (_, i) => { const y = i >> 2; return `M${(i % 4) * 2 + ((y + 1) % 2)} ${y}h1v1h-1Z`; }).join('');

/** The position, seen from whoever has to solve it: the side that does not make the first move. */
function TinyBoard({ fen }: { fen: string }) {
  const [rows, turn] = fen.split(' ') as [string, string];
  const men = rows.split('/').flatMap((row, y) => {
    let x = 0;
    return [...row].flatMap((ch) => { if (/\d/.test(ch)) { x += Number(ch); return []; } return [{ ch, x: x++, y }]; });
  });
  return (
    <svg class="gunluk-tahta" viewBox="0 0 8 8" aria-hidden="true">
      <rect width="8" height="8" fill="#ecdfc3" /><path d={DARK} fill="#a87b55" />
      {men.map(({ ch, x, y }) => (
        <path
          key={`${x}${y}`} d={SHAPES[ch.toLowerCase() as PieceType].body} transform={`translate(${turn === 'w' ? 7 - x : x} ${turn === 'w' ? 7 - y : y}) scale(${1 / 45})`}
          fill={ch === ch.toLowerCase() ? '#33231a' : '#fdf6e4'} stroke={ch === ch.toLowerCase() ? '#160d08' : '#2c1c12'} stroke-width="2"
        />
      ))}
    </svg>
  );
}
