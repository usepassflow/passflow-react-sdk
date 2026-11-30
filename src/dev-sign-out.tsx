// Dev only (not in the package): the sign-out confirmation as the hosted login app mounts it on /web/signout, for a
// manual run in a real browser. It calls the server by relative paths, so the page must be served from the server's
// origin (or through a proxy that forwards /oidc/* to it).
import { SignOutFlow } from '@/components/flow';

export const SignOutApp = () => <SignOutFlow />;
