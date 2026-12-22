import type { BotId } from './bots';

const L = { stroke: '#2a1a10', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' } as const;
/** Each regular is known by what he or she puts down next to the board. */
const ART: Record<BotId, preact.ComponentChildren> = {
  // A tray with two glasses of tea
  cirak: <>
    <path {...L} fill="#c9ced1" d="M5 35c0-3 8-5 19-5s19 2 19 5-8 6-19 6-19-3-19-6Z" />
    <path {...L} fill="#b3401c" d="M12 15h10c0 5-3 6-3 9s3 4 3 7c0 2-1 3-3 3h-4c-2 0-3-1-3-3 0-3 3-4 3-7s-3-4-3-9Z" />
    <path {...L} fill="#b3401c" d="M27 13h10c0 5-3 6-3 9s3 4 3 7c0 2-1 3-3 3h-4c-2 0-3-1-3-3 0-3 3-4 3-7s-3-4-3-9Z" />
    <path {...L} fill="none" d="M15 11c-1-2 1-3 0-5M31 9c-1-2 1-3 0-5" />
  </>,
  // The roof sign of a taxi
  taksici: <>
    <path {...L} fill="#f0b429" d="M10 32 14 15h20l4 17Z" /><path {...L} fill="#2a1a10" d="M6 32h36v6H6Z" />
    <path fill="#2a1a10" d="M13.500 20h3.500v3.500h-3.500zM20.500 20H24v3.500h-3.500zM27.500 20H31v3.500h-3.500zM17 23.500h3.500V27H17zM24 23.500h3.500V27H24zM31 23.500h3.500V27H31z" />
  </>,
  // Comb and scissors
  berber: <>
    <path {...L} fill="none" stroke-width={3} d="M20 27 36 6M28 27 12 6" /><circle {...L} cx="15" cy="34" r="6" fill="#f6edd8" /><circle {...L} cx="33" cy="34" r="6" fill="#f6edd8" />
    <circle cx="24" cy="22" r="2" fill="#2a1a10" />
  </>,
  // Folded newspaper and glasses
  emekli: <>
    <path {...L} fill="#f3ead4" d="M7 10h30v26H7Z" /><path {...L} fill="#e2d4b2" d="M37 14h5v22H11v-0" /><path {...L} fill="none" d="M12 16h20M12 21h9M12 25h9" />
    <circle {...L} cx="24" cy="32" r="5.500" fill="#dceaea" /><circle {...L} cx="37" cy="32" r="5.500" fill="#dceaea" /><path {...L} fill="none" d="M29.500 31c1-1 1.500-1 2 0" />
  </>,
  // A chess book with a bookmark
  ogretmen: <>
    <path {...L} fill="#7a211c" d="M10 7h26c2 0 3 1 3 3v31H12c-3 0-4-2-4-4V9c0-1 1-2 2-2Z" /><path {...L} fill="#f6edd8" d="M39 34H12c-3 0-4 1-4 3.500S9 41 12 41h27" />
    <path fill="#f0c25a" d="M20 29v-3l2-1c-1-3-3-3-4-6l4-7c5 0 9 4 9 11v6Z" /><path fill="#d9a441" d="M31 34h4v9l-2-2-2 2Z" />
  </>,
  // The copper coffee pot
  kahveci: <>
    <path {...L} fill="#8a4a22" d="M12 15h20l-2 8c4 3 5 6 5 10 0 5-4 8-13 8S9 38 9 33c0-4 1-7 5-10Z" /><path {...L} fill="#c98a55" d="M12 15h20l-1 4H13Z" />
    <path {...L} fill="none" stroke-width={3.500} d="M31 19 45 11" /><path {...L} fill="none" d="M19 10c-2-2 2-3 0-6M26 10c-2-2 2-3 0-6" /><path fill="none" stroke="#e8b98a" stroke-width="2" stroke-linecap="round" d="M14 31c1 3 3 5 6 5" />
  </>,
};
export const BotArt = ({ id }: { id: BotId }) => <svg viewBox="0 0 48 48" class="k-bot-resim" aria-hidden="true">{ART[id]}</svg>;
