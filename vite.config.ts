import { readFileSync } from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import cssnano from 'cssnano';
import { defineConfig } from 'vite';
import EnvironmentPlugin from 'vite-plugin-environment';
import { dependencies, peerDependencies } from './package.json';

const baseExternal = [...Object.keys(dependencies), ...Object.keys(peerDependencies), 'react/jsx-runtime'];

// https://vite.dev/config/
export default defineConfig({
  // style.css points at dist/fonts/ by a relative url(), so the consumer's bundler resolves it.
  base: './',
  plugins: [
    react(),
    EnvironmentPlugin('all'),
    // Ships the push service worker unchanged as dist/passflow-push-sw.js, for apps to copy into their public folder.
    {
      name: 'passflow-push-sw',
      apply: 'build',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'passflow-push-sw.js',
          source: readFileSync(path.resolve(__dirname, 'src/push/passflow-push-sw.js'), 'utf8'),
        });
      },
    },
  ],
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  build: {
    lib: {
      entry: path.resolve(__dirname, 'src/index.ts'),
      formats: ['es', 'cjs'],
      // The package is "type": "module", so Node reads any .js file as ESM. The
      // CommonJS bundle must end in .cjs, or require() gets an empty object.
      fileName: (format, entryName) => (format === 'cjs' ? `${entryName}.cjs` : `${entryName}.${format}.js`),
    },
    rolldownOptions: {
      external: (id) => {
        return baseExternal.includes(id);
      },
      output: {
        globals: {
          react: 'React',
          'react-dom': 'ReactDOM',
          'react/jsx-runtime': 'jsxRuntime',
        },
        assetFileNames: (assetInfo) => {
          if (assetInfo.name?.endsWith('.css')) {
            return 'style.css';
          }
          if (assetInfo.name?.endsWith('.woff2')) {
            return 'fonts/[name][extname]';
          }
          return assetInfo.name;
        },
      },
    },
    target: 'esnext',
    sourcemap: true,
    emptyOutDir: true,
    minify: 'terser',
    // The package is React client code: frameworks with server components (Next.js App Router) load it as a
    // client module, so a server layout or page can import from it directly. A preamble, not a rolldown banner:
    // terser drops the banner's directive when it minifies.
    // The comments on the risk agent's run-time import stay, so an app's bundler leaves that import alone.
    terserOptions: { format: { preamble: "'use client';", comments: /webpackIgnore|@vite-ignore/ } },
    cssCodeSplit: false,
  },
  css: {
    postcss: {
      plugins: [
        cssnano({
          preset: 'default',
        }),
      ],
    },
  },
  assetsInclude: ['**/*.svg'],
});
