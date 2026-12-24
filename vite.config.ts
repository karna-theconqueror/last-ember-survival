import { defineConfig } from 'vite';

export default defineConfig(() => ({
  // GitHub Pages hosts the repo at /last-ember-survival/; local dev stays at /.
  base: process.env.GITHUB_PAGES === 'true' ? '/last-ember-survival/' : '/',
  css: {
    // Use inline PostCSS options so Vite does not walk up to unrelated config files.
    postcss: {},
  },
  server: {
    host: '127.0.0.1',
    port: 5188,
    strictPort: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 4188,
    strictPort: true,
  },
  build: {
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three';
          return undefined;
        },
      },
    },
  },
}));
