import { useMemo } from 'preact/hooks';
import { className, type Scene } from '@shared/classic/coach';
import { colorOf, plyNumber } from '@shared/classic/review';
import { momentLine, storyOf } from '@shared/classic/story';
import { openingName, timeText } from '@shared/classic/tr';
import type { ClassicGame, Color, EndReason, GamePlayer, MoveClass, Phase, SideReview, Square } from '@shared/classic/types';
import { Button, cx, fit } from '../../ui/bits';
import { MiniBoard } from '../board/Board';
import { ClassMark } from '../board/marks';
import { Graph } from './Graph';
import type { ReviewTab } from './ReviewScreen';
import { San, Text } from './Text';

const REASONS: Record<EndReason, string> = {
  mate: 'mat', resign: 'terk', time: 'süre bitti', abandoned: 'oyunu bıraktı', stalemate: 'pat', threefold: 'üç kez aynı konum', fifty: 'elli hamle kuralı',
  material: 'mat edecek taş kalmadı', timeMaterial: 'süre bitti, mat edecek taş yok', agreement: 'anlaşma', unknown: '',
};
const ROWS: MoveClass[] = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder', 'forced'];
const PHASES: [Phase, string][] = [['opening', 'Açılış'], ['middlegame', 'Oyun ortası'], ['endgame', 'Oyun sonu']];
const decimal = (n: number) => n.toFixed(1).replace('.', ',');

export function headline(game: Pick<ClassicGame, 'result' | 'white' | 'black'>): string {
  return game.result === '1-0' ? `${game.white.name} kazandı` : game.result === '0-1' ? `${game.black.name} kazandı` : game.result === '1/2-1/2' ? 'Berabere' : 'Yarım kalan oyun';
}

