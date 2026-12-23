import { HAND, MODES, SECRET, TILES, type GameView, type SeatInfo } from '@shared';
import { sound } from '../../audio';
import { act, pending } from '../../net/store';
import { Icon, PieceIcon, PIECE_NAMES, Symbol, TileArt } from '../art';
import { Button, cx, fit, secondsLeft, SeatFace } from '../bits';
import { MyDrink, Simit } from '../Drink';
import { SIMIT_BITES } from '../../scene/types';
import { answerOffer, askSimit, lively, offer, orderedText, simitOf } from '../social';
import { aim } from './aim';
import { myDrink, pickDrink, sips, takeSip } from '../drinks';
import { reading, stance, tileBlocked, turnTotal, using, useTile } from './control';
import { BetMarks } from './BetSlip';
import { Bubble } from './Bubble';
import { Prisoners } from './Prisoners';

/** The bottom of the screen is your side of the table: your glass, your name, your rack. */
export function Rail({ v, me }: { v: GameView; me: SeatInfo | null }) {
  if (!me) return null;
  const now = stance.value;
  const running = now === 'mine' || now === 'plan' || now === 'coop';
  const deadline = me.deadline ?? (running ? v.deadline : null);
  const seconds = running ? secondsLeft(deadline) : null;
  const mode = v.config.mode;
  return (
    <div class={cx('istaka', 'benim-istakam', (mode === 'istaka' || mode === 'esir') && 'gucler')}>
      <div class="bardagim">
        <MyDrink
          kind={myDrink.value} sips={sips.value[me.seat]} onSip={takeSip} onPick={pickDrink}
          treat={lively.value && v.seats.length > 1 && ((kind) => { aim.value = { what: 'order', kind }; })}
          more={(close) => lively.value && <Button kind="ikincil" onClick={() => { askSimit(); close(); }}>Simit söyle</Button>}
          deadline={running ? deadline : null} total={turnTotal(v)} out={!me.alive} idle={now === 'planned' || now === 'coopDone' ? 'empty' : 'full'}
        >
          {seconds !== null && <b class={cx('saniye', seconds <= 5 && 'az')} aria-label={`${seconds} saniye kaldı`}>{seconds}</b>}
        </MyDrink>
        {simitOf(me.seat) !== null && <Simit left={simitOf(me.seat)!} of={SIMIT_BITES} />}
        <Bubble playerId={me.playerId} seat={me.seat} />
      </div>
      {mode === 'istaka' ? <Hand v={v} me={me} /> : mode === 'esir' ? <><Prisoners v={v} me={me} /><Points v={v} me={me} /></> : (
        <>
          {mode === 'gizli' ? <Points v={v} me={me} /> : <span class="tas isim-tasi benim-tasim" style={{ '--yazi': `var(--yazi-${me.seat})` }}>
            <SeatFace cast={undefined} player={me.playerId} name={me.name} seat={me.seat} size={34} />
            <Symbol seat={me.seat} />
            <span class={cx('isim', fit(me.name))} title={me.name}>{me.name}</span>
            {MODES[mode].tempo !== 'coop' && <span class="puan">{me.score} puan</span>}
            <BetMarks v={v} seat={me.seat} />
          </span>}
          {mode === 'gizli' && me.alive && <Plans v={v} />}
          {mode === 'caydanlik' && (
            <span class="hamle-hakki" role="img" aria-label={`${v.movesLeft} hamlen kaldı`}>
              {Array.from({ length: Math.max(2, v.movesLeft) }, (_, i) => <i key={i} class={i < v.movesLeft ? 'var' : ''} />)}
            </span>
          )}
          {(mode === 'gizli' || mode === 'caydanlik') && me.alive && <Ready done={now === 'planned' || (now === 'coopDone' && me.ready)} open={now === 'plan' || now === 'coop'} />}
        </>
      )}
    </div>
  );
}

