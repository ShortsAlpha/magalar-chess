import { Button } from './bits';
import { answerHeavy, chooseLook, graphics, heavy, shouldTell, tellNoMore, wayOut } from './graphics';

/** Said once: why the table looks plainer here, and how to get the full one. */
export function SlowNote() {
  if (!shouldTell()) return null;
  return (
    <aside class="kagit yavas-not" aria-label="Grafik hızlandırma kapalı">
      <p>Tarayıcında grafik hızlandırma kapalı. Oyun takılmasın diye masa hafif görünümde açılıyor.</p>
      <p>{wayOut()}</p>
      <div class="dugmeler">
        <Button onClick={tellNoMore}>Tamam</Button>
        {graphics() !== 'none' && <Button kind="sade" onClick={() => chooseLook('full')}>Yine de 3B dene</Button>}
      </div>
    </aside>
  );
}

/** In a game, once: the table has been stuttering for a while, and only the player decides what follows. */
export function HeavyNote() {
  if (!heavy.value) return null;
  return (
    <div class="kagit haber-sor" role="group" aria-label="Görünüm">
      <p>Masa bu bilgisayarda ağır çalışıyor. Hafif görünüme geçelim mi?</p>
      <div class="dugmeler">
        <Button onClick={() => answerHeavy(true)}>Geç</Button>
        <Button kind="sade" onClick={() => answerHeavy(false)}>Böyle kalsın</Button>
      </div>
    </div>
  );
}
