import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const kept = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
vi.stubGlobal('document', { hidden: false });

/** Every source that was started: its end comes when the test says so. */
interface Fake { started: number; stopped: boolean; onended: (() => void) | null }
const sources: Fake[] = [];
const link = { connect: () => link, disconnect: () => undefined };
const ctx = {
  currentTime: 0,
  decodeAudioData: async () => ({ duration: 2 }),
  createGain: () => ({ ...link, gain: { value: 1, setTargetAtTime: () => undefined } }),
  createBufferSource: () => {
    const s = {
      ...link, context: ctx, buffer: null, started: 0, stopped: false, onended: null as (() => void) | null,
      start() { s.started = performance.now(); sources.push(s); }, stop() { s.stopped = true; s.onended?.(); },
    };
    return s;
  },
};
let air: { ctx: typeof ctx; master: object } | null = { ctx, master: {} };
vi.mock('./index', () => ({ onAir: () => air, sound: { tile: () => undefined } }));
const get = vi.fn(async (url: string) => ({
  ok: true, headers: new Headers({ 'content-type': url.includes('yok') ? 'text/html' : 'audio/mpeg' }), arrayBuffer: async () => new ArrayBuffer(8),
}));
vi.stubGlobal('fetch', get);
const { hushVoices, keepQuiet, speakLine, toggleVoices, voicesOff } = await import('./voices');

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe('voices', () => {
  // Once: the clock of the player never goes back.
  beforeAll(() => { vi.useFakeTimers(); });
  beforeEach(async () => {
    hushVoices();
    await pass(10_000);
    sources.length = 0;
    get.mockClear();
    air = { ctx, master: {} };
  });

  it('says one line at a time', async () => {
    expect(speakLine('cirak/hello-1')).toBe(true);
    await pass(10);
    expect([sources.length, get.mock.calls[0]![0]]).toEqual([1, '/ses/cirak/hello-1.mp3']);
    expect(speakLine('usta/hello-1')).toBe(false);
    sources[0]!.onended!();
    await pass(10);
    expect(speakLine('usta/hello-1')).toBe(true);
  });

  it('waits for the turn chime, and stops for it', async () => {
    keepQuiet(1200, true);
    speakLine('cirak/check-1');
    await pass(1100);
    expect(sources.length).toBe(0);
    await pass(200);
    expect(sources.length).toBe(1);
    keepQuiet(1200, true);
    expect(sources[0]!.stopped).toBe(true);
  });

  it('says nothing that comes too late', async () => {
    keepQuiet(4000);
    speakLine('cirak/check-1');
    await pass(9000);
    expect(sources.length).toBe(0);
    expect(speakLine('cirak/check-1')).toBe(true);
  });

  it('is silent about a recording that does not exist, and asks for it once', async () => {
    expect(speakLine('yok/hello-1')).toBe(true);
    await pass(10);
    expect(sources.length).toBe(0);
    expect(speakLine('yok/hello-1')).toBe(false);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('survives a lost connection', async () => {
    get.mockRejectedValueOnce(new TypeError('offline'));
    speakLine('cirak/win-1');
    await pass(10);
    expect(speakLine('cirak/win-1')).toBe(true);
  });

  it('has a switch of its own, which is remembered', async () => {
    speakLine('cirak/hello-1');
    await pass(10);
    toggleVoices();
    expect([voicesOff.value, sources[0]!.stopped, kept.get('bot-sesleri-kapali')]).toEqual([true, true, '1']);
    await pass(10);
    expect(speakLine('cirak/hello-2')).toBe(false);
    toggleVoices();
    expect([voicesOff.value, kept.get('bot-sesleri-kapali')]).toEqual([false, '0']);
  });

  it('fetches nothing while all sound is off, and nothing but names of lines', () => {
    expect(speakLine('../api/me')).toBe(false);
    air = null;
    expect(speakLine('cirak/hello-1')).toBe(false);
    expect(get).not.toHaveBeenCalled();
  });
});
