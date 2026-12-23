import { useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import type { ModeId, NightView } from '@shared';
import { sound } from '../../audio';
import { mySeat } from '../../net/store';
import { ModeArt } from '../art';
import { Button, Dialog } from '../bits';
import { stance } from '../game/control';
import { counts2, gameNo, myRank, rankText } from './night';
import { NightTable } from './Table';

/** During a game: which one of the night it is and where I stand. Sits in the mode's own line, so it takes no room of its own; a tap opens the table. */
export function NightSign({ n, name, mode }: { n: NightView; name: string; mode: ModeId }) {
  const open = useSignal(false);
  const mine = stance.value === 'mine';
  // My turn goes before reading.
  useEffect(() => { if (mine) open.value = false; }, [mine]);
  const rank = mySeat.value === null ? null : myRank.value;
  const no = gameNo(n);
  const double = counts2(n, no - 1);
  return (
    <>
      <button type="button" class="serit-ad gece-isareti" aria-haspopup="dialog" aria-label={`${name}, gecenin ${no}. eli, toplam ${n.program.length} el${double ? ', çift sayılır' : ''}${rank ? `, ${rankText(rank)}` : ''}. Gecenin defterini aç`} onClick={() => { sound.page(); open.value = true; }}>
        <ModeArt mode={mode} />
        <span><b>{name}</b><small>{no}/{n.program.length}. el{double && <i class="cift">2×</i>}{rank !== null && <em>, {rankText(rank)}</em>}</small></span>
      </button>
      <Dialog open={open.value} onClose={() => { open.value = false; }} label="Gecenin defteri">
        {/* The page is read from the top, not from the button under it. */}
        <div class="gece-basi" tabIndex={-1} autofocus><NightTable n={n} /></div>
        {!n.games.length && <p class="gece-ilk">İlk el bitince puanlar buraya yazılır.</p>}
        <div class="dugmeler"><Button onClick={() => { open.value = false; }}>Oyuna dön</Button></div>
      </Dialog>
    </>
  );
}
