import { createContext } from 'react';

/**
 * A full address on this origin that a flow's `successAuthRedirect` names, and the path a sign-in that ends there moves
 * to in the app, with no new page load. Only for the ending: requests send the server the address itself, because the
 * server matches it against the app's registered redirect URLs.
 */
export type InAppAddress = { address: string; path: string };

export const InAppAddressContext = createContext<InAppAddress | null>(null);
