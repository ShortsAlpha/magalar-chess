import type { NightView } from '@shared';
import { go } from '../../net/route';
import { tell } from '../../net/store';
import { Button } from '../bits';
import { modeName } from '../modes';
import { counts2, upNext } from './night';
import { Twice } from './Twice';

/** Under the result of a game of the night: the way on. */
export function NightNext({ n, host, hostName, onEnd, onLook }: { n: NightView; host: boolean; hostName: string; onEnd: () => void; onLook: () => void }) {
  const next = upNext(n);
  const double = next && counts2(n, n.games.length);
  return (
    <div class="dugmeler">
      {!next ? <Button onClick={onEnd}>Gecenin sonu</Button> : host ? (
        <>
          <Button onClick={() => tell({ t: 'next' })}>Sıradaki el: {modeName(next)}{double && ', çift sayılır'}</Button>
          <Button kind="ikincil" onClick={() => tell({ t: 'again' })}>Masayı düzenle</Button>
          <Twice again="Eminsen yine bas, gece biter" onSure={() => tell({ t: 'endNight' })}>Geceyi bitir</Twice>
        </>
      ) : (
        <>
          <p class="bekleyis">Sıradaki el {modeName(next)}{double && ', çift sayılır'}. {hostName} başlatır.</p>
          <Button kind="ikincil" onClick={() => go('/arcade')}>Masalara dön</Button>
        </>
      )}
      <Button kind="sade" onClick={onLook}>Tahtaya bak</Button>
    </div>
  );
}
