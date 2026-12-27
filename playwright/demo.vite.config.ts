import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The demo app bundled for the browser tests. The dev server sends it as hundreds of modules on every page load, so a
// test that loads a page inside an assertion can run out of time on a slow machine. NODE_ENV=development keeps React's
// development checks.
export default defineConfig({
  root: path.resolve(__dirname, '..'),
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '../src'),
      // The README's examples, which the demo shows, import the package by its name.
      '@passflow/react': path.resolve(__dirname, '../src/index.ts'),
    },
  },
  // The demo reads its server's address from the environment; the tests always use the default one.
  define: { 'process.env.PASSFLOW_URL': 'undefined' },
  assetsInclude: ['**/*.svg'],
  build: { outDir: path.resolve(__dirname, '../demo-static'), emptyOutDir: true, minify: false },
});
