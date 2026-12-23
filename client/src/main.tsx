// Stays first: it may send us to another address.
import { leaving } from './net/https';
import '@fontsource/alfa-slab-one/latin.css';
import '@fontsource/alfa-slab-one/latin-ext.css';
import '@fontsource-variable/albert-sans';
import './styles.css';
import { render } from 'preact';
import { App } from './ui/App';

// Development only: `?mock=…` plays every screen without a server. See ui/dev/mock.ts.
if (import.meta.env.DEV) {
  if (new URLSearchParams(location.search).has('mock')) (await import('./ui/dev/mock')).install();
  // A handle for scripts that play through the real screen.
  Object.assign(window, { masa: { ...await import('./net/store'), ...await import('./ui/game/control'), ...await import('./ui/game/check'), ...await import('./ui/table'), ...await import('./audio'), ...await import('./ui/graphics'), ...await import('./ui/social'), ...await import('./ui/game/aim') } });
}
if (!leaving) render(<App />, document.getElementById('app')!);
