import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { whoOf, type GameResult, type GameView, type NightWho } from '@shared';
import { go } from '../../net/route';
import { amHost, mySeat, room, tell } from '../../net/store';
import { Symbol } from '../art';
import { Button, cx, fit, NameTile, SeatFace } from '../bits';
import { Drink } from '../Drink';
import { drinkOf } from '../drinks';
import { andList, teaLine } from '../ek';
import { Fortunes } from '../Fortunes';
import { NightEnd } from '../night/End';
import { broughtBy, night } from '../night/night';
import { NightNext } from '../night/Next';
import { NightTable } from '../night/Table';
import { BetsWent } from './BetSlip';
import { decidedBy, fateOf } from './fate';
import { Hesap } from './Hesap';

const STEPS = [2, 1, 3];

export function Result({ v, result }: { v: GameView; result: GameResult }) {
  const n = night.value;
  // Ended by the host while we were looking at this: there is nothing left to wait for.
  const ending = useSignal(false);
  const wasOver = useRef(n?.over ?? false);
  useEffect(() => { if (n?.over && !wasOver.current) ending.value = true; wasOver.current = n?.over ?? false; }, [n?.over]);
  const hidden = useSignal(false);
  const box = useRef<HTMLHeadingElement>(null);
  // Somebody who is writing keeps writing.
  useEffect(() => { if (!document.activeElement?.matches('input, textarea')) box.current?.focus({ preventScroll: true }); }, []);
  const name = (seat: number) => v.seats[seat]!.name;
  const seat = mySeat.value;
  const won = seat !== null && result.winners.includes(seat);
  const host = amHost.value;
  const hostName = room.value?.seats.find((s) => s.playerId === room.value?.hostId)?.name ?? 'Masa sahibi';

  if (hidden.value) {
    return <div class="sonuc-geri"><Button onClick={() => { hidden.value = false; }}>Sonuca dön</Button></div>;
  }
  if (n?.over && ending.value) return <NightEnd n={n}><BetsWent v={v} /></NightEnd>;
  const { coop, tea } = result;
  const humans = v.seats.filter((s) => !s.bot).length;
  const teams = v.config.teams !== 'ffa';
  const title = coop ? (coop.won ? 'Çaydanlık kurtuldu!' : 'Çaydanlık kırıldı!')
    : won ? (teams ? 'Takımın kazandı!' : 'Kazandın!') : teams ? `${(v.seats[result.winners[0] ?? 0]?.team ?? 0) + 1}. takım kazandı!` : result.winners.length > 1 ? `${andList(result.winners.map(name))} kazandı!` : `${name(result.winners[0] ?? 0)} kazandı!`;
  const sub = coop ? (coop.won ? 'Bütün dalgaları birlikte atlattınız.' : `${coop.wave}. dalgaya kadar dayandınız.`)
    : decidedBy(result, v.seats, teams);
  const line = coop ? (coop.won ? 'Bu el çaylar kahveden!' : 'Çaylar hepinizden!') : teaLine(tea.map(name));
  // A won coop round has nobody to pay: the house pours one for everyone.
  const glasses = coop ? v.seats.map((s) => s.seat) : tea;

  const readers = v.seats.filter((s) => drinkOf(s.seat) === 'kahve').map((s) => ({ seat: s.seat, name: s.name, fate: fateOf(result, v.seats, s.seat) }));

  return (
    <section class={cx('sonuc', n && 'geceli')} aria-labelledby="sonuc">
      <div class="sonuc-ic">
        <header>
          <h2 id="sonuc" ref={box} tabIndex={-1}>{title}</h2>
          <p>{sub}</p>
        </header>
        {n ? (
          <div class="gece-sonuc">
            <div class="gece-kursu"><Podium v={v} result={result} brought={(who) => broughtBy(n, room.value?.gameId, who)} /></div>
            {/* The table arrives with a message of its own; every game is written in once. */}
            <NightTable key={n.games.length} n={n} fresh={n.games.at(-1)?.gameId === room.value?.gameId} />
            <BetsWent v={v} />
          </div>
        ) : !coop && <Podium v={v} result={result} />}
        {!n && <BetsWent v={v} />}
        {coop && (
          <div class="sonuc-yuzler">
            {v.seats.map((s) => <SeatFace key={s.seat} cast={s.cast} player={s.playerId} name={s.name} seat={s.seat} size={52} lost={!coop.won} />)}
          </div>
        )}
        {!n && <div class="cay-satiri">
          {glasses.length > 0 && (
            <div class="cay-tepsisi" aria-hidden="true">{glasses.map((g) => <Drink key={g} kind="cay" />)}</div>
          )}
          <p class="caylar">{line}</p>
          {!coop && seat !== null && tea.includes(seat) && humans > 1 && <p>Veresiye defterine yazıldı.</p>}
          {!coop && !tea.length && <p>Botlarla oynanan el deftere yazılmaz.</p>}
        </div>}
        <Fortunes gameId={room.value?.gameId ?? ''} readers={readers} mine={seat} />
        <Hesap v={v} />
        {n ? <NightNext n={n} host={host} hostName={hostName} onEnd={() => { ending.value = true; }} onLook={() => { hidden.value = true; }} /> : <div class="dugmeler">
          {host ? <Button onClick={() => tell({ t: 'again' })}>Bir el daha</Button> : <p class="bekleyis">Yeni eli {hostName} açar.</p>}
          <Button kind="ikincil" onClick={() => go('/arcade')}>Masalara dön</Button>
          <Button kind="sade" onClick={() => { hidden.value = true; }}>Tahtaya bak</Button>
        </div>}
      </div>
    </section>
  );
}

