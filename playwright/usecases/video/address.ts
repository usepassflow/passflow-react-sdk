/** The parameters an address may show in a video. Any other value, and any fragment, could be a secret. */
const SHOWN = ['appid', 'app_id', 'prompt', 'id', 'error'];
/** A secret that is a part of the path. */
const SECRET_PART = /(\/two-factor-setup-magic-link\/)[^/]+/;

const APP = 'app.example.com';
/** Where the tests have the app that asks the hosted login for a sign-in. */
const ASKING_APP = 'rp.example.test';
const LOGIN = 'demo.passflow.cloud';
/** The hosted login of a flow that works only on a server of one's own. */
const OWN_LOGIN = 'auth.example.com';
/** Where the demo serves pages of the hosted login. The real ones are under /web. */
const LOGIN_MOUNT = /^\/(cookie-login|hosted|hosted-push)(?=\/|$)/;
/** The pages of the app that a hosted flow opens. The recording serves them at the address of the login. */
const APP_PAGES = ['/', '/notes', '/signup'];

/** Where the real page of a demo page is. */
function realPage({ host, pathname }: URL, surface: string): { host: string; pathname: string } {
  if ((host === APP || host === LOGIN) && LOGIN_MOUNT.test(pathname)) {
    return { host: LOGIN, pathname: pathname.replace(LOGIN_MOUNT, '/web') };
  }
  if (surface === 'hosted' && host === LOGIN && APP_PAGES.includes(pathname)) return { host: APP, pathname };
  return { host: host === ASKING_APP ? APP : host, pathname };
}

/** What the browser shows for a page in a video: the address of the real page, without what could be a secret. */
export type Shown = { host: string; rest: string; tab: string };

export function shownAddress(address: string, surface: string, ownServer = false): Shown {
  const url = new URL(address);
  const { host, pathname } = realPage(url, surface);
  const query = [...url.searchParams].flatMap(([name, value]) => (SHOWN.includes(name) ? `${name}=${value}` : [])).join('&');
  const path = pathname.replace(SECRET_PART, '$1…') + (query && `?${query}`);
  const rest = path === '/' ? '' : path;
  // Until a page has a title the browser writes its whole address on the tab.
  const tab = host === APP || host === LOGIN ? 'Acme Portal' : host + rest;
  return { host: ownServer && host === LOGIN ? OWN_LOGIN : host, rest, tab };
}
