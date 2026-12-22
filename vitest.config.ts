import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@shared': fileURLToPath(new URL('shared', import.meta.url)) } },
  test: { testTimeout: 60_000, include: ['tests/*.test.ts', 'client/src/**/*.test.ts'] },
});
