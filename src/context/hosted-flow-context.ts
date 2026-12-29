import { createContext } from 'react';
import type { HostedPlace, TargetVerdict } from '@/utils/hosted-target';

/**
 * Where the flow on the hosted login page is mounted, and the verdict on the page's own target, judged at mount. For a
 * visit that belongs to a company's login page, that page is the sign-in page.
 */
export type HostedFlow = { target: TargetVerdict; place: HostedPlace };

/** Undefined outside a flow and on a page that does not judge the hosted session. */
export const HostedFlowContext = createContext<HostedFlow | undefined>(undefined);
