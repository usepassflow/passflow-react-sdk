import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const { USECASE_KEY: key, USECASE_CERT: cert, USECASE_API: api } = process.env;

// The demo app bundled for the browser tests. The dev server sends it as hundreds of modules on every page load, so a
// test that loads a page inside an assertion can run out of time on a slow machine. NODE_ENV=development keeps React's
// development checks.
export default defineConfig({
  root: path.resolve(__dirname, '..'),
  plugins: [
    react(),
    // The recording shows the title of the tab.
    { name: 'title', transformIndexHtml: (html) => (key ? html.replace('<title>Passflow<', '<title>Acme Portal<') : html) },
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '../src'),
      // The README's examples, which the demo shows, import the package by its name.
      '@passflow/react': path.resolve(__dirname, '../src/index.ts'),
    },
  },
  // The demo reads its server's address from the environment. The tests always use the default one, the recording its own.
  define: { 'process.env.PASSFLOW_URL': api ? JSON.stringify(api) : 'undefined' },
  assetsInclude: ['**/*.svg'],
  // The recording of the use cases serves the demo at real addresses, which only its container knows.
  preview:
    key && cert ? { host: '127.0.0.1', allowedHosts: ['app.example.com', 'demo.passflow.cloud'], https: { key, cert } } : {},
  build: { outDir: path.resolve(__dirname, '../demo-static'), emptyOutDir: true, minify: false },
});
