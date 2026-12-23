// Dev only (not in the package): the consent page as the hosted login app mounts it on /web/consent, for the Playwright
// checks in a real browser. It has no provider, as there: the page works from `consent_challenge_id` on its URL and calls
// the server by relative paths. Keep it in step with login-app/src/App.tsx in the server repo.
import { ConsentFlow } from '@/components/flow';

export const ConsentApp = () => <ConsentFlow />;
