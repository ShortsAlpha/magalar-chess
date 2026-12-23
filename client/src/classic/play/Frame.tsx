import type { ComponentChildren } from 'preact';
import type { IconName } from '../../ui/art';
import { path } from '../../net/route';
import { cx, MuteButton, RoundButton, VoiceButton } from '../../ui/bits';
import { placeOf } from './paths';
import '../review/review.css';
import './play.css';

/** Header and background of every Klasik screen that is not a review. */
export function Frame({ title, back, backLabel, icon = 'geri', tools, children, wide, also }: {
  title: string; back: () => void; backLabel: string; icon?: IconName; tools?: ComponentChildren; children: ComponentChildren; /** One more class for the page. */ also?: string; /** No heading row on phones: the board needs it. */ wide?: boolean;
}) {
  return (
    <main class={cx('k-sayfa', wide && 'k-dar', also)}>
      <header class="k-ust">
        <RoundButton icon={icon} label={backLabel} onClick={back} />
        <h1>{title}</h1>
        <div class="k-ust-son">{tools}<MuteButton />{/* Only the regulars have a voice. */ placeOf(path.value)?.at === 'bot' && <VoiceButton />}</div>
      </header>
      {children}
    </main>
  );
}
