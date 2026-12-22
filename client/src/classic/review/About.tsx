import { Button, Dialog } from '../../ui/bits';
import { STOCKFISH } from '../engine';

/** Licence duties for the engine, reachable from every review. */
export function About({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} label="Motor hakkında">
      <h2>Motor hakkında</h2>
      <p>Hamlelere {STOCKFISH.name} bakıyor. Stockfish ayrı bir programdır, burada değiştirilmeden kullanılır ve kendi tarayıcında çalışır; oyunların bunun için bir yere gönderilmez.</p>
      <p>
        Lisansı {STOCKFISH.licence}: <a href={STOCKFISH.licenceUrl} target="_blank" rel="noreferrer">lisans metni</a>, <a href={STOCKFISH.source} target="_blank" rel="noreferrer">kaynak kodu</a>.
      </p>
      <p>Açılış adları lichess-org/chess-openings tablosundan (CC0). Açıklamalar bu sitenin kendi kodu; her biri tahtada ya da motorun hattında doğrulanır.</p>
      <div class="dugmeler"><Button onClick={onClose}>Tamam</Button></div>
    </Dialog>
  );
}
