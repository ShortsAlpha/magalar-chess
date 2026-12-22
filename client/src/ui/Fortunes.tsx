import { useSignal } from '@preact/signals';
import { cx, fit } from './bits';
import { Drink } from './Drink';
import { genitive } from './ek';
import { fortune, type Fate } from './fal';

export interface Reader { seat: number; name: string; fate: Fate }

/** The cups of everyone who drank coffee, upside down; a tap reads one. Mine is read first. */
export function Fortunes({ gameId, readers, mine }: { gameId: string; readers: Reader[]; mine: number | null }) {
  const picked = useSignal<number | null>(null);
  if (!readers.length) return null;
  const now = readers.find((r) => r.seat === picked.value) ?? readers.find((r) => r.seat === mine) ?? readers[0]!;
  return (
    <section class="fal" aria-label="Kahve falı">
      {readers.length > 1 && (
        <div class="fincanlar">
          {readers.map((r) => (
            <button key={r.seat} type="button" aria-pressed={r === now} aria-label={`${genitive(r.name)} falı`} class={cx(r === now && 'secili')} onClick={() => { picked.value = r.seat; }}>
              <Drink kind="kahve" turned /><span class={cx('isim', fit(r.name))}>{r.name}</span>
            </button>
          ))}
        </div>
      )}
      <div class="kagit fal-fisi" aria-live="polite">
        {/* They all share one place, so changing the cup moves nothing. */}
        {readers.map((r) => (
          <div key={r.seat} class={cx(r === now && 'acik')} aria-hidden={r !== now}>
            <h3>{r.seat === mine ? 'Senin falın' : `${genitive(r.name)} falı`}</h3>
            <p>{fortune(gameId, r.seat, r.fate)}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
