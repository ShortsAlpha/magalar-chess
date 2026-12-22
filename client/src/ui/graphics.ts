import { computed, signal } from '@preact/signals';

/** What the browser can draw with. Many people have hardware acceleration switched off; WebGL then runs on the processor. */
export type Graphics = 'card' | 'software' | 'none';

const SOFTWARE = /warp|basic render|swiftshader|llvmpipe|softpipe|software/i;

/** Exported for the test: `ask` opens a context, strict or not, and names the renderer. */
export function judge(ask: (strict: boolean) => string | null): Graphics {
  const strict = ask(true);
  if (strict !== null) return SOFTWARE.test(strict) ? 'software' : 'card';
  return ask(false) === null ? 'none' : 'software';
}

function ask(strict: boolean): string | null {
  try {
    const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: strict });
    if (!gl) return null;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  } catch { return null; }
}

let known: Graphics | undefined;
/** Asks once; opening a context is not free. */
export const graphics = (): Graphics => (known ??= judge(ask));

const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };

/** '1': always the full table, '0': always the light one, nothing: as the browser can. */
const LOOK = 'masa-3b';
const TOLD = 'hizlandirma-notu';

export type Look = 'auto' | 'full' | 'light';
const look = signal<Look>(({ 1: 'full', 0: 'light' } as Record<string, Look>)[read(LOOK) ?? ''] ?? 'auto');
/** Until the page is loaded again: the player took the light table when asked, or the full one could not be built. */
export const slow = signal(false);

/** Whether the table is the flat one. Read by everything that draws it or talks about it. */
export const lightTable = computed(() =>
  graphics() === 'none' || look.value === 'light' || (look.value === 'auto' && (slow.value || graphics() === 'software')));

export function chooseLook(to: 'full' | 'light'): void {
  look.value = to;
  write(LOOK, to === 'full' ? '1' : '0');
  tellNoMore();
}
/** The full table failed to stand up: from now on the light one, also for those who had chosen. */
export function distrust(): void {
  look.value = 'auto';
  slow.value = true;
}

/** The full table has been running badly for a while. Never decided here: the player is asked, once. */
export const heavy = signal(false);
let asked = false;
export function runsHeavy(): void {
  if (asked || look.peek() !== 'auto') return;
  asked = heavy.value = true;
}
export function answerHeavy(light: boolean): void {
  heavy.value = false;
  if (light) slow.value = true;
}

const told = signal(read(TOLD) === '1');
export const shouldTell = () => !told.value && look.value === 'auto' && graphics() !== 'card';
export function tellNoMore(): void {
  told.value = true;
  write(TOLD, '1');
}

/** Where the switch is, in the words of this browser. */
export function wayOut(agent = navigator.userAgent): string {
  const own = (address: string, name = 'grafik hızlandırmayı') => `Açmak için adres çubuğuna ${address} yaz, ${name} aç, sonra tarayıcıyı yeniden başlat.`;
  if (/Firefox\//.test(agent)) return 'Açmak için: Ayarlar > Genel > Performans, önerilen ayarları kullan. Sonra tarayıcıyı yeniden başlat.';
  if (/Edg\//.test(agent)) return own('edge://settings/system');
  if (/OPR\//.test(agent)) return own('opera://settings/system', 'donanım hızlandırmayı');
  if (/Chrome\//.test(agent) && !/Mobile/.test(agent)) return own('chrome://settings/system');
  return 'Açmak için tarayıcının ayarlarında donanım hızlandırmayı ara, sonra tarayıcıyı yeniden başlat.';
}
