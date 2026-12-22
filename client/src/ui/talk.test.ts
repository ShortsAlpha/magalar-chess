import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
vi.stubGlobal('document', { hidden: false });
vi.stubGlobal('addEventListener', () => undefined);
const said = vi.fn();
vi.mock('../audio', () => ({ sound: { said } }));
const { BOTS, Chat, mute, muted } = await import('./talk');

const line = (id: string, text: string, more = {}) => ({ id, name: id, text, color: 'red', ...more });

describe('chat', () => {
  let chat: InstanceType<typeof Chat>;
  beforeEach(() => { vi.useFakeTimers(); said.mockClear(); chat = new Chat(); muted.value = []; });

  it('counts, sounds and shows a bubble for others, but not for my own words', () => {
    chat.hear(line('p2', 'selam'));
    chat.hear(line('p1', 'selam', { mine: true }));
    expect([chat.unread.value, said.mock.calls.length, Object.keys(chat.bubbles.value)]).toEqual([1, 1, ['p2']]);
    vi.advanceTimersByTime(6100);
    expect(chat.bubbles.value).toEqual({});
    expect(chat.lines.map((l) => l.text)).toEqual(['selam', 'selam']);
  });
  it('keeps the newest bubble of a person for its whole time', () => {
    chat.hear(line('p2', 'bir'));
    vi.advanceTimersByTime(4000);
    chat.hear(line('p2', 'iki'));
    vi.advanceTimersByTime(4000);
    expect(chat.bubbles.value.p2?.text).toBe('iki');
  });
  it('counts nothing while the lines are being read', () => {
    chat.watched = true;
    chat.hear(line('p2', 'selam'));
    expect(chat.unread.value).toBe(0);
  });
  it('mutes one person, or all bots together, silently and also for what was said before', () => {
    chat.hear(line('p2', 'eski'));
    mute('p2', true);
    mute(BOTS, true);
    chat.unread.value = 0;
    said.mockClear();
    chat.hear(line('p2', 'yeni'));
    chat.hear(line('bot-3', 'Vezirini aldım', { bot: true }));
    chat.hear(line('p3', 'ben buradayım'));
    expect([chat.lines.map((l) => l.id), chat.unread.value, said.mock.calls.length]).toEqual([['p3'], 1, 1]);
    expect(JSON.parse(store.get('susturulan')!)).toEqual(['p2', BOTS]);
    mute('p2', false);
    expect(chat.lines.map((l) => l.text)).toEqual(['eski', 'yeni', 'ben buradayım']);
  });
  it('puts the cursor into the field after a click with a mouse, once, and gives the focus back', () => {
    const button = { focus: vi.fn(), isConnected: true };
    chat.summon(button, true);
    expect([chat.takeFocus(), chat.takeFocus()]).toEqual([true, false]);
    expect(chat.giveBack()).toBe(button);
    expect(chat.giveBack()).toBeNull();
    chat.summon(button, false);
    expect(chat.takeFocus(), 'no keyboard on a touch screen').toBe(false);
  });
  it('starts empty for a new game, and shows what I missed without noise', () => {
    chat.hear(line('p2', 'selam'));
    chat.clear();
    expect([chat.lines.length, chat.unread.value, Object.keys(chat.bubbles.value).length]).toEqual([0, 0, 0]);
    said.mockClear();
    chat.recall([line('p2', 'bir'), line('p3', 'iki')]);
    expect([chat.lines.length, chat.unread.value, said.mock.calls.length]).toEqual([2, 0, 0]);
  });
});
