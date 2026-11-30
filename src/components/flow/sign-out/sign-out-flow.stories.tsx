import type { Meta, StoryObj } from '@storybook/react-vite';
import type { SignOutInfo } from '@/hooks/use-sign-out';
import { SignOutFlow } from './index';

/**
 * The sign-out flow against `GET /oidc/end_session/info` and `POST /oidc/end_session`.
 *
 * `Default` talks to whatever answers those relative paths: add `&client_id=…` (and, if wanted,
 * `&post_logout_redirect_uri=…&state=…`) to the iframe URL. The other stories answer the info request themselves.
 * Sign out there signs nobody out: the server answer is a refusal, so the screen shows its sign-out error.
 */
const meta = {
  title: 'Flows/SignOutFlow',
  component: SignOutFlow,
  parameters: {
    controls: { disable: true },
  },
} satisfies Meta<typeof SignOutFlow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

const clientId = 'story-app';

/** The path alone: the info request carries `?client_id=…`, which must not decide the match. */
const requestPath = (input: RequestInfo | URL): string => {
  if (typeof input === 'string') return new URL(input, window.location.href).pathname;
  return input instanceof URL ? input.pathname : new URL(input.url).pathname;
};

type InfoAnswer = { body: SignOutInfo } | { status: number } | 'never';

/** Answers the info request with `answer`, and every sign-out with a refusal, while the story is shown. */
const serve =
  (answer: InfoAnswer): Story['beforeEach'] =>
  () => {
    const realFetch = window.fetch;
    const url = new URL(window.location.href);
    url.searchParams.set('client_id', clientId);
    window.history.replaceState(window.history.state, '', url);

    window.fetch = async (input, init) => {
      const path = requestPath(input);
      if (path === '/oidc/end_session/info') {
        if (answer === 'never') return new Promise<Response>(() => {});
        if ('status' in answer) return new Response(null, { status: answer.status });
        return Response.json(answer.body);
      }
      if (path === '/oidc/end_session') return Response.json({ error: 'invalid_request' }, { status: 403 });
      return realFetch(input, init);
    };

    return () => {
      window.fetch = realFetch;
      const restored = new URL(window.location.href);
      restored.searchParams.delete('client_id');
      window.history.replaceState(window.history.state, '', restored);
    };
  };

/** A first-party app with a signed-in account. Sign out shows the error a refused sign-out gets. */
export const Ready: Story = {
  beforeEach: serve({ body: { csrf_token: 'csrf-story', app_name: 'Acme Notes', account: 'alex@example.com' } }),
};

/** An app the server does not name: the generic title. */
export const ReadyNoAppName: Story = {
  beforeEach: serve({ body: { csrf_token: 'csrf-story', account: 'alex@example.com' } }),
};

/** The info request never answers. */
export const Loading: Story = {
  beforeEach: serve('never'),
};

/** The info request fails with a 500 and no body. */
export const InfoFailed: Story = {
  beforeEach: serve({ status: 500 }),
};