/**
 * `brought`: in a night, what this game was worth for its table. That stands on the steps then, and not the points inside
 * the game: one kind of "puan" is enough on a page. The others stand in the table.
 */
function Podium({ v, result, brought }: { v: GameView; result: GameResult; brought?: (who: NightWho) => number | null }) {
  const at = (place: number) => result.placements.filter((p) => p.place === place);
  const face = (seat: number, size: number) => {
    const s = v.seats[seat]!;
    return <SeatFace cast={s.cast} player={s.playerId} name={s.name} seat={seat} size={size} lost={!result.winners.includes(seat)} />;
  };
  const places = [...new Set(result.placements.map((p) => p.place))].sort((a, b) => a - b);
  const rest = result.placements.filter((p) => places.indexOf(p.place) > 2).sort((a, b) => a.place - b.place);
  return (
    <>
      <ol class="kursu">
        {STEPS.map((step) => {
          const place = places[step - 1];
          if (place === undefined) return null;
          return (
            <li key={step} class={`basamak b${step}`}>
              <span class="basamaktakiler">
                {at(place).map((p) => <NameTile key={p.seat} seat={p.seat} name={v.seats[p.seat]!.name} face={face(p.seat, step === 1 ? 84 : 66)} class={cx(p.seat === mySeat.value && 'ben')} />)}
              </span>
              <span class="blok"><b>{place}</b>{brought ? <Brought points={brought(whoOf(v.seats[at(place)[0]!.seat]!))} /> : <small>{at(place).map((p) => p.score).join(' / ')} puan</small>}</span>
            </li>
          );
        })}
      </ol>
      {!brought && rest.length > 0 && (
        <ol class="kalanlar">
          {rest.map((p) => (
            <li key={p.seat}><b>{p.place}.</b>{face(p.seat, 32)}<Symbol seat={p.seat} /><span class={cx('isim', fit(v.seats[p.seat]!.name))}>{v.seats[p.seat]!.name}</span><span>{p.score} puan</span></li>
          ))}
        </ol>
      )}
    </>
  );
}

/** Whoever shares a step has the same points. Nothing until the server has written the game into the table. */
const Brought = ({ points }: { points: number | null }) => (points === null ? null : <small class="getirdi">+{points}<span class="gizli-yazi"> puan, gecenin tablosuna</span></small>);
