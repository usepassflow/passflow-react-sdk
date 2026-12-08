import { afterEach, describe, expect, it, vi } from 'vitest';

const api = { configure: vi.fn(), createRequestToken: vi.fn() };

describe('importCastle', () => {
  afterEach(() => {
    vi.doUnmock('@castleio/castle-js');
    vi.resetModules();
  });

  // Bundlers expose the package's UMD build through import() either as named exports or under `default`.
  // A real namespace without a default export reads `default` as undefined; a Vitest mock throws instead, so the
  // named-exports shape names it.
  it.each([
    ['named exports', () => ({ ...api, default: undefined })],
    ['a default export', () => ({ default: api })],
  ])('gives the Castle API when the module has %s', async (_shape, factory) => {
    vi.resetModules();
    vi.doMock('@castleio/castle-js', factory);
    const { importCastle } = await import('@/utils/import-castle');

    const castle = await importCastle();

    expect(castle.configure).toBe(api.configure);
    expect(castle.createRequestToken).toBe(api.createRequestToken);
  });
});
