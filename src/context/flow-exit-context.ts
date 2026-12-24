import { createContext } from 'react';

/** Leaves the general error screen for the flow's own sign-in form. Undefined outside a `PassflowFlow`. */
export const FlowExitContext = createContext<(() => void) | undefined>(undefined);
