import type { LoginWebAppStyle, LoginWebAppTheme } from '@passflow/core';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { SignOutInfo } from '@/hooks/use-sign-out';
import { getLoginThemeCssVariables } from '@/utils/login-theme';
import { SignOutFlow } from './index';

/**
 * The sign-out flow against `GET /oidc/end_session/info` and `POST /oidc/end_session`, in the look `GET /app/settings`
 * answers.
 *
 * `Default` talks to whatever answers those relative paths: add `&client_id=…` (and, if wanted,
 * `&post_logout_redirect_uri=…&state=…`, `&app_id=…` for an app's look) to the iframe URL. The other stories answer
 * these requests themselves.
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
const appId = 'story-themed-app';

/** The path alone: the info request carries `?client_id=…`, which must not decide the match. */
const requestPath = (input: RequestInfo | URL): string => {
  if (typeof input === 'string') return new URL(input, window.location.href).pathname;
  return input instanceof URL ? input.pathname : new URL(input.url).pathname;
};

type InfoAnswer = { body: SignOutInfo } | { status: number } | 'never';

/**
 * Answers the info request with `answer`, and every sign-out with a refusal, while the story is shown. With a `theme`,
 * the URL names an app that has it.
 */
const serve =
  (answer: InfoAnswer, theme?: LoginWebAppTheme): Story['beforeEach'] =>
  () => {
    const realFetch = window.fetch;
    const url = new URL(window.location.href);
    url.searchParams.set('client_id', clientId);
    if (theme) url.searchParams.set('app_id', appId);
    window.history.replaceState(window.history.state, '', url);

    window.fetch = async (input, init) => {
      const path = requestPath(input);
      if (path === '/oidc/end_session/info') {
        if (answer === 'never') return new Promise<Response>(() => {});
        if ('status' in answer) return new Response(null, { status: answer.status });
        return Response.json(answer.body);
      }
      if (path === '/oidc/end_session') return Response.json({ error: 'invalid_request' }, { status: 403 });
      if (theme && path === '/app/settings') return Response.json({ login_app_theme: theme });
      return realFetch(input, init);
    };

    return () => {
      window.fetch = realFetch;
      const restored = new URL(window.location.href);
      restored.searchParams.delete('client_id');
      if (theme) restored.searchParams.delete('app_id');
      window.history.replaceState(window.history.state, '', restored);

      // The flow leaves the theme's variables on <html>, where they would colour the next story.
      if (theme) {
        for (const name of Object.keys(getLoginThemeCssVariables({}))) document.documentElement.style.removeProperty(name);
      }
    };
  };

const readyInfo: InfoAnswer = { body: { csrf_token: 'csrf-story', app_name: 'Acme Notes', account: 'alex@example.com' } };

/** A first-party app with a signed-in account. Sign out shows the error a refused sign-out gets. */
export const Ready: Story = {
  beforeEach: serve(readyInfo),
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

const logo = (color: string): string =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56"><rect width="56" height="56" rx="14" fill="${color}"/></svg>`,
  )}`;

const customCss = '.passflow-form-title { letter-spacing: 0.04em; }';

const lightStyle: LoginWebAppStyle = {
  primary_color: '#0f766e',
  text_color: '#12302d',
  secondary_text_color: '#47605d',
  background_color: '#ecfdf5',
  background_image: '',
  card_color: '#ffffff',
  input_background_color: '#f4fbf9',
  input_border_color: '#b7d8d2',
  button_text_color: '#ffffff',
  passkey_button_background_color: '#12302d',
  passkey_button_text_color: '#ffffff',
  divider_color: '#b7d8d2',
  federated_button_background_color: '#ffffff',
  federated_button_text_color: '#12302d',
  logo_url: logo('#0f766e'),
  custom_css: customCss,
};

const darkStyle: LoginWebAppStyle = {
  primary_color: '#5eead4',
  text_color: '#ecfdf5',
  secondary_text_color: '#a9c9c3',
  background_color: '#071a18',
  background_image: '',
  card_color: '#0e2926',
  input_background_color: '#143833',
  input_border_color: '#2b5750',
  button_text_color: '#071a18',
  passkey_button_background_color: '#ecfdf5',
  passkey_button_text_color: '#071a18',
  divider_color: '#2b5750',
  federated_button_background_color: '#143833',
  federated_button_text_color: '#ecfdf5',
  logo_url: logo('#5eead4'),
  custom_css: customCss,
};

const theme: LoginWebAppTheme = {
  template_type: 'default',
  application_name: 'Acme',
  remove_passflow_logo: true,
  description: '',
  color_scheme: 'light',
  light_style: lightStyle,
  dark_style: darkStyle,
};

/** An app with its own colours, logo and custom CSS, and no Passflow branding. */
export const Themed: Story = {
  beforeEach: serve(readyInfo, theme),
};

/** The same app with the dark colour scheme. */
export const ThemedDark: Story = {
  beforeEach: serve(readyInfo, { ...theme, color_scheme: 'dark' }),
};