/** Somebody has ordered for me. It lies over the far edge of the table and moves nothing; on my own turn it waits. */
export function Offer({ v }: { v: GameView }) {
  const o = offer.value;
  if (!o) return null;
  return (
    <div class="kagit haber-sor ikram" role="status">
      <span><b>{v.seats[o.from]?.name}</b> sana {orderedText(o.kind)} ısmarladı.</span>
      <div class="dugmeler">
        <Button onClick={() => answerOffer(true)}>Afiyetle</Button>
        <Button kind="sade" onClick={() => answerOffer(false)}>Benimki dursun</Button>
      </div>
    </div>
  );
}

/** Where the rack is needed for tiles, your seat shrinks to its symbol and score. */
const Points = ({ v, me }: { v: GameView; me: SeatInfo }) => (
  <span class="puan kisa" title={me.name}><Symbol seat={me.seat} /><span>{me.score} puan</span><BetMarks v={v} seat={me.seat} /></span>
);

function Ready({ done, open }: { done: boolean; open: boolean }) {
  const sent = pending.value.some((p) => p.action.type === 'ready');
  return (
    <Button class="hazir-dugme" disabled={!open || sent} onClick={() => act({ type: 'ready' })}>
      {done || sent ? <><Icon name="tamam" />Hazırsın</> : 'Hazır'}
    </Button>
  );
}

function Plans({ v }: { v: GameView }) {
  const locked = stance.value !== 'plan' && stance.value !== 'planned';
  return (
    <span class="planlar">
      {Array.from({ length: SECRET.movesPerRound }, (_, i) => {
        const plan = v.plans[i];
        const piece = plan && v.pieces.find((p) => p.id === plan.piece);
        return piece ? (
          <button key={piece.id} type="button" class="tas plan" disabled={locked} aria-label={`${PIECE_NAMES[piece.type]} hamlesini kaldır`} onClick={() => { sound.tile(); act({ type: 'unplan', piece: piece.id }); }}>
            <PieceIcon type={piece.type} seat={piece.owner} />
            {!locked && <span class="plan-sil"><Icon name="kapat" /></span>}
          </button>
        ) : <span key={`bos${i}`} class="yuva" aria-hidden="true" />;
      })}
    </span>
  );
}

function Hand({ v, me }: { v: GameView; me: SeatInfo }) {
  const open = v.hand.find((h) => h.uid === reading.value);
  const why = open && tileBlocked(open.tile);
  return (
    <>
      <div class="elim">
        {Array.from({ length: HAND.max }, (_, i) => {
          const h = v.hand[i];
          if (!h) return <span key={`bos${i}`} class="yuva" aria-hidden="true" />;
          const playable = stance.value === 'mine' && !v.tileUsed;
          return (
            <button
              key={h.uid} type="button" aria-expanded={reading.value === h.uid} aria-label={`Güç taşı: ${TILES[h.tile].name}`}
              class={cx('tas', 'guc-tasi', !playable && 'dinlenen', (reading.value === h.uid || using.value?.uid === h.uid) && 'secili')}
              onClick={() => { sound.tile(); using.value = null; reading.value = reading.value === h.uid ? null : h.uid; }}
            >
              <TileArt tile={h.tile} />
              <span class="isim">{TILES[h.tile].name}</span>
            </button>
          );
        })}
      </div>
      <Points v={v} me={me} />
      {open && (
        <div key={open.uid} class="kagit guc-fisi" role="group" aria-label={TILES[open.tile].name}>
          <h2>{TILES[open.tile].name}</h2>
          <p>{TILES[open.tile].text}</p>
          <div class="dugmeler">
            <Button disabled={!!why} onClick={() => useTile(open.uid, open.tile)}>{TILES[open.tile].picks ? 'Hedef seç' : 'Oyna'}</Button>
            <Button kind="sade" onClick={() => { reading.value = null; }}>Vazgeç</Button>
          </div>
          {why && <p class="fis-neden">{why}</p>}
        </div>
      )}
    </>
  );
}
