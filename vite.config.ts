import { fileURLToPath } from 'node:url';
import preact from '@preact/preset-vite';
import { defineConfig, loadEnv, type Plugin } from 'vite';

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/** Link previews want absolute addresses. The address itself stays out of the repo, see .dev.vars.example. */
const previews = (mode: string): Plugin => ({
  name: 'previews',
  transformIndexHtml(html) {
    const url = loadEnv(mode, path('.')).VITE_PUBLIC_URL;
    if (!url) return html;
    const { origin } = new URL(url);
    return {
      html: html.replace('content="/og.jpg"', `content="${origin}/og.jpg"`),
      tags: [{ tag: 'meta', attrs: { property: 'og:url', content: `${origin}/` }, injectTo: 'head' }],
    };
  },
});

export default defineConfig(({ mode }) => ({
  root: path('client'),
  envDir: path('.'),
  plugins: [preact(), previews(mode)],
  resolve: { alias: { '@shared': path('shared') } },
  build: { outDir: path('dist/client'), emptyOutDir: true },
  server: {
    host: '127.0.0.1',
    port: 5180,
    strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:8790', ws: true } },
  },
}));