export function Summary({ game, scene, done, curve, total, reader, me, mistakes, onReader, onOpen, onTab }: {
  game: ClassicGame; scene: Scene | null; done: boolean; curve: (number | null)[]; total: number; reader: Color; me: Color | null; mistakes: number;
  onReader: (c: Color) => void; onOpen: (at: number) => void; onTab: (t: ReviewTab) => void;
}) {
  const review = scene?.review ?? null;
  const story = useMemo(() => (done && scene ? storyOf(scene, game) : null), [done, scene, game]);
  const facts = [
    REASONS[game.reason], total ? `${Math.ceil(total / 2)} hamle` : '',
    game.timeControl ? timeText(game.timeControl) : '',
    game.date ? new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long' }).format(new Date(game.date)) : '',
  ].filter(Boolean);
  const white = review?.white, black = review?.black;

  return (
    <div class="k-ozet-izgara">
      <section class="kagit k-karne">
        <header>
          <p class="k-sonuc">{game.result === '1/2-1/2' ? '½–½' : game.result === '*' ? '…' : game.result.replace('-', '–')}</p>
          <div>
            <h2>{headline(game)}</h2>
            <p>{facts.join(' · ')}</p>
          </div>
        </header>
        <table>
          <thead>
            <tr>
              <th scope="col"><Player player={game.white} side="w" mine={me === 'w'} /></th>
              <td />
              <th scope="col"><Player player={game.black} side="b" mine={me === 'b'} /></th>
            </tr>
          </thead>
          <tbody class={done ? undefined : 'k-gecici'}>
            <tr class="k-isabet">
              <td><Big side={white} /></td><th scope="row">İsabet</th><td><Big side={black} /></td>
            </tr>
            <tr class="k-guc">
              <td><Strength side={white} done={done} /></td><th scope="row">Bu oyundaki güç <small>(tahmin)</small></th><td><Strength side={black} done={done} /></td>
            </tr>
            {ROWS.map((cls) => {
              const w = white?.counts[cls] ?? 0, b = black?.counts[cls] ?? 0;
              if (!w && !b && (cls === 'forced' || cls === 'book' || cls === 'miss')) return null;
              return (
                <tr key={cls} class={w || b ? undefined : 'k-hic'}>
                  <td>{w}</td><th scope="row"><ClassMark cls={cls} />{className(cls)}</th><td>{b}</td>
                </tr>
              );
            })}
            {PHASES.map(([phase, name], i) => (white?.phases[phase] === undefined && black?.phases[phase] === undefined ? null : (
              <tr key={phase} class={i ? 'k-evre-satiri' : 'k-evre-satiri ilk'}>
                <td>{white?.phases[phase] === undefined ? '–' : Math.round(white.phases[phase])}</td><th scope="row">{name} isabeti</th><td>{black?.phases[phase] === undefined ? '–' : Math.round(black.phases[phase])}</td>
              </tr>
            )))}
          </tbody>
        </table>
      </section>

      <section class="kagit k-hikaye">
        <h2>Oyunun hikâyesi</h2>
        {story ? story.map((s) => <p key={s}><Text text={s} /></p>) : <><p class="k-bekle">{review?.opening ? `Açılış: ${openingName(review.opening.name)}.` : 'Motor hamlelere bakıyor.'} Hikâyenin gerisi inceleme bitince burada.</p><i class="k-cizgi" /><i class="k-cizgi" /><i class="k-cizgi kisa" /></>}
        <Graph review={review} chances={curve} total={total} at={null} onGo={onOpen} />
        <p class="k-grafik-not">Açık alan beyazın kazanma şansı. Bir noktaya dokun, o hamleye git.</p>
        <div class="dugmeler">
          <Button onClick={() => onOpen(done && review?.moments.length ? review.moments[0]! + 1 : 1)}>Hamle hamle incele</Button>
          {mistakes > 0 && <Button kind="ikincil" onClick={() => onTab('duzelt')}>{mistakes === 1 ? 'Hatanı düzelt' : `${mistakes} hatanı düzelt`}</Button>}
        </div>
        {me === null && (
          <p class="k-taraf">
            Koç kiminle konuşsun?{' '}
            {(['w', 'b'] as const).map((c) => <button key={c} type="button" class={cx('metin-dugme', reader === c && 'secili')} aria-pressed={reader === c} onClick={() => onReader(c)}>{c === 'w' ? game.white.name : game.black.name}</button>)}
          </p>
        )}
      </section>

      {done && scene && review!.moments.length > 0 && (
        <section class="k-anlar">
          <h2>Dönüm noktaları</h2>
          <ol>
            {review!.moments.map((i) => {
              const p = review!.plies[i]!, uci = p.uci;
              const from = uci.slice(0, 2) as Square, to = uci.slice(2, 4) as Square;
              return (
                <li key={i}>
                  <button type="button" class="kagit k-an" onClick={() => onOpen(i + 1)}>
                    <MiniBoard fen={scene.positions[i + 1]!.fen()} orientation={reader} lastMove={{ from, to }} badge={{ square: to, cls: p.cls }} />
                    <span class="k-an-hamle">{plyNumber(review!, i)} <San san={p.san} /></span>
                    <span class={`k-an-sinif ${p.cls}`}><ClassMark cls={p.cls} />{className(p.cls)}</span>
                    <span class="k-an-soz">{momentLine(scene, i, game)}</span>
                    <span class="gizli-yazi">{colorOf(review!, i) === 'w' ? game.white.name : game.black.name} oynadı. Hamleye git.</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </div>
  );
}

function Player({ player, side, mine }: { player: GamePlayer; side: Color; mine: boolean }) {
  return (
    <>
      <span class={`tas isim-tasi k-oyuncu ${side}`}>
        <i class="k-renk" role="img" aria-label={side === 'w' ? 'Beyaz' : 'Siyah'} />
        <span class={cx('isim', fit(player.name))} title={player.name}>{player.name}</span>
      </span>
      <small class="k-oyuncu-alt">{[mine && 'sen', player.rating].filter(Boolean).join(' · ')}&nbsp;</small>
    </>
  );
}
const Big = ({ side }: { side: SideReview | undefined }) => (side && Object.keys(side.counts).length ? <b>{decimal(side.accuracy)}</b> : <b class="k-yok">–</b>);
const Strength = ({ side, done }: { side: SideReview | undefined; done: boolean }) => (
  !done ? <span class="k-yok">…</span> : side?.strength ? <span>{side.strength.low}–{side.strength.high}</span> : <span class="k-yok" title="Tahmin için oyun çok kısa">oyun kısa</span>
);
