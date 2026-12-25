import { FIRST_DAY } from '@shared/classic/school/daily';
import type { DailyMonth } from '@shared/classic/school/net';
import { cap } from '@shared/classic/tr';
import { Icon } from '../../ui/art';
import { cx } from '../../ui/bits';
import { dayText, daysOf, monthsBack, monthText, otherMonth, SHORT_WEEK, weekday } from './days';

const STATE = { clean: 'ilk denemede çözdün', solved: 'gününde çözdün', late: 'sonradan çözdün', seen: 'çözümüne baktın' } as const;

const Star = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.700 5.700 6.300.8-4.600 4.300 1.200 6.200L12 17l-5.600 3 1.200-6.200L3 9.500l6.300-.8Z" /></svg>;

/** One month of the puzzle: what I solved on its day, later, or looked up, and what is still open. */
export function Calendar({ month, today, day, onMonth, onDay }: { month: DailyMonth; today: string; day: string; onMonth: (month: string) => void; onDay: (day: string) => void }) {
  const { days } = month;
  const blank = weekday(`${month.month}-01`);
  const first = FIRST_DAY.slice(0, 7), last = today.slice(0, 7);
  const months = monthsBack(first, last);
  const years = [...new Set(months.map((m) => m.slice(0, 4)))];
  return (
    <section class="kagit k-takvim" aria-label="Takvim">
      <header>
        <button type="button" aria-label="Önceki ay" disabled={month.month <= first} onClick={() => onMonth(otherMonth(month.month, -1))}><Icon name="geri" /></button>
        {/* Two years of pages: whoever wants to go far picks the month. */}
        <label>
          <select aria-label="Ay seç" value={month.month} onChange={(e) => onMonth(e.currentTarget.value)}>
            {years.map((y) => <optgroup key={y} label={y}>{months.filter((m) => m.startsWith(y)).map((m) => <option key={m} value={m}>{monthText(m)}</option>)}</optgroup>)}
          </select>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 9 7 7 7-7" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" /></svg>
        </label>
        <button type="button" aria-label="Sonraki ay" disabled={month.month >= last} onClick={() => onMonth(otherMonth(month.month, 1))}><Icon name="ileri" /></button>
      </header>
      <ol>
        {SHORT_WEEK.map((name, i) => <li key={name} class="k-takvim-bas" aria-hidden="true" style={{ '--guc': i + 1 }}>{name}<i /></li>)}
        {daysOf(month.month).map((d, i) => {
          const state = days[d];
          const open = d >= FIRST_DAY && d <= today;
          return (
            <li key={d} style={i ? undefined : { gridColumnStart: blank + 1 }}>
              <button
                type="button" class={cx('k-gun-kare', state, d === today && 'bugun')} disabled={!open} aria-current={d === day ? 'date' : undefined}
                aria-label={`${dayText(d, today)}${state ? `, ${STATE[state]}` : open ? ', açık' : ''}`} title={state && cap(STATE[state])} onClick={() => onDay(d)}
              >
                <span>{i + 1}</span>
                {state === 'clean' ? <Star /> : state === 'solved' || state === 'late' ? <Icon name="tamam" /> : state === 'seen' ? <Icon name="goz" /> : null}
              </button>
            </li>
          );
        })}
      </ol>
      <p>Pazartesi kolay, pazar zor. İstediğin güne dön.</p>
    </section>
  );
}
