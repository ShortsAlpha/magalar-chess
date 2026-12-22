import { Button } from './bits';
import { chooseLook, graphics, shouldTell, tellNoMore, wayOut } from './graphics';

/** Said once: why the table looks plainer here, and how to get the full one. */
export function SlowNote() {
  if (!shouldTell()) return null;
  return (
    <aside class="kagit yavas-not" aria-label="Grafik hızlandırma kapalı">
      <p>{graphics() === 'card' ? 'Masa bu bilgisayarda yavaş kaldı, oyun takılmasın diye hafif görünüme geçtik.' : 'Tarayıcında grafik hızlandırma kapalı. Oyun takılmasın diye masa hafif görünümde açılıyor.'}</p>
      {graphics() !== 'card' && <p>{wayOut()}</p>}
      <div class="dugmeler">
        <Button onClick={tellNoMore}>Tamam</Button>
        {graphics() !== 'none' && <Button kind="sade" onClick={() => chooseLook('full')}>Yine de 3B dene</Button>}
      </div>
    </aside>
  );
}
