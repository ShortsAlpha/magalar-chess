import { useEffect, useRef } from 'preact/hooks';
import { nightTable, type NightView } from '@shared';
import { go } from '../../net/route';
import { amHost, room, tell } from '../../net/store';
import { Button, cx, fit } from '../bits';
import { Drink } from '../Drink';
import { endOf, nameOf, wonText } from './night';
import { Face, NightTable } from './Table';
import './night.css';

/** The end of the night: who has won it, the whole table, and the bill. */
export function NightEnd({ n, children }: { n: NightView; children?: preact.ComponentChildren }) {
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (!document.activeElement?.matches('input, textarea')) head.current?.focus({ preventScroll: true }); }, []);
  const end = endOf(n);
  const rows = nightTable(n);
  const host = room.value?.seats.find((s) => s.playerId === room.value?.hostId)?.name ?? room.value?.spectators.find((s) => s.playerId === room.value?.hostId)?.name ?? 'Masa sahibi';
  return (
    <section class="sonuc gece-sonu" aria-labelledby="gece-sonu">
      <div class="sonuc-ic">
        <div class="gece-sonu-duzen">
          <div class="gece-galip">
            <header>
              <p>Kahvehane gecesi bitti</p>
              <h2 id="gece-sonu" ref={head} tabIndex={-1}><small>{end.title}</small> <span class="gizli-yazi">{end.first.map((who) => nameOf(n, who)).join(' ve ')}</span></h2>
            </header>
            <ul class={cx('gece-galipler', end.first.length > 1 && 'kalabalik')} aria-hidden="true">
              {end.first.map((who) => (
                <li key={who}>
                  <span class="madalya"><Face n={n} who={who} size={end.first.length > 1 ? 110 : 168} /></span>
                  <span class="tas isim-tasi"><span class={cx('isim', fit(nameOf(n, who)))}>{nameOf(n, who)}</span></span>
                </li>
              ))}
            </ul>
            <p class="gece-ozet">{rows[0] && (end.first.length > 1 ? `${rows[0].points} puanda buluştular, sıra ayrılmadı.` : wonText(rows[0].points, rows[0].wins, n.games.length))}{end.human && <> {end.human}</>}</p>
          </div>
          <NightTable n={n} />
          <div class="kagit gece-hesap">
            <h3>Hesap</h3>
            {n.bill && (
              <div class="gece-hesap-satir" aria-hidden="true">
                <span class="odeyen">{n.bill.who.map((who) => <Face key={who} n={n} who={who} size={46} lost />)}</span>
                <span class="cay-tepsisi">{Array.from({ length: n.bill.teas }, (_, i) => <Drink key={i} kind="cay" />)}</span>
              </div>
            )}
            <p><b>{end.bill}</b>{n.bill && ' Veresiye defterine yazıldı.'}</p>
          </div>
        </div>
        {children}
        <div class="dugmeler">
          {amHost.value ? <Button onClick={() => tell({ t: 'again' })}>Yeni gece</Button> : <p class="bekleyis">Yeni geceyi {host} açar.</p>}
          {/* From the waiting room there is a shorter way to a single game; after a game one goes there first. */}
          {amHost.value && room.value?.status === 'waiting' && <Button kind="ikincil" onClick={() => tell({ t: 'night', program: null })}>Tek el oyna</Button>}
          <Button kind="ikincil" onClick={() => go('/arcade')}>Masalara dön</Button>
        </div>
      </div>
    </section>
  );
}
