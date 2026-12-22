import type { GameView } from '@shared';
import { dative } from '../ek';
import { bill, orderedText } from '../social';

/** Tonight's bill, a joke: who drank what, and who ordered for whom. The tea debt is kept elsewhere. */
export function Hesap({ v }: { v: GameView }) {
  const { drunk, orders } = bill.value;
  if (!drunk.length && !orders.length) return null;
  const wide = matchMedia('(min-width: 620px) and (min-height: 860px)').matches;
  const name = (seat: number) => v.seats[seat]?.name ?? '';
  return (
    <details class="kagit hesap" open={wide}>
      <summary>Hesap <small>{drunk.reduce((n, d) => n + d.items.reduce((m, i) => m + i.n, 0), 0)} kalem</small></summary>
      <ul>
        {drunk.map((d) => <li key={d.seat}><b>{name(d.seat)}</b><span>{d.items.map((i) => `${i.n} ${orderedText(i.kind)}`).join(', ')}</span></li>)}
        {orders.map((o, i) => <li key={`o${i}`} class="ismarladi"><span>{name(o.from)}, {dative(name(o.to))} {orderedText(o.kind)} ısmarladı</span></li>)}
      </ul>
    </details>
  );
}
