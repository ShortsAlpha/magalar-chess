import { useEffect, useMemo } from 'preact/hooks';
import { TIMES } from '@shared/classic/net';
import { timeText } from '@shared/classic/tr';
import type { Color } from '@shared/classic/types';
import { tick } from '../../net/clock';
import { go, path } from '../../net/route';
import { me } from '../../net/store';
import { Button } from '../../ui/bits';
import { engineState } from '../engine';
import { arrive, atStake, begin, canTakeBack, deliver, forget, giveUp, leftOf, match, mind, playMine, premove, saving, takeBack, think, turnOfMatch, watchClocks, type BotMatch } from './botgame';
import { botOf } from './bots';
import { choose, drink, myKind } from './cups';
import { Duel, Sure, useMoves, type Player } from './Duel';
import { NewElo } from './Elo';
import { eloText, lossOf, myCard, refresh } from './rating';
import { AboutButton } from '../review/About';
import { lessonGame, setLessonGame } from '../school/game';
import { Frame } from './Frame';
import { paths } from './paths';
import { useRemarks } from './remarks';
import { Fortune, howItEnded, ResultSlip } from './Result';

export function BotScreen() {
  const m = match.value;
  useEffect(() => arrive(), []);
  useEffect(() => { if (!myCard.peek()) void refresh(); }, []);
  // Nothing on the board: choose somebody in the lobby.
  // Replaced, so that the back button does not lead here again.
  useEffect(() => { if (!m) { history.replaceState(null, '', paths.lobby + (import.meta.env.DEV ? location.search : '')); path.value = paths.lobby; } }, [!m]);
  return m ? <Playing m={m} /> : null;
}

function Playing({ m }: { m: BotMatch }) {
  const bot = botOf(m.bot)!;
  const moves = useMoves(m.moves);
  const turn = turnOfMatch(m), time = TIMES[m.time];
  void tick.value;
  useEffect(() => { watchClocks(); });
  useRemarks(m);
  const card = myCard.value;
  const started = m.moves.length >= 2;
  const names = useMemo(() => { const mine = me.value?.name ?? 'Sen'; return m.side === 'w' ? { w: mine, b: bot.name } : { w: bot.name, b: mine }; }, [m.side, bot, me.value]);
  const player = (c: Color): Player => ({
    name: names[c], side: c, you: c === m.side, rating: c !== m.side ? `${bot.rating}${bot.sight ? '' : ' · tam güç'}` : m.rating ? eloText({ elo: m.rating[1], results: card?.results ?? 0 }) : card ? eloText(card) : undefined,
    drink: c === m.side ? { kind: myKind.value, sip: () => { drink(m.side, true); }, pick: choose } : { kind: bot.drink },
    left: m.left ? () => leftOf(m, c) : null, running: !m.result && started && turn === c && !!m.left,
  });
  const out = () => go(paths.lobby);
  // The game was a step on Perihan's path: then the next try is one as well.
  const lesson = lessonGame.value?.key === m.key ? lessonGame.value : null;
  const again = () => {
    begin(m.bot, m.side === 'w' ? 'b' : 'w', m.time);
    if (lesson) setLessonGame({ ...lesson, key: match.value!.key });
  };

  let panel;
  if (m.result) {
    const { title, text } = howItEnded(m.result.result, m.result.reason, names, m.side);
    panel = (
      <ResultSlip
        title={title} text={text} onReview={m.saved ? () => go(paths.review(m.saved!)) : null} reviewing={saving.value === 'failed' || saving.value === 'shut' ? 'Kaydedilemedi' : 'Kaydediliyor…'}
        below={myKind.value === 'kahve' && <Fortune game={m.key} side={m.side} result={m.result.result} plies={m.moves.length} />}
        extra={<>{m.rating && <NewElo change={m.rating} results={card?.results} />}{saving.value === 'failed' && !m.saved && <p>Sunucuya ulaşamadık. Oyun bu cihazda duruyor{m.left ? ', puanın o ulaşınca değişir' : ''}. <button type="button" class="metin-dugme" onClick={() => void deliver()}>Yeniden gönder</button></p>}{saving.value === 'shut' && !m.saved && <p>Bu tarayıcıda oturumun kapanmış. Oyun burada duruyor, yeniden giriş yapınca deftere geçer.</p>}</>}
      >
        {lesson && <Button kind="ikincil" onClick={() => go(paths.school)}>Perihan’a dön</Button>}
        <Button kind="ikincil" onClick={again}>Renk değiştir, yeniden</Button>
        <button type="button" class="metin-dugme" onClick={() => { forget(); out(); }}>Başka rakip</button>
      </ResultSlip>
    );
  } else if (mind.value === 'broken') {
    panel = (
      <section class="kagit k-soru-fisi" role="alert">
        <p>{engineState.value.phase === 'failed' && engineState.value.why === 'wasm' ? 'Bu tarayıcı motoru çalıştıramıyor, bu yüzden bot oynayamıyor. Güncel bir tarayıcıda oyun kaldığı yerden sürer.' : `${bot.name} masaya gelemedi: motor yüklenemedi. Oyun kaldığı yerde duruyor.`}</p>
        <div class="dugmeler"><Button onClick={() => { mind.value = 'idle'; think(); }}>Yeniden dene</Button></div>
      </section>
    );
  } else {
    const loading = turn !== m.side && engineState.value.phase === 'loading';
    panel = <div class="k-durum"><p role="status">{loading ? `${bot.name} masaya geliyor…` : turn === m.side ? 'Sıra sende.' : `${bot.name} düşünüyor.`}</p></div>;
  }

  return (
    <Frame title={`${bot.name} ile, ${timeText(time)}`} back={out} backLabel="Klasik’e dön" wide tools={<AboutButton />}>
      <Duel
        key={m.key} moves={moves} orientation={m.side} white={player('w')} black={player('b')} movable={!m.result && turn === m.side}
        base={time?.base ?? null} onMove={playMine} panel={panel}
        premove={premove.value} {...(m.result ? {} : { onPremove: (p) => { premove.value = p; } })}
        actions={m.result ? <span class="k-eylem" /> : (
          <div class="k-eylem">
            {!m.left && <button type="button" class="dugme ikincil" disabled={!canTakeBack(m)} onClick={takeBack}>Geri al</button>}
            <Sure again={atStake(m) ? `Yenilgi yazılır${lossOf(m.bot)}. Emin misin?` : 'Emin misin?'} onSure={giveUp}>{m.moves.length < 2 ? 'Vazgeç' : 'Terk et'}</Sure>
          </div>
        )}
      />
    </Frame>
  );
}
