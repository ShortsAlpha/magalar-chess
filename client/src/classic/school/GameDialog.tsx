import { useState } from 'preact/hooks';
import { castOf } from '@shared';
import { preview } from '@shared/classic/elo';
import type { TimeId } from '@shared/classic/net';
import type { SchoolState } from '@shared/classic/school/net';
import { GRADES } from '@shared/classic/school/plan';
import { go } from '../../net/route';
import { Button, cx, Dialog } from '../../ui/bits';
import { dative } from '../../ui/ek';
import { Portrait } from '../../ui/Portrait';
import { atStake, begin, match } from '../play/botgame';
import { botOf, timeTile, type BotId } from '../play/bots';
import { paths } from '../play/paths';
import { signed } from '../play/rating';
import { setLessonGame } from './game';

const TIMES: TimeId[] = ['10+0', 'unlimited'];

/** Before a game of the path: against whom, how long, and what it is worth. */
export function GameDialog({ rival, school, onClose }: { rival: { grade: number; bot: BotId } | null; school: SchoolState; onClose: () => void }) {
  return <Dialog open={!!rival} onClose={onClose} label="Maç">{rival && <Table grade={rival.grade} id={rival.bot} school={school} onClose={onClose} />}</Dialog>;
}

function Table({ grade, id, school, onClose }: { grade: number; id: BotId; school: SchoolState; onClose: () => void }) {
  const [time, setTime] = useState<TimeId>(TIMES[0]!);
  const bot = botOf(id)!, { short } = castOf(id);
  const text = GRADES[grade - 1]!.nodes.flatMap((n) => (n.t === 'game' && n.bot === id ? [n.text] : []))[0] ?? bot.text;
  const m = match.value, half = m && !m.result && m.moves.length > 0 ? m : null;
  const worth = preview(school.elo, bot.rating, 'bot', school.results);
  const start = (): void => {
    begin(id, Math.random() < 0.5 ? 'w' : 'b', time);
    setLessonGame({ grade, bot: id, key: match.peek()!.key });
    go(paths.bot);
  };
  const resume = (): void => {
    if (half!.bot === id) setLessonGame({ grade, bot: id, key: half!.key });
    go(paths.bot);
  };
  const other = half && botOf(half.bot)!;
  const cost = half && atStake(half) ? signed(preview(school.elo, other!.rating, 'bot', school.results).loss) : null;
  return (
    <div class="o-mac">
      <header><Portrait cast={id} size={84} /><div><h2>{bot.name}</h2><p>{bot.sight ? `yaklaşık ${bot.rating} Elo` : 'tam güç'}</p></div></header>
      <p>{text}</p>
      <div class="o-sureler" role="group" aria-label="Süre">
        {TIMES.map((t) => { const { big, small } = timeTile(t); return <button key={t} type="button" class={cx('tas', t === time && 'secili')} aria-pressed={t === time} onClick={() => setTime(t)}><b>{big}</b><small>{small}</small></button>; })}
        <p>{time === 'unlimited' ? 'Süresiz maç Elo’nu değiştirmez ama bu adıma sayılır.' : `Kazanırsan Elo’n ${worth.win ? signed(worth.win) : 'yerinde kalır'}, berabere ${signed(worth.draw)}, kaybedersen ${signed(worth.loss)}.`}</p>
      </div>
      {half && (
        <p class="o-yarim">
          {half.bot === id ? `${short} ile maçın yarım, ${Math.ceil(half.moves.length / 2)}. hamledesin.` : `Masada yarım bir maçın var: ${other!.name}, ${Math.ceil(half.moves.length / 2)}. hamle.`}
          {cost !== null ? ` Yenisine başlarsan onu kaybetmiş sayılırsın (${cost}).` : ' Yenisine başlarsan o silinir.'}
        </p>
      )}
      <div class="dugmeler">
        {half ? <><Button autoFocus onClick={resume}>{half.bot === id ? 'Devam et' : `${dative(castOf(half.bot).short)} dön`}</Button><Button kind="ikincil" onClick={start}>Yeni maça başla</Button></>
          : <Button autoFocus onClick={start}>Başla</Button>}
        <Button kind="sade" onClick={onClose}>Vazgeç</Button>
      </div>
    </div>
  );
}
