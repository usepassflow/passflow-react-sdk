import { createContext } from 'react';

/**
 * The page of this origin that a flow's `redirectUrl` names, and the path a sign-in that ends there moves
 * to in the app, with no new page load. Only for the ending: requests send the server the full address, because it
 * matches it against the app's registered redirect URLs.
 */
export type InAppAddress = { address: string; path: string };

export const InAppAddressContext = createContext<InAppAddress | null>(null);
