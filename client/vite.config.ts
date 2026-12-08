import { defineConfig } from 'vite';

/**
 * The client is a static bundle: no backend in v1 (a hotseat game runs entirely in the page, and bot
 * seats are driven by the same engine). `base: './'` keeps the build portable — it can be served from a
 * subdirectory or opened from a static host without rewriting asset URLs.
 *
 * The dev server must accept the Arena preview host, so `allowedHosts` is opened up and the server binds
 * to 0.0.0.0 as the preview environment requires.
 */
export default defineConfig({
  base: './',
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    allowedHosts: true,
  },
  preview: { host: '0.0.0.0', port: 4173, allowedHosts: true },
  build: { target: 'es2022', outDir: 'dist', sourcemap: true },
  esbuild: { target: 'es2022' },
});
