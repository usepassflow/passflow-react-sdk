import { readFileSync } from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import cssnano from 'cssnano';
import { defineConfig } from 'vite';
import EnvironmentPlugin from 'vite-plugin-environment';
import { dependencies, peerDependencies } from './package.json';

const baseExternal = [...Object.keys(dependencies), ...Object.keys(peerDependencies), 'react/jsx-runtime'];

const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

/** An Origin or Referer header as a URL when it parses and names a loopback host (the dev server's demo pages), else undefined. */
const localUrl = (value: unknown): URL | undefined => {
  if (typeof value !== 'string' || !value) return undefined;
  try {
    const url = new URL(value);
    return localHosts.has(url.hostname) ? url : undefined;
  } catch {
    return undefined;
  }
};

/**
 * Dev only: with PASSFLOW_PROXY_URL set, the dev server forwards the server paths the OIDC demo pages
 * (/web/consent, /device) and the provider call to that server. The device POSTs refuse a cross-origin Origin or
 * Referer, so both are rewritten to the issuer's origin (PASSFLOW_PROXY_ISSUER, else the proxy URL's origin) when they
 * come from a loopback page; any other value is left for the server to refuse.
 * Nothing here ships: the library build has no dev server, and `vite preview` gets no proxy.
 * Point it only at a local or dev server: the rewrite gets past that server's same-origin check on the device POSTs.
 */
const proxyUrl = process.env.PASSFLOW_PROXY_URL;
const devProxy = (() => {
  if (!proxyUrl) return undefined;
  const issuer = (process.env.PASSFLOW_PROXY_ISSUER ?? new URL(proxyUrl).origin).replace(/\/+$/, '');
  const route = {
    target: proxyUrl,
    changeOrigin: true,
    configure: (proxy: { on: (event: 'proxyReq', listener: (req: ProxyRequest) => void) => void }) => {
      proxy.on('proxyReq', (req) => {
        if (localUrl(req.getHeader('origin'))) req.setHeader('origin', issuer);
        const referer = localUrl(req.getHeader('referer'));
        if (referer) req.setHeader('referer', `${issuer}${referer.pathname}${referer.search}`);
      });
    },
  };
  return { '/oidc': route, '/settings': route, '/app/settings': route };
})();

type ProxyRequest = {
  getHeader: (name: string) => number | string | string[] | undefined;
  setHeader: (name: string, value: string) => void;
};

// https://vite.dev/config/
export default defineConfig(({ command, isPreview }) => ({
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
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      // The README's examples, which the demo shows, import the package by its name.
      '@passflow/react': path.resolve(__dirname, './src/index.ts'),
    },
  },
  // `vite preview` also runs as 'serve', and would take over the dev server's proxy.
  ...(devProxy && command === 'serve' && !isPreview && { server: { proxy: devProxy } }),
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
}));
