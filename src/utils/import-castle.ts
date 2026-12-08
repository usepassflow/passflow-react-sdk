import type * as Castle from '@castleio/castle-js';

export type CastleApi = Pick<typeof Castle, 'configure' | 'createRequestToken'>;

/** Loads Castle's browser agent from its npm package, as a separate chunk, on first use. */
export const importCastle = (): Promise<CastleApi> =>
  import('@castleio/castle-js').then((module) => (module as { default?: CastleApi }).default ?? module);
