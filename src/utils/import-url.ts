/**
 * Imports an ES module from a full URL at run time. The comments keep Vite and webpack, in this build and in an app
 * that bundles this package, from trying to resolve or bundle the URL.
 */
export const importUrl = (url: string): Promise<unknown> => import(/* @vite-ignore */ /* webpackIgnore: true */ url);
