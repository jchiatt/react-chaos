import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// The example runs react-chaos from this repository's source, so it always
// shows the current code and needs no build step. `dedupe` makes the library
// use this example's React: two copies would break hooks and context.
export default defineConfig({
  resolve: {
    alias: {
      'react-chaos': fileURLToPath(
        new URL('../../src/index.ts', import.meta.url),
      ),
    },
    dedupe: ['react', 'react-dom'],
  },
  server: {
    fs: { allow: ['../..'] },
  },
  test: {
    environment: 'jsdom',
  },
});
