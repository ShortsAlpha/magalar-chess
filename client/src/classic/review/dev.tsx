/**
 * Development only, not part of the site: opens the review for a pasted PGN, the free board and the personal report.
 * Run `npm run dev` and open /src/classic/review/dev.html. Reviews are kept in localStorage.
 */
import '@fontsource/alfa-slab-one/latin.css';
import '@fontsource/alfa-slab-one/latin-ext.css';
import '@fontsource-variable/albert-sans';
import '../../styles.css';
import { render } from 'preact';
import { useState } from 'preact/hooks';
import { makeReview } from '@shared/classic/review';
import { gameFromPgn, parsePgn } from '@shared/classic/rules';
import type { ClassicGame, Color, ReviewedGame } from '@shared/classic/types';
import { Button } from '../../ui/bits';
import { Engine } from '../engine';
import { PersonalReport } from './Report';
import { FreeScreen, ReviewScreen } from './ReviewScreen';

const SAMPLE = `[White "Beyaz"]
[Black "Berber Nuri"]
[BlackElo "1000"]
[Result "0-1"]
[Termination "Berber Nuri won by resignation"]

1. e4 e5 2. Nf3 f5 3. Bc4 d6 4. d4 fxe4 5. Nxe5 Qe7 6. Qh5+ Kd8 7. Bg5 dxe5 8. Bxe7+ Nxe7 9. Qxe5 a5
10. Nc3 Nbc6 11. Nxe4 Nxe5 12. dxe5 c6 13. O-O-O+ Kc7 14. Nd6 Nf5 15. Nf7 h6 16. Nxh8 a4 17. Ng6 Bc5
18. g4 Ne7 19. Rhe1 Nxg6 0-1`;
const KEY = 'klasik-dev';
type Kept = ReviewedGame & { me: Color | null };
const read = (): Record<string, Kept> => JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Kept>;
const keep = (k: Kept) => localStorage.setItem(KEY, JSON.stringify({ ...read(), [k.game.id]: k }));
const idOf = (text: string) => { let h = 7; for (const c of text) h = (h * 31 + c.charCodeAt(0)) | 0; return (h >>> 0).toString(36); };

type View = { at: 'menu' } | { at: 'game'; game: ClassicGame; me: Color | null; ply: number | null } | { at: 'free' } | { at: 'report' };

function Dev() {
  const q = new URLSearchParams(location.search);
  const [text, setText] = useState(q.get('pgn') ?? SAMPLE);
  const [me, setMe] = useState<Color | null>((q.get('me') as Color | null) ?? null);
  const [error, setError] = useState('');
  const open = (id: string, pgn: string, side: Color | null, ply: number | null): View | null => {
    const r = gameFromPgn(id, pgn);
    if (!r.ok) { setError(r.error); return null; }
    return { at: 'game', game: r.game, me: side, ply };
  };
  const [view, setView] = useState<View>(() => {
    const hash = Number(location.hash.slice(1)) || null;
    const what = q.get('ac');
    if (what === 'tahta') return { at: 'free' };
    if (what === 'rapor') return { at: 'report' };
    const kept = read()[q.get('oyun') ?? ''];
    if (kept) return { at: 'game', game: kept.game, me: kept.me, ply: hash };
    if (q.has('pgn')) { const r = gameFromPgn(idOf(text), text); if (r.ok) return { at: 'game', game: r.game, me, ply: hash }; }
    return { at: 'menu' };
  });
  const menu = () => setView({ at: 'menu' });

  if (view.at === 'game') {
    return (
      <ReviewScreen
        game={view.game} review={read()[view.game.id]?.review ?? null} me={view.me} at={view.ply} onBack={menu}
        onAt={(at) => history.replaceState(null, '', at === null ? location.pathname + location.search : `#${at}`)}
        onReviewed={(review) => keep({ game: view.game, review, me: view.me })}
      />
    );
  }
  if (view.at === 'free') return <FreeScreen onBack={menu} />;
  const list = Object.values(read());
  if (view.at === 'report') {
    return (
      <main style={{ padding: 24, display: 'grid', justifyItems: 'center', gap: 16 }}>
        <PersonalReport games={list} sideOf={(g) => read()[g.id]?.me ?? 'w'} onOpen={(id, at) => { const k = read()[id]!; setView({ at: 'game', game: k.game, me: k.me, ply: at }); }} />
        <Button kind="ikincil" onClick={menu}>Menü</Button>
      </main>
    );
  }
  return (
    <main style={{ maxWidth: 720, margin: '0 auto', padding: 24, display: 'grid', gap: 14 }}>
      <h1>Review playground</h1>
      <textarea style={{ width: '100%', height: 260, font: '14px monospace', padding: 10 }} value={text} onInput={(e) => setText(e.currentTarget.value)} />
      <p>{([null, 'w', 'b'] as const).map((c) => <label key={String(c)} style={{ marginRight: 16 }}><input type="radio" checked={me === c} onChange={() => setMe(c)} /> {c === 'w' ? 'White' : c === 'b' ? 'Black' : 'Spectator'}</label>)}</p>
      <div class="dugmeler">
        <Button onClick={() => { const v = open(idOf(text), text, me, null); if (v) setView(v); }}>Review</Button>
        <Button kind="ikincil" onClick={() => setView({ at: 'free' })}>Free board</Button>
        <Button kind="ikincil" onClick={() => setView({ at: 'report' })}>Report ({list.length})</Button>
        <Button kind="sade" onClick={() => { localStorage.removeItem(KEY); location.reload(); }}>Forget reviews</Button>
      </div>
      <p>{error}</p>
    </main>
  );
}
// For scripts that measure the engine in a real browser.
Object.assign(window, { klasik: { Engine, makeReview, parsePgn } });
render(<Dev />, document.getElementById('app')!);
