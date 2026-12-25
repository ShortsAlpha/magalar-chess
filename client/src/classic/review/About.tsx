import { useState } from 'preact/hooks';
import { Button, Dialog } from '../../ui/bits';
import { STOCKFISH } from '../engine';

export function AboutButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" class="yuvarlak" aria-label="Motor hakkında" title="Motor hakkında" onClick={() => setOpen(true)}><b class="k-i" aria-hidden="true">i</b></button>
      <About open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** Licence duties for the engine, reachable wherever it works. */
export function About({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} label="Motor hakkında">
      <h2>Motor hakkında</h2>
      <p>Hamlelere {STOCKFISH.name} bakıyor. Stockfish ayrı bir programdır, burada değiştirilmeden kullanılır ve kendi tarayıcında çalışır; oyunların bunun için bir yere gönderilmez.</p>
      <p>
        Lisansı {STOCKFISH.licence}: <a href={STOCKFISH.licenceUrl} target="_blank" rel="noreferrer">lisans metni</a>, <a href={STOCKFISH.source} target="_blank" rel="noreferrer">kaynak kodu</a>.
      </p>
      <p>Açılış adları lichess-org/chess-openings tablosundan (CC0). Açıklamalar bu sitenin kendi kodu; her biri tahtada ya da motorun hattında doğrulanır.</p>
      <p>Bulmacalar Lichess’in açık bulmaca veritabanından (CC0), <a href="https://database.lichess.org" target="_blank" rel="noreferrer">database.lichess.org</a>.</p>
      <div class="dugmeler"><Button onClick={onClose}>Tamam</Button></div>
    </Dialog>
  );
}
