# @passflow/react

This is a SDK for react application.

## Table of Contents

- [@passflow/react](#passflowreact)
  - [Table of Contents](#table-of-contents)
  - [Local Development](#local-development)
    - [Using Local Passflow JS SDK](#using-local-passflow-js-sdk)
  - [Test writing Environment Setup](#test-writing-environment-setup)
  - [UI Testing](#ui-testing)
    - [Writing your own ui tests.](#writing-your-own-ui-tests)
  - [Releasing](#releasing)
  - [Installation](#installation)
  - [Requirements](#requirements)
  - [Integration](#integration)
    - [Passflow Cloud](#passflow-cloud)
    - [Sign-in required](#sign-in-required)
    - [Screens](#screens)
    - [Theme](#theme)
    - [Upgrade from 0.68](#upgrade-from-068)
    - [PassflowFlow](#passflowflow)
    - [Hosted login page](#hosted-login-page)
    - [Login button](#login-button)
    - [Cookie apps](#cookie-apps)
    - [Two-factor setup for a signed-in user](#two-factor-setup-for-a-signed-in-user)
    - [Preferred two-factor method](#preferred-two-factor-method)
    - [Trusted devices](#trusted-devices)
    - [Bank lock](#bank-lock)
    - [Tenant members](#tenant-members)
    - [User recovery (admin consoles only)](#user-recovery-admin-consoles-only)
    - [What the two-factor screens show at sign-in](#what-the-two-factor-screens-show-at-sign-in)
    - [Step-up](#step-up)
    - [Sign-in approvals (push)](#sign-in-approvals-push)
    - [Consent and device approval claims](#consent-and-device-approval-claims)
    - [Single sign-on (SSO)](#single-sign-on-sso)
    - [Bot mode and WebMCP tools](#bot-mode-and-webmcp-tools)
    - [React Router](#react-router)
    - [Wouter](#wouter)
    - [TanStack Router](#tanstack-router)
    - [Your own sign-in routes](#your-own-sign-in-routes)
    - [Next.js (App Router)](#nextjs-app-router)
  - [Props](#props)
    - [PassflowProvider](#passflowprovider)
  - [Form Components](#form-components)
    - [SignIn](#signin)
    - [SignUp](#signup)
    - [ForgotPassword](#forgotpassword)
    - [ForgotPasswordSuccess](#forgotpasswordsuccess)
    - [ResetPassword](#resetpassword)
    - [VerifyChallengeMagicLink](#verifychallengemagiclink)
    - [VerifyChallengeOTP](#verifychallengeotp)
    - [InvitationJoin](#invitationjoin)
    - [AccountRecovery](#accountrecovery)
  - [Hooks](#hooks)
    - [useAuth](#useauth)
    - [useUser](#useuser)
    - [useMembership](#usemembership)
    - [usePassflow](#usepassflow)
    - [usePassflowStore](#usepassflowstore)
    - [useSignIn](#usesignin)
    - [useSignUp](#usesignup)
    - [useNavigation](#usenavigation)
    - [useProvider](#useprovider)
    - [useGoogleNative](#usegooglenative)
    - [useResetPassword](#useresetpassword)
    - [useUserPasskeys](#useuserpasskeys)
    - [useUserSecurityKeys](#useusersecuritykeys)
    - [useAppSettings](#useappsettings)
    - [useAuthCloudRedirect](#useauthcloudredirect)
    - [useForgotPassword](#useforgotpassword)
    - [useAccountRecovery](#useaccountrecovery)
    - [useJoinInvite](#usejoininvite)
    - [useLogout](#uselogout)
    - [usePasswordlessComplete](#usepasswordlesscomplete)
    - [useSessionExpired](#usesessionexpired)
    - [useRefreshStatus](#userefreshstatus)

to install just type:

```
pnpm install
pnpm build
```

## Local Development

### Component development with Storybook

The visual source of truth lives in `src/components/ui` and is catalogued in Storybook.

```sh
pnpm storybook
```

Before reusing a new visual state in a flow, add it to the owning UI component and its co-located `*.stories.tsx` file. Verify the static catalog with:

```sh
pnpm build-storybook
```

Flows and form controllers should map domain state and callbacks into library components rather than creating or styling controls in place. See [`CLAUDE.md`](./CLAUDE.md) for the repository boundary.

### Using Local Passflow JS SDK

For local development and testing with a local version of the Passflow JS SDK, you need to:

1. Clone the Passflow JS SDK repository in a sibling directory to this project.
2. remove current dependecy `pnpm remove @passflow/core`
3. Link folder with:

```sh
pnpm link ../passflow-js-sdk
pnpm install
```

Now you can  run watch mode in libraray mode and change it. It will compile every changes incrementally.

```sh
pnpm watch
```

After all done, we need to unlink and return all to the original state

```sh
pnpm remove @passflow/core
pnpm unlink @passflow/core
pnpm install @passflow/core
```

## Test writing Environment Setup

For local development and UI testing, you need to set up the Passflow environment:

1. Set the `PASSFLOW_URL` environment variable to point to your Passflow instance.
1. Set the `PASSFLOW_APP_ID` environment variable
1. Run `pnpm dev` anmd all should works

Refer `.env.example` for more details.


we are using pnpm. Please ansure you have it in the system.

## UI Testing

All UI behavior and Storybook state tests use Playwright. Install Chromium once, and again after a Playwright update:

```sh
pnpm exec playwright install chromium
```

Pull requests do not run the UI suite; the publish workflow does, and a failure stops the release. To run it on a branch in CI, start the **Lint, Test, Build** workflow by hand. Run the complete UI suite headlessly:

```sh
pnpm test
```

Or launch Playwright's interactive test UI:

```sh
pnpm test:ui
```

Both scripts build the demo app and Storybook and serve them on ports 5173 and 6107, and never reuse a running server, so the run fails if either port is taken. `pnpm test` uses the economical headless configuration, while `pnpm test:ui` retains traces and a final full-page screenshot for every successful test. Select a runnable leaf test in Playwright UI to inspect its action timeline, DOM snapshots, and screenshot attachment. Tests live in `playwright/tests`; component-state tests render the real Storybook stories rather than recreating components in a test-only harness. Vitest remains for non-visual hooks, controllers, and utility logic.

The recorded pictures are compared with no allowance (Playwright skips only pixels it takes for smoothed edges) and match only Linux arm64, as in CI. On a Mac, `pnpm test` and `pnpm test:ui` fail every picture test, and the failure names the command to use instead. `pnpm test:container` runs the suite in Docker and takes the same arguments, for example one spec:

```sh
pnpm test:container second-factor-screens
```

Record pictures the same way, and look at every changed picture before you commit it:

```sh
pnpm test:container second-factor-screens -u
```

## Releasing

1. On the release pull request's branch, run the UI suite in CI: start the **Lint, Test, Build** workflow by hand on that branch and wait for its `ui` job.
2. Whoever releases runs `pnpm test:ui` and looks at these screens, in the light theme and, where the list says so, the dark one. Open a test to see its screenshot, or a step of it to see that screen:
   - `login-screen.spec.ts`, "renders and audits every catalogued state": sign-in, sign-up, email code, new password, invitation, consent, device and CLI sign-in, errors, two-factor code, setup and recovery codes (light; dark for sign-in, email code and two-factor)
   - `login-screen-sso.spec.ts`: company sign-in (light and dark)
   - `login-screen-company-login.spec.ts`: "Log in through your company" on the sign-in form (light and dark)
   - `two-factor-stories.spec.ts`: passkey, emailed or texted code, and method list (light and dark), account line
   - `two-factor-preferred-method.spec.ts`: preferred method (light and dark)
   - `sign-out.spec.ts`: sign-out (light and dark)
   - `sign-out-look.spec.ts`: sign-out with an app's own look (light and dark). In `pnpm storybook`, also the stories **Themed** and **ThemedDark** of `Flows/SignOutFlow`
   - `passwordless-waiting.spec.ts` (light)
   - `button-contract.spec.ts`: all buttons on one page. The dark options are the **… Dark** stories of `Components/Button` in `pnpm storybook`
   - `bank-lock-request.spec.ts`: a locked change in every state, the hash before signing, the veto, withdraw and reject questions (light and dark)
   - `bank-lock-keys.spec.ts`: the bank-lock keys list, and each step of adding and removing a key (light and dark)
   - `consent-url-client.spec.ts` (light). Looks wrong on purpose: a client names itself with HTML, and the screen shows it as plain text
   - Also wrong on purpose: states with an error, a locked or limited code, and very long names. Look only at whether the message and layout hold
   - For a screen without a dark test, switch the theme in `pnpm storybook`.
3. They write "checked by &lt;name&gt;" with the date and the version in the release pull request, and it is merged.
4. Only then push the signed `v*` tag. The publish workflow runs the UI suite again before it publishes. If it fails after the tag, the tag stays and nothing is published: fix it and release a new version.

## Installation

```bash
pnpm add @passflow/react
```

No router is needed. `PassflowFlow` has its own small router, and works on its own or inside an app routed by React Router, TanStack Router, Wouter or anything else.

## Requirements

- React 18 or 19
- Node `^22.12.0 || ^24.0.0 || >=26.0.0`
- Passflow server v0.182.0 or later. For an older server stay on `@passflow/react` 0.60.4

## Integration

### Passflow Cloud

For a quick start with Passflow Cloud, put your app inside the provider:

```tsx
import { PassflowProvider } from '@passflow/react';
import '@passflow/react/dist/style.css';

createRoot(document.getElementById('root')!).render(
  <PassflowProvider url={import.meta.env.VITE_PASSFLOW_URL} appId={import.meta.env.VITE_PASSFLOW_APP_ID}>
    <App />
  </PassflowProvider>,
);
```

That is all. A signed-in user gets `App`. A signed-out user goes to Passflow's own sign-in page, the *hosted page*, and comes back signed in. In the admin panel, add the app's address with its slash, such as `https://app.example.com/`, to its redirect URLs.

To show the sign-in inside your app instead, add `screens={passflowScreens}`. See [Screens](#screens).

### Sign-in required

`PassflowProvider` shows its children only to a signed-in user. Everybody else signs in first, and then gets the page they asked for, with its query and fragment. There is no route to add and no guard to write, and no router is needed.

- **Where the sign-in is** depends on the app's setting on the server, or on [`screens`](#screens) in your code: on Passflow's hosted page, or in your app over the whole window.
- **After a sign-out** the sign-in shows by itself. Code of yours that navigates to a login page after `logout()` can go. The next person does not get the last one's page.
- **When a session runs out**, the user signs in again and is back on the same page.
- **Code of your own that checks for a session** in a route can go too: nothing of the app mounts before the sign-in. A router you create outside React runs its loaders for the first address before the sign-in, where a request fails, and again after it.

| Prop | What it is for |
|------|----------------|
| `screens` | Overrides, flow by flow, where the server has the app's sign-in screens. With `signInRequired={false}` it is the whole list. See [Screens](#screens) |
| `theme` | Colours, corners, and your own button and text field. See [Theme](#theme) |
| `redirectUrl` | The page of your app where a social, SSO, emailed or hosted sign-in comes back, and where a user who asked for no page ends. Default `/`, or the app's `base_url` on the server with a slash |
| `pathPrefix` | Moves the addresses of the sign-in, such as `/auth` for `/auth/signin`, when your app uses `/signin` or another of their paths itself |
| `relyingPartyId` | The domain passkeys belong to, when they were registered for a parent domain |
| `signInRequired={false}` | Shows the children to everybody |

**Register the redirect URL.** The full address of `redirectUrl`, by default `${origin}/` with its slash, must be one of the app's redirect URLs. Hosted and social sign-in, emailed codes and links, and password reset need it. On React 18 in development with `StrictMode`, a social sign-in that owes a second factor can come back to the sign-in form; production builds are not affected.

When the app's `base_url` on the server has a path, such as `https://x.example/app`, the default is `https://x.example/app/`, with its slash: register that one. An app with nothing but passwords needs it too once the provider [takes from the server](#screens) that its sign-in is in the app, because that sign-in goes through the server's `/oidc/authorize`. The server does not add the address by itself, and without it the sign-in cannot start.

**An app under a path.** With a `base_url` and the sign-in's path on the server there is nothing to add. Otherwise give both props the path the app is served under. Without them a reload on a sign-in screen asks your server for a page outside the app:

```tsx
<PassflowProvider url={url} appId={appId} pathPrefix="/app" redirectUrl="/app/">
```

The server must answer the addresses of the sign-in with the app's page, as it does for the app's own routes. The app must use paths, not a hash router.

**When a step-up needs a new sign-in**, the user signs in where the app's sign-in is, and gets the same page back. `upgrade.onSignInRequired` still wins.

**An app with pages for everybody** sets `signInRequired={false}` and keeps one provider around everything. Put a [`LoginButton`](#login-button) on the public pages. To have the sign-in in the app, list the screens:

```tsx
<PassflowProvider url={url} appId={appId} signInRequired={false} screens={passflowScreens}>
```

With `signInRequired={false}`, a list in your code is the whole list: a flow that is not in it is on the hosted page, whatever the server's setting says, and the provider does not read the app's settings when a page loads. Our own screens still read them when they show. Only a page that opens with a link from an email or with an open sign-in request takes the server's setting too. To take the server's setting on every page, pass `screens={{}}`: the provider then reads the app's settings when a page loads, which stores a device ID in the browser's local storage. Your public pages do not wait for them. With no `screens`, such a provider leaves every address to your app and does not read the settings. You can also put the provider only around the part that needs a sign-in, and leave `signInRequired` on.

These need `signInRequired={false}` too:

- an app whose pages the server renders: whether somebody is signed in is known only in the browser, so the server sends no HTML of the app
- an app in token-exchange mode, which keeps its session on its own server
- an app that mounts [`PassflowFlow`](#passflowflow), the device, consent or sign-out pages, or a sign-in page of its own
- your app's own tests that render the provider without a session: with the default they meet the sign-in in place of your app
- the pages of a browser extension: a sign-in outside the page cannot come back to them, and they have no server to answer the addresses of the sign-in

With `hostedSession` it is always off.

**Only one provider on a page asks for the sign-in.** If your page has more than one `PassflowProvider` at the same time, set `signInRequired={false}` on all but one. Otherwise only the first one shows its sign-in, and the console says so.

**Known limits.** A signed-out user sees "Checking your session" until the app's settings are there. When the server has not answered after 10 seconds, the page says "We could not sign you in", with a button that loads it again. A [cookie app](#cookie-apps) whose cookies have expired shows the app for a moment before the sign-in, since only the server knows that they have. Something your app draws outside the provider, with a `z-index` of its own, stays above the sign-in.

### Screens

A sign-in has seven flows. The app's settings on the server say for each one who shows it: your app, at an address of its own, or Passflow's hosted page. The provider reads them, so `url` and `appId` are enough:

```tsx
<PassflowProvider url={url} appId={appId}>
```

The server publishes the setting as `screens` in `GET /app/settings`:

```json
{
  "screens": {
    "hosted_login": true,
    "base_url": "https://x.example/app",
    "sign_in": "/signin",
    "sign_up": "/signup",
    "forgot_password": "/forgot-password",
    "reset_password": "/password/reset",
    "invitation": "/invitation",
    "recovery": "/recovery",
    "push_approval": "/push-approval"
  }
}
```

- **A flow with a path** is in your app, at `base_url` and the path: the sign-in here is `https://x.example/app/signin`. It is our screen, unless your code lists one of its own.
- **A flow without a path** is on the hosted page. With `"hosted_login": false` it has no page: our screens have no link to it, its address says "This service is not set up correctly. Contact its administrator.", and the console names the flow. Push approvals without a path are off.
- **The next steps of a sign-in**, such as a code or a second factor, have no path there. They are under the path of `base_url`, or under `pathPrefix` when you give it.
- **A page on another origin than `base_url`**, such as your localhost, uses the same paths on its own origin. Without a `redirectUrl` a sign-in ends at `/` there, also when `base_url` has a path.
- **A path with a hash**, such as `/#/password/reset`, works when the page loads there. The provider then moves to the flow's plain address, such as `/password/reset`, with the same query. It does not hear a later change of the hash alone.
- **An older server** does not send `screens`. Then, and when the settings cannot be read, every flow your code does not list is on the hosted page.

**The sign-in in your app asks the server first.** This needs the server's setting: with `signInRequired={false}` and a list in your code, the form shows at once and shares no session. When the server has the sign-in or the sign-up on the page that opens, the provider goes through the server's `/oidc/authorize` before it shows the form. When the server has a session, it answers at once and no form shows. Else the form shows. This happens at most once for each page load, and not after a sign-out in the open page. After a sign-out, the next sign-in in that tab asks for the credentials again. The way through the server drops the other query parameters of the form's address, such as `plan` in `/signup?plan=pro`. A [cookie app](#cookie-apps), an app with a client secret and a page without `https` show the form at once and share no session. An invited person's first sign-in on your app's form starts no shared session either. When the way through the server gets no answer, because the network failed or the user left the form and opened the sign-in again in the same tab, the form shows and the sign-in works, but it starts no shared session. That tab does not ask the server again until a later start is answered.

**`prompt=login` always shows the login form**, also to a signed-in person: add it to the address of a sign-in screen, such as `/signin?prompt=login`. A sign-in that starts at the server then asks for the credentials again.

**A sign-in that has started stays the same one** when the user moves between your app and the hosted page, for example from the sign-in in your app to a hosted sign-up. A sign-up under a request that this tab did not start ends on the sign-in form.

**Your code can override the server's setting**, flow by flow, with `screens`. A flow that is not in the list stays as the server has it. With `signInRequired={false}` a list is [the whole list](#sign-in-required), and a flow that is not in it is on the hosted page.

**All of them in your app:**

```tsx
import { PassflowProvider, passflowScreens } from '@passflow/react';

<PassflowProvider url={url} appId={appId} screens={passflowScreens}>
```

**All, with one of your own.** Here the sign-up is a screen of your own, shown below, and the others are ours:

```tsx
const screens = { ...passflowScreens, signUp: { component: OwnSignUp } };
```

**All but one.** Nobody can sign up here, and no screen of ours has a link to it:

```tsx
const screens = { ...passflowScreens, signUp: 'disabled' } as const;
```

This hides the way there. To refuse new accounts, close the registration in the admin panel too.

| Flow | Our component | Address in the app | `'redirect'` | `'disabled'` |
|------|---------------|--------------------|--------------|--------------|
| `signIn` | `SignIn` | `/signin` | yes | no |
| `signUp` | `SignUp` | `/signup` | yes | yes |
| `forgotPassword` | `ForgotPassword` | `/forgot-password` | yes | yes |
| `resetPassword` | `ResetPassword` | `/password/reset` | yes | yes |
| `invitation` | `InvitationJoin` | `/invitation` | yes | yes |
| `accountRecovery` | `AccountRecovery` | `/recovery` | yes | yes |
| `pushApproval` | `PushApprovalFlow` | `/push-approval` | no | yes |

- **`{ component, route }`**: the app shows it. `route` is its whole address, such as `/join`; `pathPrefix` is not added to it. Without `route` the address is the server's for that flow, else the one in the table. In TypeScript, a list with a `route` that you keep in a constant needs `as const` or the type `PassflowScreens`.
- **`'redirect'`**: the hosted page shows it, also when the server has it in your app. Its address in the app still works and sends the user on, also from a link in an old email.
- **`'disabled'`**: nobody shows it. The address belongs to your app.
- **`accountRecovery`** is for a person who cannot log in. See [AccountRecovery](#accountrecovery). When your app has a page of its own at `/recovery`, set `accountRecovery: 'disabled'` or a `pathPrefix`, or the provider shows our flow there.
- **`pushApproval`** has no hosted page. Without a path on the server and not listed, it is off. Have it in one of them when you use [sign-in approvals](#sign-in-approvals-push).

**A sign-in ends where it started.** A code, an emailed link or a second factor that follows a form in your app is asked for in your app.

**When `signIn` is in your app, have `signUp`, `forgotPassword`, `resetPassword` and `invitation` there too.** Give the password reset and the invitation a path on the server, also when your code lists them ([Links in emails](#links-in-emails)): without one their emails open the hosted pages. The hosted page signs the user in there, not in your app. So after a new password or an accepted invitation on the hosted page, your app asks for the password again. An invited person also moves between the sign-in, the sign-up and the invitation, and would change sites on the way.

**A screen of your own** gets the addresses of the other flows. A path, such as `signUpPath`, `forgotPasswordPath` or `accountRecoveryPath`, is `null` when that flow is disabled or has no page, so show no link then:

```tsx
import { type PassflowScreenProps, SignUp } from '@passflow/react';

const OwnSignUp = (props: PassflowScreenProps) => (
  <>
    <SignUp {...props} />
    <a href="/terms">Terms</a>
  </>
);

const screens = { ...passflowScreens, signUp: { component: OwnSignUp } };
```

Define it outside a render. A component written inside one is a new form each time your app renders, and what the user typed is lost.

**Links to the screens.** A plain `<a href="/signup">` works everywhere. So does the `<Link>` of a router in a browser with the [Navigation API](https://developer.mozilla.org/docs/Web/API/Navigation_API). An older browser does not tell the provider that a router moved, so the screen shows only at the next move: use `LoginButton` or a plain `<a href>` for people who have one.

**Guards.** With `signInRequired={false}`, a guard of your app can send a signed-out user to the sign-in, such as `<Navigate to="/signin" replace />`. After the sign-in the page the user asked for opens. A `<Link>` to the sign-in returns to its own page in the same way. After a sign-out the page is forgotten, because the next user may be another person.

Send only a signed-out user there. A signed-in user who opens `/signin` goes back to the app, so a guard that sends a user without the right role to the sign-in loops without end. Show that user a page of your own.

To bring users back to the page they asked for, let the provider show the screens. It remembers the page, and the guard is one line:

```tsx
// <PassflowProvider url={url} appId={appId} signInRequired={false} screens={passflowScreens}>
const Guard = ({ children }: PropsWithChildren) => (useAuth().isSignedIn ? children : <Navigate to="/signin" replace />);

<Route path="/notes" element={<Guard><Notes /></Guard>} />
```

`PassflowFlow` on a route of your own, without `screens`, always ends on its `redirectUrl`, not on the page the user asked for. Do not pass that page as `redirectUrl`: its full address would have to be in the app's [redirect URLs](#passflowflow). Send a signed-in user on from the sign-in to the same address:

```tsx
const SignInRoute = () => {
  // Only the sign-in: an invitation or a password reset opens for a signed-in user too.
  const isSignIn = useLocation().pathname === '/auth/signin';
  return useAuth().isSignedIn && isSignIn ? <Navigate to="/" replace /> : <PassflowFlow redirectUrl="/" />;
};

<Route path="/auth/*" element={<SignInRoute />} />
```

A redirect in a React Router loader does not bring the user back to the page they asked for: the provider never sees that page. Use a guard in a component. Never put such a redirect on the `redirectUrl` page. It removes `?code=` from the address before the provider mounts, and the sign-in never finishes.

In a browser without the Navigation API, the provider does not hear a guard that moves after the first page load. No sign-in shows then, and your router draws its own page for `/signin`, often an empty one. A guard on the first page load works there, but the sign-in ends on `redirectUrl`. For people with such a browser, let the guard show a `LoginButton` or call `window.location.assign('/signin')`.

**An older server and a forgotten password.** The hosted page of a Passflow server before v0.196.0 opens only when the address names the sign-in method, else it says "Invalid default method param". The link of our sign-in form names it, and the provider passes it on. A link of your own to `/forgot-password` works with those servers as `/forgot-password?default_method=email_or_username`. The hosted page for a new password works with them too. From v0.196.0 the page opens without the method.

**What the hosted page needs.** It needs `https` or localhost. It does not work for an app with a client secret or for a [cookie app](#cookie-apps): those see "This service is not set up correctly. Contact its administrator." and use `screens={passflowScreens}`.

**When the user gets a button.** The app goes to the hosted page by itself once for each page load. The user presses a button after a refused sign-in, after coming back without signing in, and after a session that ended in the open page. A click in the open app that leads to the sign-in goes there at once. A visit to the hosted page that got no answer counts for the whole tab, but not when the server opens the app after a sign-in on a [company's page](#single-sign-on-sso). An address such as `/signin` that only sends on to the hosted page is not kept in the history, so Back returns to the page before it. With a `platform` of your own, its `navigateTo` decides this for the sign-in and the sign-up.

**Known limits of a mix.**

- When the server asks for a new password and `forgotPassword` is on the hosted page, the hosted form opens empty and does not say why. List `forgotPassword` where `signIn` is in the app.
- With `signInRequired={false}`, a social sign-in that is refused comes back to your public page. The reason shows when `LoginButton` opens the sign-in in your app. To show it at once, read `error` in the page's query.

**Next.js App Router** does not follow the provider's moves between pages. Give `PassflowFlow` a route there, as in [Next.js](#nextjs-app-router).

#### Links in emails

The server writes the links, so they follow the app's setting on the server and not the `screens` in your code. An invitation or a password reset with a path there opens in your app, and one without a path opens the hosted page. This setting replaces `invitation_url` and `reset_password_url` in `login_app_settings`, which the server no longer has.

**A sign-in link** can open the sign-in's own address, with `app_id`, `challenge_id`, `otp`, `parent_challenge_id` and `flow` in the query. The provider and `PassflowFlow` move it to the step that reads the code, also for a user who is signed in. This does not work when your code has `signIn: 'redirect'` while the server has the sign-in in your app: the hosted page does not get the link's code.

### Theme

Our screens and components look the way the admin panel sets them. `theme` sets the look from your code. What you leave out still comes from the admin panel:

```tsx
import { PassflowProvider, type PassflowTheme } from '@passflow/react';

const theme: PassflowTheme = {
  colors: { primary: '#5b21b6', card: '#ffffff' },
  radius: '12px',
};

<PassflowProvider url={url} appId={appId} theme={theme}>
```

- **`colors`**: `primary`, `text`, `secondaryText`, `background`, `card`, `inputBackground`, `inputBorder`, `buttonText` and `divider`. Each is one CSS colour for the light and the dark mode. Write `card` as `#rgb` or `#rrggbb`: on a dark card, errors then get a lighter red.
- **`radius`**: the corners of buttons, fields and panels. The card of a sign-in screen follows a radius above its own 6px.
- A background image set in the admin panel covers `background`.
- The hosted page keeps the look of the admin panel.
- The theme is for the whole page. When a page has several providers, give each the same one.

**Your own button and text field.** Our screens then use them:

```tsx
import type { PassflowButtonProps, PassflowTextFieldProps, PassflowTheme } from '@passflow/react';
import { forwardRef } from 'react';

const Button = ({ variant, loading, disabled, ...props }: PassflowButtonProps) => (
  <button className={`my-button my-button-${variant}`} disabled={disabled || loading} {...props} />
);

const TextField = forwardRef<HTMLInputElement, Omit<PassflowTextFieldProps, 'ref'>>(({ invalid, ...props }, ref) => (
  <input ref={ref} className={invalid ? 'my-field my-field-invalid' : 'my-field'} {...props} />
));

const theme: PassflowTheme = { components: { Button, TextField } };
```

- Define them outside a render, or a field loses what the user typed.
- Pass `ref` to the `<input>`. The forms focus it and read it.
- Pass on `type`, `id`, `name`, `autoComplete` and every `aria-*` too, as `{...props}` does here. A button that ignores `type` submits the form it is in.
- Give the button its own width. Ours fill the form.
- `variant` is `primary`, `secondary`, `danger` (removes or denies something) or `link` (inside running text).
- Show `loading`. A press does nothing until it ends.
- These stay ours: quiet buttons such as **Cancel**, **Back** and **Resend**, provider and icon buttons, `LoginButton`, the `TwoFactorChallenge` form, password, phone and select fields, and the boxes for a code. The device code, a recovery code and a step-up code that is typed in one field use your field.

### Upgrade from 0.68

These steps are also in the [docs](https://docs.usepassflow.com/reference/sdks/react#update-from-068).

**1. The sign-in moves to the hosted page unless you list the screens.** Until 0.68, a provider with only `url` and `appId` showed our screens in the app. To keep them, add one prop:

```tsx
import { PassflowProvider, passflowScreens } from '@passflow/react';

<PassflowProvider url={url} appId={appId} screens={passflowScreens}>
```

To use the hosted page instead, check first:

- **Redirect URL.** `${origin}/`, or the full address of your `redirectUrl`, is registered for the app in every environment. An app with passwords only may never have needed it.
- **`https` or localhost.** Plain `http` cannot start the hosted sign-in.
- **Cookie apps and apps with a client secret** cannot use it. Keep `passflowScreens`.
- **Origins.** The app's origin is allowed on the server, because the browser finishes the sign-in itself.
- **Passkeys.** One made for your app's domain does not work on the hosted page, unless both share the passkey domain. Keep the screens, or your users make a new passkey.
- **Emailed links.** The [addresses](#links-in-emails) you set for the invitation and the password reset can stay. Links that open the app are sent on to the hosted page. The email sign-in link (`/verify-challenge-magic-link`) and the two-factor setup link (`/two-factor-setup-magic-link/...`) are not sent on: with no sign-in screen in your app, the app does not open them. Let those emails open the hosted page.
- **Scopes.** The hosted sign-in asks for the `scopes` of the provider, else for the defaults of `@passflow/core`. It does not read the app's default scopes on the server. An app that relies on them passes them as `scopes`.
- **Sign-in approvals.** An app that serves `/push-approval` lists `pushApproval: { component: PushApprovalFlow }`.
- **Look.** The hosted page has the look of the admin panel, not the CSS of your app.
- **Tests and browser extensions** without a session now leave for another page. Set `signInRequired={false}` there.

**2. `signInPage` is gone.** Replace `"in-app"` with `screens={passflowScreens}`, and delete `"hosted"`. An invitation then opens on the hosted page too. To keep it in the app, use `screens={{ invitation: { component: InvitationJoin } }}`. An app that serves `/push-approval` lists `pushApproval: { component: PushApprovalFlow }`: with `"hosted"` the provider served it by itself, and now it does not.

With `signIn` in your app, list `signUp`, `forgotPassword`, `resetPassword` and `invitation` there too, and set the [addresses for their emails](#links-in-emails). Otherwise your app asks for the password again after a new password or an accepted invitation on the hosted page. See [Screens](#screens).

**3. `LoginButton` opens the sign-in of your app** when `screens` lists `signIn`. For the hosted page, pass `authRedirectOptions`, such as `authRedirectOptions={{}}`.

**4. `TenantMembers` shows nothing to a member who may not manage the tenant.** Before, it showed one line of text. `TenantMembersPage` still shows that line.

### Scopes

Leave `scopes` out and `@passflow/core` asks for its `DEFAULT_SCOPES`: `openid offline email profile tenant:all`. The scopes a sign-in sends are chosen in this order:

1. The `scopes` prop, sent as given. Server settings never replace it, and under a hosted-login hand-off it wins over the scopes the app asked for, even a narrower list: an explicit prop is the integrator's choice.
2. Under a hosted-login hand-off with no `scopes` prop, the scopes the app asked for; unset, the app's configured scopes plus `openid`; nothing configured, `openid profile`. The sign-in adds `offline`.
3. The first non-empty list the server supplies: `/settings` discovery (no `appId`), then `defaults.scopes` of `GET /app/settings`. That list is the server's own, the same for every app, and not the `default_scopes` of your app, which this answer does not hold. The server uses an app's `default_scopes` only for a sign-in that sends no scopes, and the SDK sends its own. A PKCE app adds `openid` and `offline` to the defaults. An empty list counts as none. An app with PKCE off gets a refresh token only when the list that applies names `offline` and the app allows refresh tokens. These defaults are read only when a Passflow form or `useAppSettings()` is on the page; with only a `LoginButton`, step 4 applies.
4. Core's `DEFAULT_SCOPES`.

The server refuses `id`, `access:*`, `claim:*` and `2fa_setup` (400). `openid` gives the ID token, and the ID token is where `useUser()` reads `email` and `phone` and where `useMembership()` finds the tenants. In the sign-in forms a server-configured list is sent as it is: without `openid` there is no ID token. A hosted sign-in always asks for `openid`. On JSON-body token delivery the user still signs in, with no email, phone or ID-token membership. On cookie or BFF delivery core does not count the session as signed in without an ID token, so such an app needs `openid` in whichever list applies. See [Cookie apps](#cookie-apps).

### Built-in OIDC RP integration

`<PassflowProvider>` is also a full OIDC relying-party SDK out of the
box. When a `parent_challenge_id` query parameter is present on the
host page's URL (typical of a Passflow OP redirect to the login UI),
the provider:

1. **Installs an interceptor** on `window.fetch` and
   `XMLHttpRequest.prototype.{open,send}` that injects
   `parent_challenge_id` on every outbound Passflow auth POST body
   and follows server-returned `{redirect_url}` JSON responses with
   `window.location.assign`. Covers `/auth/login`,
   `/auth/passwordless/*`, `/auth/passkey/*`,
   `/auth/webauthn/register/*`, `/auth/webauthn/authenticate/*`, `/auth/2fa/*`,
   `/auth/federated/start`, `/auth/sso/start`, and `/auth/session/exchange`.

2. **Runs an exchange-on-mount probe.** If the SDK has existing
   tokens AND the parent challenge allows it (`prompt=login` not
   set, `max_age` not exceeded), the provider POSTs
   `/auth/session/exchange` with the current access token and
   navigates the browser when the server returns a redirect URL.
   This satisfies OIDC Core §3.1.2.1 / §3.1.2.4 (`prompt=none`,
   `max_age`, `id_token_hint`) without re-prompting an
   already-authenticated user.

3. **Shows a status line during exchange.** While the exchange
   runs, the provider renders "Continuing to <app name>…" in place
   of its children, with the app name taken from the parent
   challenge, or "Continuing…" when the challenge has none.

4. **Falls through to the login form** when exchange is impossible,
   or when its `403 upgrade_required` can only be met by a fresh sign-in.
   The login form gets an explanatory banner (also themeable). A 403 the
   hosted session can meet opens the step-up dialog instead; after a
   successful step-up the hosted page tries the exchange once more, and a
   second refusal goes back to the app as `unmet_authentication_requirements`.

5. **Says when the sign-in request is over.** When the server names the
   request as expired, already completed or unknown, the provider renders a
   message in place of its children, with no exchange and no form. Its one
   button returns to the app with `login_required` when the server sent the
   app's address, and starts a sign-in without the request otherwise. A page
   with `challenge_id` in its address, such as an opened emailed link, skips
   this message and goes on with that challenge.

Consumer code remains a single line of plumbing — mount
`<PassflowProvider>`, render `<PassflowFlow>` inside, done. No
manual interceptor wiring required.

See the project's `docs/adr/0002-session-exchange-endpoint.md` for
the server contract and `docs/adr/0003-amr-acr-claims.md` for the
authentication-context claims those tokens carry.

### PassflowFlow

The whole sign-in experience on its own pages: sign-in, sign-up, one-time codes, magic links, password reset, account recovery, invitations and two-factor. The provider shows the same screens by itself when you list them ([Screens](#screens)). Mount the flow yourself only with `signInRequired={false}`, where your app decides when to show it. It shows every screen in the app: `screens` does not change it. It needs no router and no setup:

```tsx
<PassflowProvider url="https://auth.example.com" appId="your-app-id" signInRequired={false}>
  <PassflowFlow redirectUrl="/" />
</PassflowProvider>
```

| Prop | Type | Description |
|------|------|-------------|
| redirectUrl | string | Where the browser goes after the sign-in. Set it: without it the browser goes to the app's default redirect on the server, which can be a page of the server and not your app. A path such as `/` is a page of your app, and the server gets its full address: `https://app.example.com/`. That full address must be in the app's redirect URLs, for an emailed code or link, Google and other providers, a sign-up and a password reset. Its old name, `successAuthRedirect`, still works on every component that had it; `redirectUrl` wins when both are given. |
| federatedDisplayMode | "modal" \| "redirect" | Federated authentication display mode |
| pathPrefix | string | Where the flow lives, such as `/auth`. Optional: worked out from the first URL |
| routerType | "browser" \| "hash" \| "memory" | The history the flow keeps. Default `browser` |
| location, navigate | see below | Full control by the app's router. Optional, always together |

**Paths.** The flow's screens are `<prefix>/signin`, `<prefix>/signup`, `<prefix>/verify-challenge-otp`, `<prefix>/verify-challenge-magic-link`, `<prefix>/forgot-password`, `<prefix>/forgot-password/success`, `<prefix>/password/reset`, `<prefix>/recovery`, `<prefix>/invitation`, `<prefix>/two-factor-verify`, `<prefix>/two-factor-setup` and `<prefix>/two-factor-setup-magic-link/:token`. Without `pathPrefix` the flow takes the prefix from the first URL it sees: `/auth/signin` and `/auth` both give `/auth`, `/` gives none. A path under the prefix that names no screen goes to sign-in, and so does a screen opened without the query of its link or form, such as `/password/reset` with no `token`.

**Inside an app's router.** Mount the flow on a catch-all route; nothing else is needed. The flow moves the address bar and announces it with `popstate`, the event React Router, TanStack Router and Wouter listen to, so the app's router follows the flow and the flow follows the app, Back and Forward included:

```tsx
// TanStack Router
const authRoute = createRoute({ getParentRoute: () => rootRoute, path: '/auth/$', component: () => <PassflowFlow /> });

// React Router
<Route path="/auth/*" element={<PassflowFlow />} />

// Wouter
<Route path="/auth" nest><PassflowFlow /></Route>
```

**`routerType`.** `browser` (default) uses the address bar. `hash` keeps the flow's path after `#`. `memory` leaves the URL alone, for an embedded widget or tests. Do not use `hash` for a page that receives a redirect from a federated sign-in or your own link to the login page: with PKCE off, tokens can arrive in the address fragment, which the hash router uses for its own path, so they are lost. Use a path router there.

**Full control.** When the app's router does not use the address bar (it runs in hash or memory mode), hand the flow its location and a way to move it. `routerType` is then not used:

```tsx
// TanStack Router with a memory or hash history
function AuthPage() {
  const router = useRouter();
  const location = useRouterState({ select: (state) => state.location });
  return (
    <PassflowFlow
      location={{ pathname: location.pathname, search: location.searchStr }}
      navigate={(to, { replace }) => {
        const href = `${to.pathname}${to.search}`;
        if (replace) router.history.replace(href);
        else router.history.push(href);
      }}
    />
  );
}
```

With a location the app passes, a sign-in whose `redirectUrl` is a full address loads that page, as before; only the built-in browser router moves there in the app without a reload.

`TwoFactorSetupMagicLinkFlow` can also be mounted on its own page. It reads the token from the URL (the segment after `/two-factor-setup-magic-link/`), or takes it as a `token` prop.

### Hosted login page

Use `hostedSession` only to build the login page that the Passflow server itself serves, on the server's own origin. The browser session is then an HttpOnly cookie, and React holds no tokens: `getTokens()` gives none, and `useUser()` knows only the `id`. **Do not set it in a normal app.** An app uses `PassflowFlow` without it, or [`LoginButton`](#login-button).

It needs Passflow server v0.182.0 or later, with the hosted session routes (`/auth/session/info`, `/auth/session/upgrade/start` and `/auth/session/upgrade`). The server must answer this page's sign-ins with `hosted_session: true`. If it answers with tokens, the sign-in fails.

```tsx
import { type FC, type PropsWithChildren, useState } from 'react';
import { BankLockKeysPage, PassflowFlow, PassflowProvider, SignOutFlow, useAuth, usePassflow } from '@passflow/react';

const openSignIn = () => {
  const search = new URLSearchParams({ prompt: 'login', redirectto: window.location.href });
  const appId = new URLSearchParams(window.location.search).get('appid');
  if (appId) search.set('appid', appId);
  window.location.assign(`/web/signin?${search}`);
};

const WithSession: FC<PropsWithChildren> = ({ children }) => {
  const { isSignedIn, isSessionLoading, sessionError, retrySession } = useAuth();
  const signedOut = usePassflow().hostedSession?.state.status === 'signed-out';
  const [opened, setOpened] = useState(false);
  if (isSignedIn && !opened) setOpened(true);

  if (opened && !signedOut) return children;
  if (isSessionLoading) return <p>Checking your session</p>;
  if (sessionError) {
    return (
      <>
        <p>{sessionError.message}</p>
        <button onClick={retrySession}>Try again</button>
        {sessionError.status === 403 && <button onClick={openSignIn}>Sign in again</button>}
      </>
    );
  }
  return <button onClick={openSignIn}>Sign in</button>;
};

const Page = () => {
  switch (window.location.pathname) {
    case '/web/bank-lock/keys':
      return (
        <WithSession>
          <BankLockKeysPage />
        </WithSession>
      );
    case '/web/signout':
      return <SignOutFlow />;
    default:
      return <PassflowFlow pathPrefix='/web' federatedDisplayMode='redirect' federatedLanding='login-page' />;
  }
};

export const LoginPage = () => (
  <PassflowProvider
    url={window.location.origin}
    appId={new URLSearchParams(window.location.search).get('appid') ?? undefined}
    hostedSession
    upgrade={{ onSignInRequired: openSignIn }}
  >
    <Page />
  </PassflowProvider>
);
```

**Where a sign-in ends.** A sign-in that an app started goes back to that app. For any other sign-in, the first of these that applies decides:

1. The address in an invitation or a password reset, once the server has accepted it. The server checks an address on another origin again before the page opens it.
2. `redirectto` in the URL, else `redirectUrl`. It must be one of your own pages: this origin, under the flow's mount prefix (`/web` here), with no `%` or `//` in the path. For any other address the person sees "Start the sign-in from the service" in place of the form. Give the login page a mount prefix, such as `/web`. Mounted at the root, every path of the origin counts as one of your own pages and is an allowed target.
3. With no address, or the sign-in page's own, the person sees "You're signed in".

The app's default redirect is not used. Nothing is added to the address, except after an accepted invitation.

A [company's sign-in page](#single-sign-on-sso), `/web/sso/<connection id>`, does not follow this list: the server opens the app.

<a id="joined_tenant_id"></a>**`joined_tenant_id`.** When a person accepts an invitation, the hosted login opens the invitation's address with `joined_tenant_id=<tenant id>` added: the tenant they have just joined. It comes only after an accepted invitation, and not when the tenant is unknown or the invitation names more than one. In your app, treat it as a hint. Anyone can write it into a link, and the person who accepted the invitation can be another person than the one signed in to your app. So start your app's own sign-in first, and open that tenant only if the signed-in person belongs to it. If a social or SSO sign-in with an invitation comes back with an error, the sign-in form shows the reason, or says that the person has not joined yet. It also asks them to open the invitation link again where that can help. After an invitation without a `redirect_url` the form does not know about the invitation, so an error without a text of its own shows the general text.

**Links to the app's own screens.** When the app's [setting on the server](#screens) has the sign-in, the sign-up, the forgotten password or the account recovery in the app, the visible links to them on this page open the app's screen, and the open sign-in goes along. With no open sign-in and a `redirectto` that names another page of the hosted login, such as `/web/push-enrolment`, the links stay here. Nothing else leaves this page: its routes, "Start again", the invitation and the password reset keep their own addresses. When the server asks for a new password and the forgotten password is in the app, the app's form opens empty and does not say why.

**`prompt=login`.** A signed-in person who opens the sign-in page goes straight to the end above, or to the invitation when the URL carries one. Add `prompt=login` to the URL to show the form anyway. With an open sign-in request (`parent_challenge_id`) it also keeps a live session from finishing that request. It does not override an address that is not allowed ("Start the sign-in from the service") or a sign-in that is just coming back to this page. The flow adds it itself when a sign-in fails on its way back or someone leaves an unfinished step, and after a recovery or a password reset, so that an older session does not finish that sign-in.

**Pages of your own.** `PassflowFlow` waits for the session where it needs to. Your own pages, such as bank lock and push enrolment, must wait themselves, as `WithSession` does:

- While `isSessionLoading` is true, nobody knows yet whether the person is signed in. Do not send them to sign-in.
- `sessionError` means the session could not be read, not that the person is signed out. Show its message and a button that calls `retrySession`. On a 403 the server refuses this session, so trying again does not help: also show "Sign in again", which opens the sign-in page with `prompt=login`.
- After the first good read, keep the page mounted, also when a later read fails. Otherwise the person loses what the page was showing.
- `BankLockKeysPage`, `BankLockRequestPage` and `PushEnrolment` draw the whole page. Put no layout around them.
- Do not use `code` as a query parameter of your own page. The provider takes it for a returning sign-in and does not read the session.

**`upgrade.onSignInRequired`.** Pass it when a page has no `PassflowFlow`. The provider calls it when the session ends, or when only a new sign-in can meet a [step-up](#step-up). Without it the provider opens the flow's sign-in page, and on a page without a flow it does not know the prefix and opens `/signin`.

**Push enrolment.** `PushEnrolment` needs `deviceKey` on the provider, as in [Sign-in approvals (push)](#sign-in-approvals-push). It works for the app the session names, which can differ from the page's `appId`. If the session names no app, it shows "Sign-in approvals aren't set up. Contact customer support."

Before it turns approvals on or off, it reads the session again. If the person changed or the read failed, it sends nothing and shows "Your sign-in changed or could not be checked. Reopen this page."

**Not supported here**

| Do not use | Use instead |
|------------|-------------|
| `LoginButton`, `useAuthCloudRedirect`, `startHostedSignIn` | `PassflowFlow` |
| `useAuth().logout`, `useLogout` | `SignOutFlow`, without its `passflow` prop |
| `federatedWithPopup`, `federatedDisplayMode='modal'` | `federatedDisplayMode='redirect'` |
| `UpgradeProvider` mounted by hand without `onSignInRequired` | The provider's `upgrade` prop |
| `tokenExchange` | Nothing: it is ignored |

### Login button

One button that signs in and out, inside `PassflowProvider`:

```tsx
import { LoginButton } from '@passflow/react';

<LoginButton />;
```

Signed out, it shows **Sign in** (`signInLabel`), and a click opens the sign-in where your app has it: the screen in your app when the provider's [`screens`](#screens) has `signIn` there, or the server's setting when the provider reads it, else the hosted page. The user then comes back to the page with the button. With `authRedirectOptions` a click always starts the hosted sign-in, `startHostedSignIn(passflow, authRedirectOptions)`. Signed in, it shows the user's email (`signedInLabel={(user) => …}`) and a click signs out with `useAuth().logout()`, which also ends the hosted session after a hosted sign-in; `postLogoutRedirectUri` says where the browser lands. The button is disabled and `aria-busy` while the sign-out is in flight, and it switches on sign-in and sign-out events. When a sign-out fails, the user stays signed in and an alert beside the button says "We couldn't sign you out. Try again." When the app is not set up for this page, the alert says "This service is not set up correctly. Contact its administrator.", for a sign-in too. For example, the app is confidential, the page is on plain `http` and not on localhost, or the app has no app id. The browser console then has the reason, in one line that starts with `[passflow]`. Any other sign-in that fails to start shows nothing and is reported as core's `Error` event. The alert stays until the next click, or until the user signs in or out.

To use your own button, wrap it. Your element becomes the button: it keeps its props, content and look, and gets a click handler that calls its own `onClick` first, then signs in or out unless that called `event.preventDefault()` (a component that calls `onClick()` with no event still signs in or out). No label is injected, so its text stays as you wrote it. While the sign-out is in flight it gets `disabled` and `aria-busy`; otherwise those stay as you passed them. For text that switches, pass a function, which also receives `busy` and `error`, the alert's text. The button shows the alert itself, after your element:

```tsx
<LoginButton>
  <MyButton>Account</MyButton>
</LoginButton>

<LoginButton>{({ isSignedIn, label, user, busy }) => <MyButton disabled={busy}>{label}</MyButton>}</LoginButton>
```

In an app styled with shadcn/ui, `appearance="shadcn"` takes `--primary`, `--primary-foreground`, `--radius`, `--ring` and `--font-sans` from your theme, in either the HSL-triplet (`222.2 47.4% 11.2%`) or the complete-colour (`oklch(…)`, hex) format. A missing variable falls back to the Passflow style, and a missing `--font-sans` to the inherited font. The button follows a theme switch: a `dark` class, `data-theme` or style change on `<html>` or `<body>`, or a change of `prefers-color-scheme`.

```tsx
<LoginButton appearance='shadcn' />
```

#### Where the hosted sign-in returns

The redirect URL the SDK sends is the app root, `${origin}/`, unless `authRedirectOptions.redirectUrl` is given. Register `${origin}/` as a redirect URL of the app. The page the user started on is kept in sessionStorage, and once the provider has taken the sign-in at `/` it navigates back there with `replace`, so a sign-in started on `/account/settings?tab=2` ends on that page. While a `PassflowFlow` with `routerType="hash"` or `"memory"` is mounted, it loads that page in full instead. A `redirectUrl` you pass is sent instead, a path as its full address, and the user lands there. It must be on the same origin as the page that starts the sign-in. The key that finishes the sign-in stays in that origin's sessionStorage, so on another origin nobody is signed in, and core sends neither `SignIn` nor `Error`. An app served under a sub-path (Vite `base: '/app/'`) is not at the origin root, so it passes its own `redirectUrl`, such as `${origin}/app/`, in `LoginButton`'s `authRedirectOptions` or to `startHostedSignIn()`.

A person who accepted an invitation on the hosted login arrives at the invitation's address with [`joined_tenant_id`](#joined_tenant_id) in the query. Read there how to use it safely.

Every hosted sign-in goes to the server's `/oidc/authorize` and comes back with a code, with PKCE on or off for the app. The page needs `https` or localhost.

For a sign-up link, open the hosted login on its sign-up page:

```tsx
<LoginButton signInLabel='Sign up' authRedirectOptions={{ prompt: 'create' }} />
```

When the app's registration is closed or by invitation only, the user comes back to "Sign-in failed. Start again." and can sign in from there.

When the provider starts the hosted sign-in ([Sign-in required](#sign-in-required)), it comes back to the provider's `redirectUrl`, by default the same address.

Every hosted sign-in the SDK starts works this way: `LoginButton` without a sign-in screen in the app, `useAuthCloudRedirect`, and the step-up and "sign in again" fallbacks. None of them works in a [cookie app](#cookie-apps) yet. For a button of your own, call the same function. It rejects when the sign-in cannot start, so catch that and tell the user:

```tsx
import { startHostedSignIn, usePassflow } from '@passflow/react';
import { useState } from 'react';

const SignInButton = () => {
  const passflow = usePassflow();
  const [error, setError] = useState('');
  const signIn = () => {
    setError('');
    startHostedSignIn(passflow).catch(() => setError("We couldn't open the sign-in page. Try again later."));
  };

  return (
    <>
      <button type='button' onClick={signIn}>Sign in</button>
      {error && <p role='alert'>{error}</p>}
    </>
  );
};
```

When the app is not set up for hosted sign-in, the console also has the reason. `useAuthCloudRedirect` gives you nothing to catch: it reports a failure only as core's `Error` event, and a setup error in the console too.

### Cookie apps

In a cookie app the server keeps the access and refresh tokens in HttpOnly cookies, and the page has only the ID token. The app's settings on the server turn this on; `PassflowProvider` has no prop for it. The cookies, the domain layouts and what your own backend must do are in core's [cookie delivery guide](https://github.com/usepassflow/passflow-js-sdk/blob/main/docs/cookie-delivery.md).

**What it needs**

- Passflow server v0.182.0 or later, which sends an ID token for the `openid` scope and `token_delivery` in the app settings. On an older server nobody shows as signed in.
- PKCE on for the app.
- The exact origin of every page in the app's `origins`. A wildcard entry does not count.
- The `openid` scope. Without an ID token nobody shows as signed in. See [Scopes](#scopes).

When the server refuses a request because of PKCE or the origin, the sign-in screens say "This service is not set up correctly. Contact its administrator." The device, two-factor and bank-lock cards keep their own error texts. An origin the server does not trust at all gives only a network error, because the browser hides the answer. With PKCE off, a federated sign-in ends on the server's own error page.

**Show the sign-in in your app.** Hosted sign-in does not work for a cookie app yet, and it is the provider's default. So give the provider `screens={passflowScreens}`, or use `PassflowFlow` or the `SignIn` form. `LoginButton` then opens the screen of your app. With no `signIn` screen it shows the text above, and still signs out. `startHostedSignIn` and `useAuthCloudRedirect` cannot sign a user in. `useAuthCloudRedirect` shows nothing: it reports the refusal only as core's `Error` event, with operation `auth-redirect`, and in the console. With a server older than v0.182.0, which does not send `token_delivery` in the app settings, it is not refused: the hosted sign-in then runs and stores its tokens in the page. Do not start one there.

**No access token in the page.** Ask `useAuth().isSignedIn` who is signed in, and call your own API through `withAuth`, `attachAuth` or the client's `createClient`:

```tsx
import { useAuth, usePassflow } from '@passflow/react';
import { useState } from 'react';

const Orders = () => {
  const passflow = usePassflow();
  const { isSignedIn, logout } = useAuth();
  const [error, setError] = useState('');
  if (!isSignedIn) return null;

  // Sends the cookies and `X-Passflow-CSRF: 1` to the listed origin.
  const load = () => passflow.withAuth(fetch, { origins: ['https://api.example.com'] })('https://api.example.com/orders');
  // A refused sign-out rejects, and the user is still signed in.
  const signOut = () => logout().catch(() => setError("We couldn't sign you out. Try again."));

  return (
    <>
      <button type='button' onClick={() => void load()}>Load orders</button>
      <button type='button' onClick={() => void signOut()}>Sign out</button>
      {error && <p role='alert'>{error}</p>}
    </>
  );
};
```

| Do not use | Use instead |
|------------|-------------|
| The access token from `getTokens()` or `usePassflowStore()`: they give the ID token only | `useAuth().isSignedIn`, and `withAuth` for requests |
| `passflow.reset()` to sign out: the cookies stay | `useAuth().logout` or `useLogout` |
| `SignOutFlow`: it does not work in a cookie app yet | `LoginButton` or `useAuth().logout()` |
| `createUserRecoveryClient` with this app's session: it needs a bearer token | An admin token from elsewhere, see [User recovery](#user-recovery-admin-consoles-only) |

**Two tabs share one session.** When another user signs in in another tab, this tab signs out: `useSessionExpired` gives the reason `identity_changed`, and the client's signed-in calls and the requests through `withAuth`, `attachAuth` and `createClient` send nothing and fail with 401 `error.api.request.token.invalid` until a new sign-in in this tab. A request with its own `Authorization` header or to an origin that is not listed still goes out, and so does any request when nobody has signed in or after an ordinary sign-out, until a user signs in in another tab. `logout()` here ends only this tab, and a reload shows the other user.

**Show account components only while `useAuth().isSignedIn` is true.** Lists and recovery codes that are already on screen stay there after the session has ended.

**Do not sign the user out on a setup error.** An `Error` event with `refresh.classification === 'setup'` means that the app's `origins` are wrong. The session has not ended.

**Step-up** runs in the [dialog](#step-up). Hosted sign-in is not in this release, so when only a new sign-in can meet the step-up, or the user clicks **Sign in again**, and the app has no `signIn` in `screens` and no `PassflowFlow` mounted, the dialog says "This service is not set up correctly. Contact its administrator." Pass `upgrade.onSignInRequired` to send the user to your own sign-in page.

### Two-factor setup for a signed-in user

When the app's two-factor policy is **Optional**, sign-in does not ask the user to set up an authenticator. Let a signed-in user turn it on from your own page with one component:

```tsx
import '@passflow/react/dist/style.css';
import { TwoFactorSetupForm, useAuth } from '@passflow/react';

const Security = () => (useAuth().isSignedIn ? <TwoFactorSetupForm /> : null);
```

In the admin panel, on the app's two-factor settings, set the policy to **Optional** and turn **TOTP** on.

The form reads the user's two-factor status when it mounts. A user who has it on sees that it is on. Anyone else gets **Get Started**, then the QR code (with the key to type in by hand), then a field for the code from the authenticator app, then the recovery codes to save, and then the same "it is on" state. When the confirm answer carries no recovery codes, the codes screen is skipped.

### Preferred two-factor method

A signed-in user who holds more than one second factor can choose which one sign-in offers first:

```tsx
import '@passflow/react/dist/style.css';
import { TwoFactorPreferredMethodForm, useAuth } from '@passflow/react';

const Security = () => (useAuth().isSignedIn ? <TwoFactorPreferredMethodForm onChange={(method) => console.log(method)} /> : null);
```

The form lists **No preference** and the methods the user can present on this app, one row per method, and marks the stored choice. A press stores it at once; `onChange` gets the method, or `null` for no preference. The server puts the app's own method priority ahead of the user's choice, so the choice decides the order only among methods the app does not rank. A method the app no longer allows is refused with a message, and the choice stays as it was.

For your own UI, `useTwoFactorPreferredMethod()` returns `methods`, `preferred`, `setPreferred(method)`, `clearPreferred()`, `refetch()`, `isLoading`, `isSaving`, `isError`, `errorMessage` and `saveError`.

### Trusted devices

A signed-in user can see the devices they trusted to skip the second factor, and revoke them:

```tsx
import '@passflow/react/dist/style.css';
import { TrustedDevices, useAuth } from '@passflow/react';

const Devices = () => (useAuth().isSignedIn ? <TrustedDevices onRevoke={(id) => console.log(id)} /> : null);
```

Each row shows the browser (read from the device's user agent), then the platform and when it was last seen, then a line of plain-text labels joined with " · ": **Trusted** or **Not trusted**, and **This device** for the one the page runs on. **Revoke** on a row and **Revoke all** under the list each ask for confirmation first. That device's next sign-in asks for the second factor again.

A device with sign-in approvals on adds **Sign-in approvals** to its labels. Every such device but this one also offers **Turn off approvals**. It asks first, and the confirmation button reads **Turn off**, since only that browser can turn them on again. That turns off only the approvals; the device keeps its key and stays trusted. This browser turns them off from the sign-in approvals card (`PushEnrolment`), which keeps the browser's push subscription. It needs a Passflow server v0.138.0 or later.

| Prop | Type | Description |
|------|------|-------------|
| `title` | `string` | The heading over the list. Default: `'Trusted devices'` |
| `onRevoke` | `(id: string \| 'all') => void` | Called after the server revoked one device (its id) or every device (`'all'`) |

The server has no revoke-all route, so **Revoke all** revokes one device at a time. A device the server no longer knows counts as revoked. Any other failure stops it, the message says how many devices were revoked, and the list is read again.

For your own UI, `useTrustedDevices()` returns `data`, `refetch()`, `revoke(id)`, `revokeAll()`, `turnOffPush(id)`, `revokingId` (a device id, `'all'` or `null`), `turningOffPushId`, `revokeError` (a failed revoke or turn-off), `revokeAllResult` (`{ revoked, total }` of the last revoke-all), `isLoading` (the list read only), `isError` and `errorMessage` (both for the list read).

### Bank lock

The bank lock holds a sensitive change on the server until people sign it with security keys. Two pages let a signed-in user act on it. `BankLockRequestPage` shows one held change. `BankLockKeysPage` lists the user's bank-lock security keys, adds one and removes one.

Each one draws the whole page, as the login screens do: the app's logo, the title, a centred card and "Powered by Passflow". Give it a route of its own and put no layout, `<main>` or `<h1>` around it. To show the same content inside a page of your own, use the views `BankLockKeysView` and `BankLockRequestView` with the hooks, [described below](#bank-lock-own-ui).

Mount each at a route you choose, inside `PassflowProvider`, and pass the ids from your own route:

```tsx
import '@passflow/react/dist/style.css';
import { BankLockKeysPage, BankLockRequestPage, PassflowProvider, useAuth } from '@passflow/react';
import type { ReactNode } from 'react';

// Your route, for example /locked-changes/:tenantId/:requestId
const LockedChange = ({ tenantId, requestId }: { tenantId: string; requestId: string }) =>
  useAuth().isSignedIn ? (
    <BankLockRequestPage tenantId={tenantId} requestId={requestId} keysHref='/security-keys' />
  ) : null;

// Your route, for example /security-keys
const SecurityKeys = () => (useAuth().isSignedIn ? <BankLockKeysPage /> : null);

export const App = ({ children }: { children: ReactNode }) => (
  <PassflowProvider url='https://auth.example.com' appId='your-app-id'>
    {children}
  </PassflowProvider>
);
```

| Component | Prop | Type | Description |
| --- | --- | --- | --- |
| `BankLockRequestPage` | `tenantId` | `string` | The tenant the change belongs to. |
| `BankLockRequestPage` | `requestId` | `string` | The held change to show. |
| `BankLockRequestPage` | `keysHref` | `string?` | The address of your keys page. When the user signs without a bank-lock key, the page says "Add a bank-lock key first." and links there with **Add a bank-lock key**. Without it there is no link. |
| `BankLockKeysPage` | `backHref` | `string?` | The address of the held change. The page then shows a **Back to the request** link, also when the keys could not be loaded. |

**What the request page shows.** The state of the change in words, who asked for it, when it expires or runs, who signed, the change itself and its hash. A held invitation also has an **Invitation** row: who is invited and with which role, such as "new@example.com as admin". The hash is always the string the server sent; the page computes and checks nothing. It offers up to three buttons, and only those the server's `viewer` field allows:

| Button | Shown when | What it does |
| --- | --- | --- |
| **Sign with security key** | `viewer.can_sign` | Shows the hash to sign, with **Use security key** and **Back**. The browser's key prompt opens only after **Use security key**. |
| **Veto** | `viewer.can_veto` | Asks first, then vetoes the change. It never runs. |
| **Withdraw** | `viewer.can_cancel`, and the user asked for the change | Asks first, then cancels the request. It never runs. |
| **Reject** | `viewer.can_cancel`, and someone else asked for it | The same, by an approver. |

A request without `viewer` shows no button. The pages read from the server when they open, never on a timer: reload to see a change someone else made.

**What the keys page shows.** One thing at a time: the list of keys with **Remove** and **Add a key**; the name of a new key, with **Continue** and **Cancel**; "Touch your security key."; "Desk key was added." with **Done**, which leads back to the list. When an add fails, the page returns to the name, with the reason and the typed name. **Remove** asks first, and a removal that fails says so under its question.

**Requirements.** `@passflow/core` 0.50.0 and a Passflow server v0.159.1 or later with the bank lock configured. On any other server both pages say "Bank lock is not available on this server."

**Step-up.** A veto and a key add need a recent sign-in with two-factor. When the server asks for one, the provider's [step-up dialog](#step-up) opens, and the action is sent once more after it succeeds. When the user closes the dialog, or the step-up fails, the page returns to the request, or to the key's name as the user typed it, and adds no message: the dialog already said why. On the [hosted login page](#hosted-login-page), a person who changed while the dialog was open gets the page's own message: "Your sign-in changed or could not be checked. Reopen this page."

On the [hosted login page](#hosted-login-page), both pages read the session again before they add or remove a key, start a signature, veto or withdraw; if the person changed or the read failed, nothing is sent.

When no step-up can run in the app (outside a `PassflowProvider`, in token-exchange mode when the hosted sign-in cannot start, or when a page with no refresh token has to send the person to a new login), the request page says "Confirm it's you on the Passflow page." and shows **Open the Passflow page**, a link to the request's `approval_url`; that page runs its own step-up. The keys page shows one alert under the key's name: "This service can't confirm it's you. (error.banklock.key.step_up_required)".

**Allowed origins.** The server accepts security-key ceremonies (signing, adding a key) only from the origins it allows. On any other origin the request page says "Approve on the Passflow page." and shows **Open the Passflow page**, a link to the request's `approval_url`. The keys page says "Add the key on the Passflow page." and has no link, because the server gives no address for that page. It says the same when the server takes new keys only on the Passflow page (`error.banklock.key.hosted_only`).

<a id="bank-lock-own-ui"></a>**For your own UI.** To show the content inside a page of your own, use the views `BankLockKeysView` and `BankLockRequestView`. They draw only the card, under an `<h2>`, and take `{ state, title }`. The hooks give the data and the actions, and `bankLockKeysScreen` and `bankLockRequestScreen` turn them into the view's `state`, with the same texts as the SDK's own pages. `formatBankLockTime` writes a time in the browser's language; pass your own function for another format. Import `@passflow/react/dist/style.css` once in your app.

The user's keys:

```tsx
import {
  BankLockKeysView,
  bankLockKeysScreen,
  bankLockKeysTitle,
  formatBankLockTime,
  useAuth,
  useBankLockKeys,
  useUpgrade,
} from '@passflow/react';

const KeysCard = ({ backHref }: { backHref?: string }) => {
  const { keys, phase, reload, askAdd, add, askRemove, confirmRemove, back } = useBankLockKeys();
  const { status } = useUpgrade();
  // While the step-up dialog is open the browser asks for no key, so the card shows "Loading…".
  const steppingUp = status === 'challenged' || status === 'submitting';

  return (
    <BankLockKeysView
      title={bankLockKeysTitle}
      state={bankLockKeysScreen({
        keys,
        phase: phase.kind === 'adding' && steppingUp ? { kind: 'loading' } : phase,
        backHref, // optional: the address of the held change
        formatTime: formatBankLockTime,
        onReload: reload,
        onAskAdd: askAdd,
        onAdd: (name) => void add(name),
        onAskRemove: askRemove,
        onConfirmRemove: () => void confirmRemove(),
        onBack: back,
      })}
    />
  );
};

// Inside your own page
export const SecurityKeysCard = ({ backHref }: { backHref?: string }) =>
  useAuth().isSignedIn ? <KeysCard backHref={backHref} /> : null;
```

One held change. `tenantId` and `requestId` can change while the card is on the page: an answer that arrives late for the old ones is dropped.

```tsx
import {
  BankLockRequestView,
  bankLockRequestScreen,
  bankLockRequestScreenTitle,
  formatBankLockTime,
  useAuth,
  useBankLockRequest,
  useUser,
} from '@passflow/react';

type LockedChangeProps = { tenantId: string; requestId: string };

const RequestCard = ({ tenantId, requestId }: LockedChangeProps) => {
  const { id: userId } = useUser();
  const { request, phase, signStarting, reload, startSign, finishSign, ask, confirm, back } = useBankLockRequest(
    tenantId,
    requestId,
  );

  return (
    <BankLockRequestView
      title={bankLockRequestScreenTitle(request)}
      state={bankLockRequestScreen({
        request,
        phase,
        userId,
        signStarting,
        keysHref: '/security-keys', // optional: the address of your keys page
        formatTime: formatBankLockTime,
        onReload: reload,
        onSign: () => void startSign(),
        onUseKey: () => void finishSign(),
        onAsk: ask,
        onConfirm: () => void confirm(),
        onBack: back,
      })}
    />
  );
};

// Inside your own page
export const LockedChangeCard = (props: LockedChangeProps) =>
  useAuth().isSignedIn ? <RequestCard {...props} /> : null;
```

For a card of your own design, read the hook's `phase` yourself. Its `failure` has the type `BankLockFailure`.

### Tenant members

`TenantMembersPage` lets a signed-in owner or admin manage the people in one tenant: see the members and their roles, invite someone by email or with a link, change a role, remove a member, and resend, copy or cancel an open invitation. The server decides who may do this. Anyone else sees "You can't manage the members here." on the page, and nothing at all where you use `TenantMembers`.

It draws the whole page: the app's logo, the title, a centred card and "Powered by Passflow". Give it a route of its own, inside `PassflowProvider`, and put no layout around it:

```tsx
import { TenantMembersPage } from '@passflow/react';

export const MembersRoute = () => <TenantMembersPage />;
```

`TenantMembers` is the same content without the frame, for a page of your own. It draws nothing until the server has answered, and nothing for a member who may not manage. So you can put it on a page for everybody, without a check of your own. A request for the members that fails shows an error, also to a member who may not manage. Several can stand on one page:

```tsx
import { TenantMembers } from '@passflow/react';

export const TeamSettings = ({ tenantId }: { tenantId: string }) => <TenantMembers tenantId={tenantId} />;
```

Both take the same props:

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `tenantId` | `string?` | the user's only tenant | The tenant whose members are shown. |
| `title` | `string?` | `"Members"` | The heading. With several on one page, give each its own. |
| `invitationUrl` | `string?` | see below | The address of your app's invitation page: in full with its `https://`, or a path such as `/invitation`. A copied link opens it with `invite_token` added to the query. An address with a hash route (`#/invitation`) gets it inside the hash. |

**Which tenant.** A user of one tenant needs no `tenantId`. A user of several does, because nothing in the sign-in says which one your app is showing: without it, `TenantMembers` stays empty and the console says why. The same happens when an owner joins a second tenant, so pass `tenantId` in an app where people can. A sign-in in your app often has no tenant scopes, so its session names no tenant. The members screen then asks the server once for the user's tenants, so no scope is needed. When that request fails, `TenantMembers` stays empty, `TenantMembersPage` says "We couldn't load the members.", and the console says why. A reload asks again.

**The copied link.** Without `invitationUrl`, a copied link opens the invitation screen of your app when the server's setting or the provider's [`screens`](#screens) has `invitation` there. Otherwise it is the link the server gives.

**The emailed link.** An emailed invitation opens the address the server is set to: the hosted login page, or the invitation's address in your app ([Links in emails](#links-in-emails)). Neither prop changes it. When both `signIn` and `invitation` are on the hosted page, the invited person ends in your app, at `redirectUrl`. That address must be registered for the app, or the server refuses the invitation. For that the provider needs a sign-in of its own to come back to: with `signInRequired={false}` and no `screens`, no return address is sent, and the person ends on the hosted page. When only the invitation is there, the person ends on the hosted page: "You're signed in". With `invitationUrl` set, no return address is sent either.

**Roles.** A new role replaces all roles the member has in the tenant's root group, and the member has to sign in again. A page they have open can stay until its access token expires. Only an owner can act on an owner or give that role. The invite form starts with the role `user`, else `guest`. In a tenant with neither, a role has to be picked first.

**Limits.** Groups are not managed here: a member who is only in other groups is listed and can be removed. At most 100 open invitations are shown. A Passflow server v0.195.5 or later lists every open one. An older server can leave some out: it lists only the newest for each email and the newest link, and the ones it leaves out still work until they expire. When you cancel the newest there, the next older one shows in its place and can be cancelled too. When the tenant has a [bank lock](#bank-lock), a change can wait for approval, and the page says so.

For your own UI, `useTenantMembers(tenantId)` returns `tenant`, `invitations`, `hasMoreInvitations`, `phase` and the actions `reload`, `invite`, `resend`, `getLink`, `askChangeRole`, `changeRole`, `askRemove`, `askCancel`, `confirm` and `back`. Call `invite(email, role, callback)` with a registered redirect URL as `callback` to choose where the invited person ends. An action's result is in `phase`: `done` when it worked, `failure` when it did not, with the server's text if the server refused it and `message: null` after any other failure and after a 401. The hook does not follow a change of the signed-in user, so mount its component again then, for example with `key={useUser().id}`. `TenantMembersView` draws the card from a typed `state`.

### User recovery (admin consoles only)

> **Warning:** `UserRecovery` belongs only in an operator's own admin console, behind the operator's admin sign-in and with an admin token. Never put it in an end-user app: the admin token must never reach an end user's browser.

`UserRecovery` lets an administrator help a user who lost their second factor. Above the actions it says "Confirm the user's identity first." It offers three actions:

- **Email a reset link**. The link lets the user set up a new authenticator app, works for 24 hours and removes their trusted devices. When the link could not be emailed, the card shows a failure with **Back**.
- **Reset two-factor**. It removes the user's authenticator app, recovery codes and trusted devices, and the user sets up two-factor again at their next sign-in. Passkeys stay.
- **Create a one-time code**. The one-time code lets the user sign in once without two-factor, within 15 minutes. It is shown once, with **Copy**.

Every action asks for confirmation first, in the same card: a question, one line on what the action does, a confirm button and **Cancel**. The confirm buttons read **Email link**, **Reset** and **Create code**; **Reset** is red. While the confirmed action runs, the confirm button shows progress and **Cancel** is disabled. A failure that trying again can fix shows **Try again** and **Back**; any other failure shows **Back** only.

```tsx
import { createUserRecoveryClient, UserRecovery } from '@passflow/react';

const client = createUserRecoveryClient({
  url: 'https://auth.example.com',
  getAccessToken: () => adminSession.accessToken, // the operator's admin token
});

<UserRecovery userId={user.id} appId={user.appId} client={client} />;
```

| Prop | Type | Description |
| --- | --- | --- |
| `userId` | `string` | The user to recover. |
| `client` | `UserRecoveryClient` | From `createUserRecoveryClient({ url, getAccessToken })`. It POSTs to `/admin/users/{id}/2fa/recovery/…` with the token as a Bearer token. A refusal throws `UserRecoveryError` with `status`, `id` and `retryAfter`. |
| `appId` | `string?` | The app the reset link is sent through. Without it, the reset link action isn't offered. |
| `title` | `string?` | The heading. Defaults to "Two-factor recovery". |
| `onStepUpRequired` | `() => Promise<boolean>`? | Called when the server asks the administrator for a recent sign-in with a second factor. Resolve `true` once that is done. |
| `onComplete` | `(action) => void`? | Called after an action succeeded on the server. |

When the server asks for a step-up, `UserRecovery` first calls `onStepUpRequired()`. Without that prop, it opens the provider's level 2 step-up dialog. Where there is no dialog (outside a `PassflowProvider`), it shows the notice "Confirm it's you first." with "Sign in with two-factor, then try again." and **Back**. When the step-up succeeds, the action runs once more; when it fails, or the server refuses again, the notice is shown.

### What the two-factor screens show at sign-in

- The flow asks the server for a challenge and opens on the method it suggests: the authenticator app, a passkey, or a recovery code. **Use another way** lists the other methods the user can use in this browser. Email and SMS are not offered, push approval is offered as **Approve on another browser** (see [Sign-in approvals (push)](#sign-in-approvals-push)), and a passkey is offered only where the browser supports WebAuthn. When the suggested method is email or SMS, the server still sends that code as the screen opens, and the user starts on the list of the other methods. The passkey prompt opens only after the user presses **Use your passkey**.
- The code and recovery-code screens show the masked account the server sends with the challenge, as "Signing in as h\*\*\*@example.com". `TwoFactorVerifyForm` and `TwoFactorRecoveryForm` take it as `accountHint`; `useTwoFactorChallenge()` returns it as `accountHint`. The setup screens at sign-in (the email link, and the authenticator start, code and recovery-code steps) name the account the same way when the enrolment answer carries it.
- A passkey second factor is checked against the relying party the first factor's passkey uses. `PassflowFlow` passes its `relyingPartyId` on; on its own, give `TwoFactorVerifyFlow` or `TwoFactorChallenge` the `relyingPartyId` prop, or call `useTwoFactorChallenge({ relyingPartyId })`. It goes out as `relying_party_id` with the challenge request, a method switch and a resend. Without a value nothing is sent, and the server uses the request's origin.
- `useTwoFactorChallenge()` also returns `suggestedMethod`, the method the server says to offer first, and `methods`, everything the challenge can be answered with, the suggestion first. After `switchMethod()` both follow the answer to the switch. `TwoFactorChallenge` lists the methods in that order.
- For your own passkey step, `verifyPasskey({ trustDevice })` asks the browser for the challenge's passkey and verifies it. `passkeyPhase` is `idle`, `prompting` or `verifying`; `cancelled` is true when the browser gave no passkey, and nothing was sent. `offeredMethods` is what **Use another way** lists. `requestChallenge()` and `switchMethod()` resolve `{ ok: true, challenge }` or `{ ok: false, error }`.
- The recovery-code screen also accepts a one-time code an administrator issued for the user. It has the same `XXXX-XXXX-XXXX` shape and goes in the same field. Such a code does not trust the device, and the screen says so when **Trust this device** is offered.
- A user who must set up an authenticator app at sign-in types one code. It confirms the setup and finishes the sign-in: the recovery codes show, and **Continue** goes on. An older server cannot finish the sign-in with that code and always asks for a second one after the recovery codes. When the setup is saved and the sign-in then fails, the codes still show, and **Continue** asks the user to sign in again.
- On the hosted page the session exists already while the recovery codes show, so a user who leaves or reloads the page there is signed in. In your app nobody is signed in before **Continue**: a user who leaves the codes has saved the setup and signs in again.
- In a [cookie app](#cookie-apps) the browser is signed in as soon as the code is accepted. The codes stay on the screen until the user leaves them, and `useAuth().isSignedIn` turns true a moment after that. **Continue**, Back and a link in the app all leave the user signed in, and so does a reload. A closed tab can be opened again, signed in. Every way but **Continue** can lose codes that were not saved: they are not shown again. `passflow.isAuthenticated()` is true already while the codes show, so choose between your sign-in page and your app by `useAuth().isSignedIn`. With `PassflowFlow` on routes of your own, let the sign-in route send a signed-in user on to the app, as in [Guards](#screens). A guarded page that opens from the codes, by Back or a link, can still find nobody signed in: its guard then sends the user to the sign-in, and the user ends on your home page, signed in, not on the guarded page. After **Continue** the asked page opens.
- When an app started the sign-in on your project's own login page, the user has two minutes to save the recovery codes with a server up to v0.196.0, and up to ten minutes with a later one. After that the setup is saved and the user signs in again.
- A setup link an administrator sent to replace a lost authenticator opens on **Set Up a New Authenticator**, also for a user who is signed in and already has one. Pressing **Get Started** uses the link and replaces the old authenticator: from then on only the new one works.
- Inside a `PassflowProvider` whose app settings are loaded, the two-factor setup and sign-in screens show the app's logo, apply its custom CSS and follow its powered-by setting. They do not load the settings themselves.

### Step-up

The step-up dialog is always on for Passflow's own API. It needs no prop, and no prop turns it off. When the Passflow server answers a call with a step-up challenge (a 401 or 403 that asks for a stronger or more recent sign-in), `PassflowProvider` opens the dialog, and the call is sent once more after the user verifies. When no challenge arrives, nothing happens. A call the user does not confirm rejects with one of core's `Upgrade…Error` classes, for example `UpgradeCancelledError`. The SDK's own forms and hooks show no error for an action that ends this way: the dialog said why.

`upgrade={true}` and `upgrade={false}` are deprecated and ignored. An `upgrade` options object still configures the dialog.

An in-app step-up needs a refresh token: an app with PKCE off gets one when `offline` is in the [scopes](#scopes) its sign-in sends, and the app allows refresh tokens. To be sure of it, name `offline` in the `scopes` prop.

When the page holds the tokens and has no refresh token, a person who cannot be asked for the second factor in place is sent to log in again, and then the same page opens. The person repeats the action. Which login opens depends on the challenge:

- **It names no level**, as Passflow's own rule for a recent login does when a person adds a passkey, a security key or an authenticator app (`max_age` only). Your app's own sign-in opens, or the hosted one when the app has none.
- **It names a level** (`acr_values`). The hosted sign-in opens and asks for that level (`max_age=0`), also in an app with its own sign-in screen. The server opens that screen when it is set in the app's settings, and the hosted page asks for the second factor if the login did not.

With `upgrade.onSignInRequired` the provider calls that in both cases, and does not tell it the level: your sign-in must then ask for the second factor.

A login can succeed and still not be enough, for example a password login of a person whose second factor is a passkey. When the person has just logged in (within the challenge's `max_age`, or 10 minutes when it names none) and the server asks again, the dialog says what helps: "Your last login is not enough for this. Log in with your passkey or authenticator app." It names the factors the server offers, and **Sign in again** opens the login. Nothing opens by itself. Only a hosted sign-in that asks for the level starts without this message.

A hosted sign-in comes back to `${origin}/`, or, when the provider itself sends signed-out users to the hosted page, to the address that sign-in uses. That address must be one of the app's registered redirect URLs. When the hosted sign-in cannot start, the dialog says "Verification is unavailable". Below that it says "This service is not set up correctly. Contact its administrator." when the app is not set up for it, else "The sign-in page for extra verification can't be opened."

An app under a sub-path that would come back to `${origin}/` passes `upgrade.onSignInRequired` and starts the sign-in itself, for example with `startHostedSignIn(passflow, { acrValues: '2', maxAge: 0, redirectUrl: '/app/' })`, which a person whose only second factor is a passkey of your app's own domain cannot finish on the hosted page. The person then lands on that address, not on the page they were on. `upgrade.stepUpRedirectUrl` is for token-exchange mode only.

In token-exchange mode (`tokenExchange.enabled`) the tokens live on your server, so the step-up runs on the hosted sign-in. The dialog says "Confirm it's you on the sign-in page" with **Continue** and **Cancel**. **Continue** sends the browser to the hosted login with the challenge's level and age (`acr_values`, `max_age`). Core's landing then hands the new tokens to `tokenExchange.callbackUrl`, as after a sign-in, and the provider opens the page the user was on. The user repeats the action; nothing is sent again by itself. It works with PKCE on or off. When the hosted sign-in cannot start, the dialog shows "Verification is unavailable" and nothing navigates. Below that it says "This service is not set up correctly. Contact its administrator." when the app is not set up for hosted sign-in, else "The sign-in page for extra verification can't be opened."

The step-up comes back to where the hosted sign-in does, the origin root, `${origin}/`. That URL must be one of the app's registered redirect URLs. An app served under a sub-path sets `upgrade.stepUpRedirectUrl`, on the same origin:

```tsx
<PassflowProvider {...config} tokenExchange={{ enabled: true, callbackUrl: '/api/auth/callback' }} upgrade={{ stepUpRedirectUrl: `${window.location.origin}/app/` }}>
```

To cover your own API too, name it in `backend` and turn the fetch interceptor on. The provider then handles its `403 upgrade_required` the same way:

```tsx
<PassflowProvider url={url} appId={appId} backend='https://api.example.com' upgrade={{ interceptFetch: true }}>
  <App />
</PassflowProvider>
```

The dialog offers the factors the server lists in `available_factors`, in its order, with the first one selected. A challenge without that list (for example a 401 from your own API) offers only the factors the user holds that reach the level: the provider asks the Passflow server (`GET /v2/user/2fa/methods?purpose=upgrade`) once per step-up. A user with none sees "To continue, set up a second factor for your account first." with **Close**, and no choices. When that list cannot be read, the dialog says "We couldn't load your account's security settings. Try again later." A Passflow server that answers without `reaches_acr_max`, or has no such route (404), leaves the factors as core offers them.

When the step-up cannot go ahead, it ends in one of these ways:

| Outcome | What the user sees |
|---------|--------------------|
| Sign-in required (`sign_in_required: true`) | The dialog closes and the provider calls `upgrade.onSignInRequired`. The call is not repeated. |
| Unsatisfiable (no factor reaches the level) | "This action needs a security level that isn't set up for this account. Add a passkey on this device, or contact customer support.", with **Close**. Nothing navigates. |
| Rate limited | "Too many attempts. Try again in 30 seconds.", with the wait in seconds, minutes, hours or days, rounded up ("15 minutes", "1 day"), or the server's own text when it names no wait. No new code is asked for. |
| Insufficient (verified, but the call was challenged again) | The levels reached and required, with **Sign in again**, which calls `upgrade.onSignInRequired`. |
| Insufficient (no refresh token, and the login just made was not enough) | "Your last login is not enough for this. Log in with your passkey.", with **Sign in again**. The levels show only when both are known. |

When the user verifies and the repeated call then fails for another reason, such as a 409 or a lost connection, the dialog reports no failure: the call gets its own response or error.

`upgrade.onSignInRequired` is where those sign-ins go. By default the user signs in where the app's sign-in is, a [screen in the app](#screens) or the hosted page, and then the same page opens. With `signInRequired={false}` and no `signIn` in `screens` it opens the app's own sign-in route when a `PassflowFlow` is mounted, and otherwise calls `startHostedSignIn(passflow, { maxAge: 0 })`. One case goes past the app's own sign-in to the hosted one: a page with no refresh token, and a challenge that names a level. The hosted page asks for a new login, also when the user has a session there. If the hosted sign-in cannot start because the app is not set up for it, as in a [cookie app](#cookie-apps), the dialog says "This service is not set up correctly. Contact its administrator." For any other reason it says "The sign-in page for extra verification can't be opened." Pass your own to send the user somewhere else:

```tsx
<PassflowProvider {...config} upgrade={{ interceptFetch: true, onSignInRequired: () => router.navigate('/login') }}>
```

Your handler gets no argument, and the SDK does not keep the page: keep its address yourself and go back to it after the login. If you open the SDK's own sign-in screen there, add `?prompt=login` to its address. Without it, a person who is still logged in gets no form.

While it finishes a sign-in that an app started, the hosted login page never calls `onSignInRequired`. It shows the sign-in form for sign-in required and insufficient, and puts the unsatisfiable and rate-limited messages on the page in place of the form.

### Sign-in approvals (push)

A user can approve a sign-in from another browser they trust. The sign-in screen shows a 6-digit number and sends a notification to every browser where the user turned approvals on. The user opens it and types the number there, or answers **This wasn't me**.

**What it needs**

- A Passflow server with web push configured: the app's settings then carry a VAPID public key (`push.webpush_vapid_public_key`).
- The app's two-factor settings allow push approval (`push_webpush`).
- `@passflow/core` 0.48.0 or later, which this package depends on: it signs the approvals, reads the sign-in's push status and turns approvals off for a browser. Turning them off needs a Passflow server v0.138.0 or later.
- `deviceKey` on the provider, on the page that turns approvals on and on the approval page. Core enrols the browser's device key after the user's second factor; approvals are signed with that key.

**1. Turn device keys on**

```tsx
<PassflowProvider url={url} appId={appId} deviceKey>
  <App />
</PassflowProvider>
```

**2. Serve the service worker**

The package ships it as `@passflow/react/passflow-push-sw.js`. Copy it into your public folder:

```sh
cp node_modules/@passflow/react/dist/passflow-push-sw.js public/
```

Or serve the same code from a route, for example a Next.js route handler:

```ts
import { PASSFLOW_PUSH_SERVICE_WORKER } from '@passflow/react';

export const GET = () =>
  new Response(PASSFLOW_PUSH_SERVICE_WORKER, { headers: { 'Content-Type': 'application/javascript' } });
```

The worker shows each sign-in request as a notification: the app name as the title, the browser, OS and place as the body. It never shows the number. A click opens the approval page with the request's `challenge_id`. Name the approval page's path in the `approval` query of the worker's URL; it defaults to `/push-approval`.

**3. Let users turn approvals on**

```tsx
import { PushEnrolment, useAuth } from '@passflow/react';

const Security = () =>
  useAuth().isSignedIn ? <PushEnrolment serviceWorkerUrl='/passflow-push-sw.js?approval=/web/push-approval' /> : null;
```

`PushEnrolment` draws the whole page, as the login screens do: the app's logo, the title, a centred card and "Powered by Passflow". Give it a route of its own and put no layout, `<main>` or `<h1>` around it. To show the card inside a page of your own, such as account settings, use `PushEnrolmentView` with `usePushEnrolment` (see the end of this step).

The worker registers with the browser's default scope, the folder it is served from: for `/passflow-push-sw.js` that is the root `/`. A browser keeps one worker per scope, so a root push worker replaces a worker your app already registers at the root, such as a PWA's. To keep both, give the push worker its own scope with `serviceWorkerScope`:

```tsx
<PushEnrolment serviceWorkerUrl='/passflow-push-sw.js?approval=/web/push-approval' serviceWorkerScope='/passflow-push/' />
```

The scope only has to sit inside the worker's folder, so the worker can stay at the root. Leave `serviceWorkerScope` out when the app has no worker of its own.

The card asks for notification permission, subscribes the browser and registers it with Passflow. When the server wants a fresh second factor first, it opens the step-up prompt and then tries once more. What the user can see:

| State | What the user sees |
|-------|--------------------|
| Turned on, by the server's list of the person's devices | "Sign-in approvals are on in this browser.", **Set up again** and **Turn off** |
| Not turned on yet, by the same list | "Approve your sign-ins from this browser." and **Turn on** |
| Not turned on for this person, in a browser registered through another app | "Turning this on stops sign-in approvals for anyone else who uses this browser." and **Turn on** |
| Notifications blocked | "This browser blocks notifications for this site. Allow them in the browser settings, then try again." and **Try again** |
| Needs a fresh second factor | "Confirm it's you to turn on sign-in approvals." and **Confirm it's you**, after the step-up prompt was closed |
| Browser can't do it | "This browser doesn't support sign-in approvals." |
| Off for the app | "Sign-in approvals aren't set up. Contact customer support." |
| Ten browsers already | "The sign-in approval screen already opens in 10 browsers, the most allowed. Turn off sign-in approvals in one of those browsers to use this one.", and a list of those browsers, each with its platform, when it was last seen and **Turn off** |
| Email not verified | "Verify your email first. We email you if you refuse a sign-in." and **Try again** |

In a browser that has a push subscription, the card reads "turned on" from the server's list of the person's devices, and from the subscription when the list cannot be read. If the server dropped the browser since (its key was replaced or the device removed), the card shows **Turn on** again. **Set up again** subscribes and registers the browser once more; the server replaces the browser's earlier subscription. A person whose registration somebody else replaced in this browser can still read "on" until the server's next push to it fails.

A browser registered through one app approves the person's sign-ins for every app that has push approvals on. The card warns about other people only when approvals are off for this person and the browser's subscription was made through another app: **Turn on** then replaces that subscription. **Set up again** in such a browser shows the same text first.

**Turn off** turns approvals off on the server in this browser, for the signed-in person only. The browser keeps its push subscription, because another person may use it. It also keeps its device key and stays trusted. At the 10-browser limit, turning approvals off in one of the listed browsers lets this one turn on.

For your own UI, or to show the card inside a page of your own, `PushEnrolmentView` draws only the card, from a typed `state` prop. `usePushEnrolment(serviceWorkerUrl, serviceWorkerScope?)` gives `status`, `turnOn()` and `turnOff(deviceId?)`. Your app maps `status` to `state` itself:

```tsx
import {
  describeUserAgent,
  PushEnrolmentView,
  type PushEnrolmentViewState,
  useAuth,
  usePushEnrolment,
  type UsePushEnrolmentReturn,
} from '@passflow/react';

const viewState = ({ status, turnOn, turnOff }: UsePushEnrolmentReturn): PushEnrolmentViewState => {
  switch (status.kind) {
    case 'idle':
      return { ...status, onTurnOn: turnOn };
    case 'permission-denied':
      return { ...status, onRetry: turnOn };
    case 'step-up':
      return { ...status, onConfirm: turnOn };
    case 'enrolled':
      return { ...status, onTurnOnAgain: turnOn, onTurnOff: () => turnOff() };
    case 'device-limit':
      return {
        ...status,
        browsers: status.browsers.map((device) => ({
          id: device.id,
          ...describeUserAgent(device.user_agent),
          lastSeen: `Last seen ${new Date(device.last_used_at ?? device.created_at).toLocaleDateString()}`,
        })),
        onTurnOff: turnOff,
      };
    case 'error':
      return { kind: 'error', message: status.message, onRetry: status.canRetry ? turnOn : undefined };
    default:
      return status; // checking, unsupported, unavailable, working
  }
};

const ApprovalsCard = () => (
  <PushEnrolmentView state={viewState(usePushEnrolment('/passflow-push-sw.js?approval=/web/push-approval'))} />
);

// Inside your own page
export const SignInApprovals = () => (useAuth().isSignedIn ? <ApprovalsCard /> : null);
```

**4. The approval page**

`PassflowFlow` serves it at `/push-approval` under its `pathPrefix`. To mount it yourself, use `PushApprovalFlow`. It must run on the origin where approvals were turned on, inside a provider with `deviceKey` and the same `keyStoragePrefix`. It needs no signed-in session.

**5. Signing in**

Nothing to add. `TwoFactorVerifyFlow` and `PassflowFlow` show the number with a countdown, wait for the answer and finish the sign-in. A refused request offers **Sign in again**; an expired one offers **Send a new request** and **Use another way**.

**Troubleshooting**

- "This browser blocks notifications for this site. Allow them in the browser settings, then try again.": the user blocked them for the site; they must allow them in the browser's site settings.
- "Open this request in the browser where you turned on sign-in approvals.": the approval page runs on another origin or `keyStoragePrefix`, `deviceKey` is off there, or the browser's key was reset (cleared site data). Turn approvals on again in that browser.
- A user can turn approvals on in at most ten browsers.

### Consent and device approval claims

The consent page (`ConsentFlow`, `useConsent`) and the device approval page (`DeviceVerifyFlow`, `useDeviceVerify`) show each requested scope with the claims it releases, and the person turns whole scopes on or off. A scope left off is not in the token, and UserInfo returns nothing for it. The pages need Passflow server v0.182.0 or later, which sends `claims` and applies `granted_scopes` on the device approve. An older server is not detected and not supported.

When the server (v0.185.0 or later) sends `known_as` for an unverified client, the consent page says in grey, under the redirect address, "This address belongs to <product>". It says nothing about the name that the client gives itself, and it does not mean that the client is verified.

Each claim arrives as a `ClaimDisclosure`, exported from the package:

```ts
import type { ClaimDisclosure } from '@passflow/react';

// {
//   entry: string;        // the server's id for the claim
//   name: string;         // the claim name in the token
//   kind: 'scope' | 'access_list' | 'custom' | string;  // an unknown kind is kept as sent
//   scope?: string;       // kind 'scope': the scope that releases it
//   resource?: string;    // an access list of a resource: that resource's uri
//   description?: string; // plain text, shown in place of the name for 'custom'
// }
```

Where a claim is listed:

- A `kind: 'scope'` claim sits under its scope's row and is hidden while that scope's switch is off.
- Every other claim (access lists, claims a sign-in hook or module adds, and any kind the page does not know) is listed under "This service will receive".
- A `kind: 'scope'` claim whose scope is granted but has no row on the page (for example a required scope the server leaves out of `scope_metadata`) is also listed under "This service will receive".
- A custom claim shows its description when it has one, else its name. Other claims show their name.
- When two lines under "This service will receive" would read the same, a resource's line also names the resource: "email (for Notes API)". A resource with no name, or with the same name as another, shows its address.
- An access list's `tenants` claim says which tenants the app gets with the scopes that are on: "Only these tenants: <id>, <id>" when only `tenant:<id>` scopes are on, else "All your tenants", so turning off the last tenant scope widens it to all.
- The same claim can be listed twice, under its scope and under "This service will receive". No claim has its own switch.

**Allow** and **Approve** both send `granted_scopes`: the scopes left on, in requested order. Claims are never sent. A page with no claims (`[]` or missing, as for first-party apps) has no claim lists and no "This service will receive" section; the scope switches are still there.

In consent and full-login modes the device page has a switch per requested scope; every scope starts on and a required scope cannot be turned off. After sign-in, the server's `required_scopes` decides which scopes are required. With every scope off, **Allow** and **Approve** are disabled with "Turn on at least one permission to continue." The full-login **Sign In** stays enabled: signing in approves nothing, and the approval screen after it applies the rule.

Passkey mode (`mode: 'passkey'`) shows no switches and no claims, and its approval grants every requested scope, unless it stops as described next.

The consent-mode one-tap **Approve** and **Approve with a Passkey**, and the passkey of passkey mode, stop once the person is signed in when sign-in (or the second factor) returns a claim the page did not show, or when the server requires a scope the person turned off. They also stop when the answer has no `claims` list. The page then shows the full list, with the scope switches, and waits for **Approve**.

If you render `LoginScreen` yourself: since 0.61.0 the `scopes` field of `LoginScreenNotice` (exported as `LoginScreenNoticeProps`) and `LoginDeviceApprovalState` is named `choices` and takes a `LoginScopeChoicesProps`, which holds the same scopes with their switches and claims.

The device page works under a gateway prefix, such as `/x/oidc/device`, where your app mounts `DeviceVerifyFlow` at that path. The gateway must also rewrite the path of the page's cookie (`/oidc/device`) to that prefix. The [built-in human check](#bot-mode-and-webmcp-tools) asks for its challenge at `/oidc/device/anti-bot/challenge` on the provider's `url`, without the prefix, so the gateway must route that path too. This setup has not been tested.

### Google sign-in with the browser's account picker

Since 0.50.0 (with `@passflow/core` 0.47.0 and a Passflow server v0.145.0 or later), the Google button on the sign-in and sign-up forms opens the browser's own Google account picker (FedCM) and signs the user in without leaving the page. Older servers keep the redirect.

- Add your page's origin to the **Authorised JavaScript origins** of the app's Google client. On an origin that is not listed, Google shows its own error instead of signing the user in. Set `federatedSignInMode='redirect'` on `PassflowProvider` for such a page.
- In every mode a click redirects to Google where the browser has no picker. It also does after the Passflow server refused Google's ID token on this page.
- A user whose last sign-in on this browser was with Google is offered the picker when the sign-in form opens, except with `federatedSignInMode='redirect'`. It never opens on its own after a sign-in landing, on an app with `bot_mode: human_only`, or once the user has started another sign-in. The last method is kept per app under `passflow_last_sign_in_method_<appId>` in `localStorage`.
- While a Google sign-in completes, the form's other sign-in actions are refused, agent tools included.

`federatedSignInMode` on `PassflowProvider` sets what a click on the Google button does:

| Mode | What a click does |
|------|-------------------|
| `'native'` (default) | Every click opens the picker, also after the user closed it |
| `'redirect'` | Every click redirects to Google, and nothing opens when the page opens |
| `'native-then-redirect'` | A click opens the picker until one click's picker gave no token. Later clicks redirect until the page loads again |

With `'native'`, when the browser has the picker but does not show it, a click does not redirect and the user stays on the form. If the second click should go to Google's page, set `'native-then-redirect'`.

```tsx
<PassflowProvider url={url} appId={appId} federatedSignInMode='redirect'>
  {children}
</PassflowProvider>
```

`googleNative={false}` is deprecated and means `'redirect'`. When both props are given, `federatedSignInMode` wins. Both are read once, when the provider mounts.

A custom form uses [useGoogleNative](#usegooglenative).

### Single sign-on (SSO)

Since 0.73.0, with `@passflow/core` 0.61.0 or later and Passflow server 0.206.0 or later. The sign-in form follows `sso` in `GET /app/settings`:

```json
{
  "sso": {
    "enabled": true,
    "only": false,
    "connections": [{ "id": "auth0-1", "name": "Auth0", "provider": "auth0" }]
  }
}
```

| The setting | What the sign-in form shows |
|-------------|-----------------------------|
| No `sso`, or `"enabled": false` | Nothing about SSO |
| `"enabled": true` | A button with the name of each connection, such as "Auth0", under the app's other ways to sign in |
| `"only": true` | Only those buttons: no email, password, passkey or social button, and no link to the sign-up, the forgotten password or the account recovery. The addresses of those screens open the sign-in form |
| `"enabled": true` with no connections | The app's other ways to sign in. The app has only companies' own connections, which are never listed. If it has no other way, a text says to sign in at the company's own address |

**A company's sign-in page** is on the [hosted login](#hosted-login-page), under its path prefix:

```
https://auth.example.com/web/sso/<connection id>?appid=<app id>
```

It shows the company's name, such as Acme, and one button, such as "Continue with Okta". There is no other way to sign in, and a second factor or an emailed code is asked for there too. In an app of your own the path `/sso/…` stays yours.

When the sign-in is finished, the page goes to `/web/sso/<connection id>/open`, where the server opens the app. If the app has no address to open, the person sees "You're signed in".

**Give people the address of the company's page**, `<prefix>/sso/<connection id>?appid=<app id>`, as a link or a bookmark, never its `/open` address.

**The server opens the app with `connection=<connection id>` and `iss=<issuer>` in the address.** The provider then asks the server with an ordinary sign-in request, without the connection. The server knows the person from the login on the company's page and answers at once, so they get the app with no form and no second code. Without a session at the server, `/open` and the app's start address with the two names lead to the ordinary sign-in.

In these cases the provider starts SSO with that connection instead, and an app with a second factor asks for it again:

- The app keeps its tokens in cookies.
- The app has a client secret.
- The person signed out of the app in the same tab and has not signed in to it since.

When SSO is the only login for all users of the app, a second factor is asked for again too.

**`connection=<connection id>` alone, on the address of your sign-in form,** starts SSO with that connection, without a click.

On any other page `connection` counts only together with `iss`, and only when `iss` is exactly the `issuer` in `<url>/.well-known/openid-configuration`. The provider reads that document once, only for a signed-out person and an address with both names, and shows its loading screen meanwhile. When it cannot be read within 5 seconds, or names another issuer, both are your app's own values and nothing starts. When `url` is a backend of your own in front of the server, that backend has to pass the document on.

```
https://app.example.com/signin?connection=okta-1
https://app.example.com/reports?connection=okta-1&iss=https://auth.example.com
```

- **It works on every page that needs a sign-in**, and asks once. The person then gets the page they asked for, without the two names in its address. Somebody who is signed in already gets the page at once.
- **Nothing starts** after a sign-out in the open page, from the app's own form with SSO off, or when a sign-in comes back with an error. The form shows then, or a button for the hosted sign-in. Code of yours that takes the error out of the address has to take `connection` out too, or the form starts it.
- **With `signInRequired={false}`** a page of the app does nothing with it, and neither does a click on `LoginButton` there. The address of the sign-in form does, such as `/signin?connection=okta-1`.
- **What it costs:** an SSO start from your app's own form opens no shared session for the server's other apps; the server's `/oidc/authorize` with `connection=<connection id>` is the way that also signs the person in to them.
- **When the app's sign-in is on the hosted page**, "starts SSO" means that `connection` goes along with the request to the server. The server then sends the browser to that provider, also when the person has a session there. A click on "Sign in again" after a failure does not take `connection` along.

**A refused sign-in** comes back with an error id in the address, such as `error=error.sso.unavailable`. The screen shows our own text for that id, or a general one. It never shows the `message` from the address, because anybody can write one into a link.

**A company can own an email domain on the server.** A new account with an address of that domain is then created only through the company's login. The forms of an app with SSO on do this:

| The person | What the form does |
|------------|--------------------|
| Enters an email address without a password and presses "Sign In", asks for a code or a link, or gets an error after a password | Asks the server about the address, once. When it belongs to a company, "Log in through your company" shows. The other ways to sign in stay |
| Asks for a code or a link with such an address | No code is sent yet. A second press of the same button sends it |
| Signs up with such an address, or comes back from Google with a new account | "To use this email address, log in through your company.", with the same button |

- **When the address must use its company's login**, the form opens that login at once.
- **When the server cannot check the address** (503 `error.rate_limit.unavailable`), the form asks the person to try again later. After any other failed answer, or 5 seconds without one, it goes on as if the address belonged to no company, and the server itself refuses what it does not allow.
- **A refusal after a social button comes back to the address of your sign-in form** with `error=error.company.login_required` and `connection_id=<connection id>`. The form shows the text and the button, takes the names out of the address and finishes no sign-in with a session the browser still has. After a reload the page is an ordinary sign-in form again, and a session of the browser counts as usual. A sign-in form of your own that does not use `SignIn` has to read the two names itself.
- **When the sign-in request names a connection, only that login can finish it.** Since 0.73.1, after a refused sign-up or another refused login the form shows the server's text and the button "Log in through your company". After a password it opens that login at once. This needs a server that sends `connection_id` with `error.auth.flow.connection.required`. With an older server the text shows alone.

To start a connection from a form of your own, use `ssoWithRedirect` of [useProvider](#useprovider).

### Bot mode and WebMCP tools

Since 0.30.0 (with `@passflow/core` 0.34.0 or later), the forms follow the app's bot mode from its settings:

| Bot mode | Sign-in, sign-up and forgot-password | WebMCP tools |
|----------|--------------------------------------|--------------|
| `bot_friendly` (also when unset) | Render as before, with no human check | Registered by `SignIn`/`SignInForm` and `SignUp`/`SignUpForm` when the browser has a model-context API |
| `human_only` | Run the human check named in the app's settings | Never registered |

**Human check on a `human_only` app.**

The forms render the check for you. The app's settings choose one of five providers:

| Provider | What the user sees | Script the page loads |
|----------|--------------------|-----------------------|
| `builtin` | "Checking your browser…" while core solves a proof of work | None |
| `turnstile` | Cloudflare Turnstile, only if it asks for an interaction | `https://challenges.cloudflare.com/turnstile/v0/api.js` |
| `hcaptcha` | Invisible hCaptcha, with a challenge only when hCaptcha wants one | `https://js.hcaptcha.com/1/api.js` |
| `recaptcha` | reCAPTCHA v3 (a score key), with action `passflow_auth` | `https://www.google.com/recaptcha/api.js` |
| `recaptcha_enterprise` | reCAPTCHA Enterprise (a score key), with action `passflow_auth` | `https://www.google.com/recaptcha/enterprise.js` |

A vendor check loads its script once per page, renders with the site key from the app's settings and asks for a fresh token on each request. A vendor with no site key in the settings renders nothing, and the request then fails.

When the check fails, the screen shows one message for every cause: "We could not confirm you are human. Try again." When the check is unavailable because the server or the vendor is down, it shows the "temporarily unavailable" message instead.

**Built-in check: serve the worker.** `@passflow/core` ships the worker as `@passflow/core/anti-bot-worker.js`, the file `node_modules/@passflow/core/dist/anti-bot-worker.js`. Serve it from the app's own origin and pass its URL as `antiBotWorkerUrl`. For example, copy it into a Vite or Next.js `public/` folder:

```bash
cp node_modules/@passflow/core/dist/anti-bot-worker.js public/anti-bot-worker.js
```

```tsx
<PassflowProvider url={url} appId={appId} antiBotWorkerUrl='/anti-bot-worker.js'>
  <App />
</PassflowProvider>
```

The provider reads `antiBotWorkerUrl` once, when it mounts. Without it, the proof of work runs on the main thread, and the page can stall while it solves. Copy the file again after you upgrade `@passflow/core`.

**Content Security Policy.** A strict CSP must allow the vendor's hosts in `script-src` and `frame-src`. The script hosts come from the SDK; the rest follow each vendor's CSP guide, which also lists any `connect-src` or `style-src` it needs.

| Provider | `script-src` and `frame-src` |
|----------|------------------------------|
| `turnstile` | `https://challenges.cloudflare.com` |
| `hcaptcha` | `https://js.hcaptcha.com`, `https://*.hcaptcha.com` |
| `recaptcha`, `recaptcha_enterprise` | `https://www.google.com/recaptcha/`, `https://www.gstatic.com/recaptcha/` |

The built-in check needs no extra host. A worker served from your own origin needs `'self'` in `worker-src`, or in `script-src`, which it falls back to.

**Your own form.** `AntiBotCheck` and `useAntiBot` are exported for a screen you build yourself. `useAntiBot(appSettings)` returns the props, or `undefined` when the app asks for no check:

```tsx
import { AntiBotCheck, useAntiBot, useAppSettings } from '@passflow/react';

const HumanCheck = () => {
  const { appSettings } = useAppSettings();
  const antiBot = useAntiBot(appSettings);
  return antiBot ? <AntiBotCheck {...antiBot} /> : null;
};
```

Keep it mounted while your form sends its requests. A vendor check gives core its tokens only while it is mounted.

`PassflowProvider` gives each Passflow instance the function that answers core's token requests, and the mounted checks answer through it. Use `useAntiBot` and `AntiBotCheck` for a custom screen. If you call `passflow.setAntiBotTokenProvider()` yourself, your function replaces the provider's for that instance, and it then answers every token request, including the ones from the SDK's own screens.

**A check the server asks for, on any app.** The server's attack protection can answer a sign-in request with a 403 that names a check, also on a `bot_friendly` app. Core sends the request once more with a value for that check:

- `builtin`: core solves it. Every screen that renders `useAntiBot`'s check shows "Checking your browser…" while it does.
- `turnstile`, `hcaptcha`, `recaptcha` or `recaptcha_enterprise`: the screen the user is on draws that vendor's widget with the site key from the 403, and the request goes again with its token. When no screen draws it within 10 seconds, the request fails with the anti-bot message.

A second refusal shows "We could not confirm you are human. Try again." The SDK does the same for the requests it sends itself: the session exchange on the hosted login (its "Continuing…" page draws the check) and the device page's sign-in. Under `prompt=none` the exchange does not run a check that needs a widget; the relying party gets `interaction_required`.

On a hosted login, the page's CSP must allow the vendor's hosts (table above) for every app whose attack protection can ask for that check, not only for `human_only` apps.

**Browser risk providers.** When the app's settings list Fingerprint or Stytch under `attack_protection`, the provider loads that vendor's browser agent from the vendor's CDN, for that app only, and core sends a fresh id with each password sign-in and sign-up (`X-Passflow-Fingerprint-Event`, `X-Passflow-Stytch-Telemetry`). The device page sends them with its sign-in too. An agent that fails or takes longer than 3 seconds is skipped, and the request goes without that id. An app without `attack_protection` loads nothing. The agents start loading as soon as a screen has read the app's settings.

| Provider | Loaded from | `script-src` | `connect-src` | Other |
|----------|-------------|--------------|---------------|-------|
| Fingerprint | `https://fpjscdn.net/v4/<public key>` (an ES module) | `https://fpjscdn.net` | `https://api.fpjs.io`, `https://*.api.fpjs.io` | `worker-src blob:` |
| Stytch | `https://elements.stytch.com/telemetry.js` | `https://elements.stytch.com` | `https://telemetry.stytch.com` | None |

The Stytch hosts were read from its script, not from Stytch's documentation, and can change. The Fingerprint agent is imported at run time with `webpackIgnore` and `@vite-ignore` comments, so your bundler leaves the URL alone.

**WebMCP tools on a `bot_friendly` app.**

WebMCP is a browser draft API that lets an agent in the browser call tools a page registers. The sign-in and sign-up forms look for it at `document.modelContext`, then at `navigator.modelContext`. With neither, they register nothing and work as before.

A form registers only the tools for methods the app has enabled:

| Tool | Read-only | Registered when | What it does |
|------|-----------|-----------------|--------------|
| `list_auth_methods` | Yes | Always | Returns the enabled methods as JSON: password identifiers, passwordless methods, passkey and social providers |
| `get_auth_status` | Yes | Always | Answers "Signed in.", "Not signed in." or that a second factor is pending |
| `sign_in_password` | No | Sign-in form, password on | Signs in with `identifier` and `password` |
| `sign_up_password` | No | Sign-up form, password on | Creates an account with `identifier` and `password`, after the app's password rules |
| `start_passwordless` | No | Email or phone code or link on | Sends a code or a sign-in link to `identifier`. The page does not navigate |
| `complete_passwordless` | No | Email or phone code on | Finishes with `challenge_id` and `code` |
| `start_social` | No | Any social provider on | Opens the `provider` sign-in; the user finishes on the provider's page |
| `open_sign_up` | No | Sign-in form, with its **Sign Up** link | Opens the sign-up form, as the link does, with the same address parameters |
| `open_sign_in` | No | Sign-up form | Opens the sign-in form, as the **Sign In** link does, with the same address parameters |
| `sign_in_passkey` | No | Passkey on | Starts nothing. It tells the agent to ask the user to click the passkey button |

An `identifier` is an email when it looks like one, a phone number when it starts with `+` (E.164), and a username otherwise. Each tool checks its own arguments before it sends anything, answers with a short text, and never throws.

The tools run the form's own handlers, so they send exactly the requests a person filling in the form would send. Each one passes `{ agentTool: true }` to core, and core adds the header `X-Passflow-Agent-Tool: 1`. A second factor, an emailed code or a passkey stays with the user on the page.

The tools exist only while the form is on the screen; after the sign-in the page is your app's own. No other screen registers tools: the device approval, passwordless approval and consent screens never do, and neither does forgot-password.

### React Router

The provider goes around the router and needs nothing from it. No route is for the sign-in, and no route needs a guard:

```tsx
import { PassflowProvider } from '@passflow/react';
import { BrowserRouter, Route, Routes } from 'react-router';

export const App = () => (
  <PassflowProvider url={import.meta.env.VITE_PASSFLOW_URL} appId={import.meta.env.VITE_PASSFLOW_APP_ID}>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/about" element={<About />} />
      </Routes>
    </BrowserRouter>
  </PassflowProvider>
);
```

`createBrowserRouter` with `RouterProvider` works the same way.

### Wouter

```tsx
import { PassflowProvider } from '@passflow/react';
import { Route, Switch } from 'wouter';

export const App = () => (
  <PassflowProvider url={import.meta.env.VITE_PASSFLOW_URL} appId={import.meta.env.VITE_PASSFLOW_APP_ID}>
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/about" component={About} />
    </Switch>
  </PassflowProvider>
);
```

### TanStack Router

```tsx
import { PassflowProvider } from '@passflow/react';
import { createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';

const rootRoute = createRootRoute({ component: Outlet });
const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: Home });
const aboutRoute = createRoute({ getParentRoute: () => rootRoute, path: '/about', component: About });
const router = createRouter({ routeTree: rootRoute.addChildren([homeRoute, aboutRoute]) });

export const App = () => (
  <PassflowProvider url={import.meta.env.VITE_PASSFLOW_URL} appId={import.meta.env.VITE_PASSFLOW_APP_ID}>
    <RouterProvider router={router} />
  </PassflowProvider>
);
```

### Your own sign-in routes

With `signInRequired={false}` an app can give the **standalone form components** (`SignIn`, `SignUp`, …) routes of their own. They move through `PassflowProvider`'s `navigate` and `router` props. `PassflowFlow` does not need them. With React Router:

```tsx
import { ForgotPassword, ForgotPasswordSuccess, PassflowProvider, SignIn, SignUp } from '@passflow/react';
import { BrowserRouter, Route, Routes, useNavigate } from 'react-router';

const PassflowProviderWrapper = ({ children }) => {
  const navigate = useNavigate();

  return (
    <PassflowProvider
      url={import.meta.env.VITE_PASSFLOW_URL}
      appId={import.meta.env.VITE_PASSFLOW_APP_ID}
      signInRequired={false}
      navigate={({ to, search, replace }) => navigate({ pathname: to, search }, { replace })}
      router="react-router"
    >
      {children}
    </PassflowProvider>
  );
};

export const App = () => (
  <BrowserRouter>
    <PassflowProviderWrapper>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/signin" element={<SignIn redirectUrl="/" signUpPath="/signup" />} />
        <Route path="/signup" element={<SignUp redirectUrl="/" signInPath="/signin" />} />
        <Route
          path="/forgot-password"
          element={
            <ForgotPassword
              successResetRedirect="/"
              signInPath="/signin"
              forgotPasswordSuccessPath="/forgot-password/success"
            />
          }
        />
        <Route path="/forgot-password/success" element={<ForgotPasswordSuccess />} />
      </Routes>
    </PassflowProviderWrapper>
  </BrowserRouter>
);
```

For Wouter pass `router="wouter"` and a `navigate` that calls the function of `useLocation()`. For TanStack Router pass `router="tanstack-router"` and register the function of `useNavigate()` with `useNavigation().setNavigate` in the root route.

### Next.js (App Router)

Next.js renders pages on the server, where nobody knows who is signed in. So this example keeps the app's pages public to the provider, with `signInRequired={false}`, and gives the flow a route of its own. Your pages check `useAuth().isSignedIn` themselves.

Three things make the flow work in the App Router:

- **A catch-all route.** The flow moves the address to `/auth/signin`, `/auth/signup`, `/auth/two-factor-verify` and its other paths. Mount it on an optional catch-all, `app/auth/[[...passflow]]/page.tsx`, so a reload of any of them reaches the flow page.
- **Next.js's router.** Pass the flow `location` and `navigate` from `next/navigation`. A change the flow makes to the address on its own does not load another page in Next.js, so leaving the flow, for example after sign-in, needs the router.
- **The provider in a layout.** `app/auth/layout.tsx` stays mounted while the flow moves between its paths, so the provider keeps its state. Give it `twoFactorVerifyPath`, the flow's second-factor path under the prefix. Without it, a sign-in that comes back owing a second factor can go to `/two-factor-verify` instead of `/auth/two-factor-verify`, because the flow behind the page's Suspense boundary has not told the provider its path yet.

The package is client code and says so (`'use client'`), so a server component, such as this layout, can import from it directly.

```tsx
// app/auth/layout.tsx
import { PassflowProvider } from '@passflow/react';
import '@passflow/react/dist/style.css';
import type { ReactNode } from 'react';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <PassflowProvider
      url={process.env.NEXT_PUBLIC_PASSFLOW_URL}
      appId={process.env.NEXT_PUBLIC_PASSFLOW_APP_ID}
      signInRequired={false}
      twoFactorVerifyPath="/auth/two-factor-verify"
    >
      {children}
    </PassflowProvider>
  );
}
```

The flow page is a client component: it reads Next.js's router and hands the flow a function.

```tsx
// app/auth/[[...passflow]]/page.tsx
'use client';

import { PassflowFlow } from '@passflow/react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

function Flow() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  return (
    <PassflowFlow
      pathPrefix="/auth"
      redirectUrl="/dashboard"
      location={{ pathname, search: searchParams.toString() }}
      navigate={(to, { replace }) => {
        const href = `${to.pathname}${to.search}${to.hash ?? ''}`;
        if (replace) router.replace(href);
        else router.push(href);
      }}
    />
  );
}

// useSearchParams needs a Suspense boundary in a prerendered page.
export default function PassflowPage() {
  return (
    <Suspense>
      <Flow />
    </Suspense>
  );
}
```

**The flow at the root.** Next.js does not allow `app/[[...passflow]]/page.tsx` beside `app/page.tsx`. Put the provider around `children` in `app/layout.tsx`, render the flow from both `app/page.tsx` and a required catch-all, `app/[...passflow]/page.tsx`, and pass `pathPrefix=""` and `twoFactorVerifyPath="/two-factor-verify"`. Next.js's own routes, such as `/dashboard`, still win over the catch-all. Any other unknown path reaches the flow, which moves it to `/signin`, instead of a 404.

The URL and the session exist only in the browser. So the server renders the flow's screens as nothing, and the browser shows them right after hydration.

## Props

### PassflowProvider

| Prop | Type | Description |
|------|------|-------------|
| url | string | Passflow server URL |
| appId | string | Application ID |
| createTenantForNewUser | boolean | Whether to create a tenant for new users |
| signInRequired | boolean | Asks for the sign-in in place of the children while nobody is signed in (optional, default true). See [Sign-in required](#sign-in-required) |
| screens | PassflowScreens | Overrides, flow by flow, where the server has the app's sign-in screens (optional, default none: the server's setting). With `signInRequired={false}` a list is the whole list, and `{}` takes the server's setting. See [Screens](#screens) |
| theme | PassflowTheme | Colours, corners, and your own button and text field (optional). See [Theme](#theme) |
| redirectUrl | string | The page of the app where a sign-in outside it comes back, and where a user who asked for no page ends (optional, default `/`, or the app's `base_url` on the server with a slash). Its full address must be one of the app's redirect URLs |
| pathPrefix | string | What the addresses of the sign-in start with, such as `/auth` for `/auth/signin` (optional, default none) |
| relyingPartyId | string | The domain passkeys belong to (optional, default the page's host name) |
| scopes | string[] | The scopes to ask for (optional). Unset, the server's scopes, else core's `DEFAULT_SCOPES`. See [Scopes](#scopes) |
| router | "default" \| "react-router" \| "wouter" \| "tanstack-router" | Router being used (optional) (default is native window navigation) |
| navigate | (options: NavigateOptions) => void | Navigation function (optional) (default is native window navigation) |
| antiBotWorkerUrl | string | Same-origin URL of `@passflow/core/anti-bot-worker.js`, for the built-in human check (optional). See [Bot mode and WebMCP tools](#bot-mode-and-webmcp-tools) |
| deviceKey | boolean | Device-key proofs at sign-in and refresh, done by `@passflow/core` (optional, default false). Read once, at mount. Needed for [Sign-in approvals (push)](#sign-in-approvals-push) |
| hostedSession | boolean | Only for the login page that the Passflow server itself serves (optional, default false). The session is an HttpOnly cookie and the page holds no tokens. Read once, at mount. See [Hosted login page](#hosted-login-page) |
| federatedSignInMode | "native" \| "redirect" \| "native-then-redirect" | What a click on the Google button does (optional, default "native"). Read once, at mount. See [Google sign-in with the browser's account picker](#google-sign-in-with-the-browsers-account-picker) |
| googleNative | boolean | Deprecated, use `federatedSignInMode`, which wins when both are given. `false` means "redirect". Read once, at mount |

## Form Components

### SignIn

Component for user authentication.

| Prop | Type | Description | Default |
|------|------|-------------|---------|
| redirectUrl | string | URL to redirect after successful sign in (optional) | The app's default on the server |
| signUpPath | string | Path to sign up page (optional) | /signup |
| forgotPasswordPath | string | Path to forgot password page (optional) | /forgot-password |
| accountRecoveryPath | string \| null | Path to the [account recovery](#accountrecovery) page (optional). The link "I have trouble signing in" shows only when the app's settings on the server offer a way to recover. `null`: no link | /recovery |
| verifyMagicLinkPath | string | Path to verify magic link page (optional) | /verify-challenge-magic-link |
| verifyOTPPath | string | Path to verify OTP page (optional) | /verify-challenge-otp |
| federatedDisplayMode | "modal" \| "redirect" | Display mode for federated authentication (optional) | "modal" |

### SignUp

Component for user registration.

| Prop | Type | Description | Default |
|------|------|-------------|---------|
| redirectUrl | string | URL to redirect after successful sign up (optional) | The app's default on the server |
| signInPath | string | Path to sign in page (optional) | /signin |
| verifyMagicLinkPath | string | Path to verify magic link page (optional) | /verify-challenge-magic-link |
| verifyOTPPath | string | Path to verify OTP page (optional) | /verify-challenge-otp |
| federatedDisplayMode | "modal" \| "redirect" | Display mode for federated authentication (optional) | "modal" |

### ForgotPassword

Component for password recovery initiation.

| Prop | Type | Description | Default |
|------|------|-------------|---------|
| successResetRedirect | string | URL to redirect after successful password reset (optional) | `redirectUrl`, else the app's default on the server |
| signInPath | string | Path to sign in page (optional) | /signin |
| forgotPasswordSuccessPath | string | Path to success page after initiating password reset (optional) | /forgot-password/success |

### ForgotPasswordSuccess

Component for password recovery success. 

No props required.

### ResetPassword

Component for setting a new password.

The server's answer decides what comes next. When the server only confirms the new password, nobody is signed in: the page says "Your password is changed", and **Log in** always shows the login form, also after a reload. After that login the user goes to the address of the reset link, when it happens on the same open page: the address is only in the page's memory. That also holds for a reset and a login on the hosted page, when its address names no other page to end at. After a reload, or when only the login is on the hosted page, the user goes to your default address. When the answer holds a login, the page finishes it, with the emailed code or the second factor it still needs. A sign-up that started from an emailed link ends this way. When a sign-in hook refuses the login that follows the reset, the page also says "Your password is changed", and that the person can't log in right now. The next login then goes to your default address.

| Prop | Type | Description | Default |
|------|------|-------------|---------|
| redirectUrl | string | URL to redirect after successful password reset (optional) | The app's default on the server |

### VerifyChallengeMagicLink

Component for verifying magic link authentication.

No props required.

### VerifyChallengeOTP

Component for OTP verification.

| Prop | Type | Description | Default |
|------|------|-------------|---------|
| redirectUrl | string | URL to redirect after successful verification (optional) | The app's default on the server |
| numInputs | number | Number of OTP input fields (optional) | 6 |
| shouldAutoFocus | boolean | Whether to autofocus the first input (optional) | true |
| signInPath | string | Where the button with the email or phone leads when no form of the flow opened this screen (optional). Otherwise it goes back to that form | signUpPath |
| signUpPath | string | Used when there is no signInPath | Required |

### InvitationJoin

Component for accepting invitations and joining organizations.

| Prop | Type | Description | Default |
|------|------|-------------|---------|
| redirectUrl | string | URL to redirect after successful join (optional) | The app's default on the server |
| signInPath | string | Path to sign in page (optional) | /signin |

### AccountRecovery

For a person who cannot log in. They prove who they are, set up one new passkey or password, and go to the login page. Their old passkeys, security keys and password, and logins with Google or another provider, stop working. Codes and links to a verified email or phone go on working where the app offers them. A recovery logs nobody in.

Since 0.74.0, with `@passflow/core` 0.63.0 or later and a Passflow server that has account recovery. With `screens` or `PassflowFlow` there is nothing to add: the page is at `/recovery`. On a route of your own:

```tsx
import { AccountRecovery } from '@passflow/react';

<Route path="/recovery" element={<AccountRecovery signInPath="/signin" />} />
```

| Prop | Type | Description | Default |
|------|------|-------------|---------|
| relyingPartyId | string | The domain the new passkey belongs to (optional) | The page's host name |
| signInPath | string | Path to sign in page (optional) | /signin |

- **The ways to prove it** come from `recovery.methods` in the app's settings: an emailed code (`email_code`), a saved recovery code (`recovery_code`) and a request to the administrator (`admin_request`). The sign-in form links to the page only when there is at least one.
- **A token from an administrator** works always, also when the app offers no way. The administrator's link opens the page with `#recovery_token=…&user_id=…`. The page takes both out of the address at once and sends nothing before the person presses **Continue**.
- **A second factor** of the account is asked for too. A passkey or a security key does not count here.
- **The person has 10 minutes** after the first proof. A reload starts again.
- **Log in** always shows the login form, also after a reload and with another session still in the browser.
- **The login request** in the address stays, so the login after the recovery ends where the person wanted to go. The live session of another person does not finish it. When the address of your recovery page does not end in `/recovery`, or that of your password reset page in `/password/reset`, name it as `route` in [`screens`](#screens) too, not only on the server.
- **Your app has its own login form and people recover on the hosted login page:** a passkey made there works on your form only when its `relyingPartyId` is your form's host or a parent domain of it. Otherwise the hosted page offers only a password. Where no password can be set, it offers the passkey, says that another login page may not accept it, and **Log in** opens the hosted page's own form. To offer a passkey for your form, give your app its own `/recovery` page, or use one `relyingPartyId` for both domains.
- On a `human_only` app the [human check](#bot-mode-and-webmcp-tools) covers the emailed code and the request to the administrator.

`AccountRecoveryForm` is the same without the error page around it. For a page of your own design, use [useAccountRecovery](#useaccountrecovery).

## Hooks

### useAuth
Hook for authentication management. Provides methods for checking authentication status, obtaining tokens, and logging out.

```typescript
const { isSignedIn, isAuthenticated, getTokens, logout, isLoading } = useAuth();
```

**Returns:**

| Property | Type | Description |
|----------|------|-------------|
| isSignedIn | `boolean` | Whether a user is signed in. Updates after a sign-in or sign-up, after a token refresh, when a stored session is confirmed again, after a successful `logout()` or `useLogout().fetch()`, and when the session expires, so the component re-renders with the new value |
| isAuthenticated | `() => boolean` | Checks the session at the moment you call it |
| isSessionExpired | `boolean` | `true` after the session has ended on its own, until the next sign-in or until the session is restored |
| getTokens | `(doRefresh: boolean) => Promise<{ tokens: Tokens \| undefined; parsedTokens: ParsedTokens \| undefined; }>` | Function to get authentication tokens. In a [cookie app](#cookie-apps) they hold the ID token only |
| logout | `(options?: LogOutOptions) => Promise<void>` | Signs the user out; resolves once the sign-out finishes. Rejects when it fails, and the user is then still signed in. See [Signing out after a hosted sign-in](#signing-out-after-a-hosted-sign-in) |
| isLoading | `boolean` | Loading state indicator |
| isSessionLoading | `boolean` | With `hostedSession`: the page's session is being read, so `isSignedIn` is not known yet. Otherwise always `false` |
| sessionError | `PassflowError \| undefined` | With `hostedSession`: why the session could not be read. It does not mean signed out |
| retrySession | `() => void` | With `hostedSession`: reads the session again. Otherwise does nothing |

The last three are for the [hosted login page](#hosted-login-page).

Render on `isSignedIn`, in an app with `signInRequired={false}`:

```tsx
const AccountMenu = () => {
  const { isSignedIn, logout } = useAuth();
  if (!isSignedIn) return <a href='/web/signin'>Sign in</a>;
  return <button onClick={() => void logout()}>Sign out</button>;
};
```

#### Signing out after a hosted sign-in

When the user signed in through the hosted login (`authRedirect()`), `logout()` also ends the hosted login's own session: once the app is signed out, the browser leaves the page for the hosted login's sign-out and comes back to `postLogoutRedirectUri`. The same happens after a sign-in in your app that [went through the server](#screens). A session from your app's form alone ends without leaving the page. If a hosted sign-in came before it in the same tab, `logout()` still leaves the page, to end the hosted login's session too. Cookie apps do not do this. To land on another page, pass `postLogoutRedirectUri`; do not set the address yourself. `logout()` waits while the page leaves (at most 10 seconds). After a sign-out, the next sign-in in that tab asks for the credentials again when the provider, `LoginButton` or `startHostedSignIn` starts it, unless you pass `maxAge`. Until then the tab keeps the `sessionStorage` key `passflow_signed_out_<app id>`.

```tsx
const { logout } = useAuth();

// Must match one of the app's registered redirect URLs. Default: the address the hosted sign-in landed on, the app root
// when the SDK started it.
await logout({ postLogoutRedirectUri: 'https://app.example.com/signed-out' });
```

`useLogout().fetch` takes the same options. `LogOutOptions` is exported from `@passflow/react`.

### useUser
Hook for the signed-in user's id, email and phone, read from the tokens. It re-renders on sign-in, sign-up, token refresh, a restored session, sign-out, session expiry, and when the access token expires with no refresh token.

```typescript
const { id, email, phone } = useUser();
```

`id` is the ID token's `sub`, else the access token's. `email` and `phone` come from the ID token only (`email`, `phone_number`): the access token carries no profile data. So they need `openid`, and `phone` needs a scope that carries `phone_number`, which core's default scopes do not request.

**Returns:**

| Property | Type | Description |
|----------|------|-------------|
| id | `string \| undefined` | The user id (`sub`) |
| email | `string \| undefined` | The user's email |
| phone | `string \| undefined` | The user's phone number |

Every field is `undefined` when no one is signed in.

```tsx
const AccountMenu = () => {
  const { isSignedIn, logout } = useAuth();
  const { email } = useUser();
  if (!isSignedIn) return null;
  return <button onClick={() => void logout()}>Sign out {email}</button>;
};
```

### useMembership
Hook for the signed-in user's tenants, from `passflow.getMembership()`: the ID token's `tenants` claim, else the access token's.

```typescript
const membership = useMembership();
const tenantNames = membership?.tenants.map((t) => t.tenant.name) ?? [];
```

**Returns:** `UserMembership | undefined` (`{ raw, tenants: [{ tenant, roles, groups }] }`, exported from `@passflow/react`). `undefined` when no one is signed in, before hydration, or when neither token carries a `tenants` claim (the scopes ask for no tenant, or the user is in no tenant). `tenant:<id>` asks for that one tenant's membership; `tenant:all` asks for every tenant the user is in. Request only the tenants the app needs.

It re-renders on sign-in, sign-up, token refresh, a restored session, sign-out, session expiry, when the access token expires with no refresh token, and after a join through `useJoinInvite` resolves. Use it for display: the server authorizes every tenant call.

### usePassflow
Hook for accessing the Passflow SDK instance. Must be used within PassflowProvider.

```typescript
const passflow = usePassflow();
```

**Returns:**

| Type | Description |
|------|-------------|
| `Passflow` | Passflow SDK instance |

### usePassflowStore
Hook for synchronizing state with Passflow SDK. Allows subscribing to token changes.

```typescript
const tokens = usePassflowStore([PassflowEvent.SignIn, ...]);
```

| Parameter | Type | Description |
|-----------|------|-------------|
| events | `PassflowEvent[]` (optional) | Events to subscribe to |

**Returns:**

| Type | Description |
|------|-------------|
| `Tokens \| undefined` | Current tokens state. In a [cookie app](#cookie-apps) the ID token only |

### useSignIn
Hook for implementing sign-in functionality. Supports password, passkey, and passwordless authentication.

```typescript
const { fetch, isLoading, isError, error } = useSignIn();

const outcome = await fetch({ email, password }, 'password');
if (outcome === 'two-factor-required') navigate('/2fa');
else if (outcome === 'signed-in') navigate('/');
```

**Options:**

| Option | Type | Description |
|--------|------|-------------|
| onPasswordChangeRequired | `(notice: string) => void` (optional) | Called when the server refuses the sign-in until the user changes their password. `fetch` resolves `false` and `error` stays empty; send the user to your password reset. `notice` is the server's message for the user. Without this option, that message becomes the form `error`. |
| onEmailSharedUnverified | `(options?: PassflowAuthOptions) => boolean \| string` (optional) | Called when several accounts share the email and none has confirmed it. Return `true` when you sent the email link, which confirms it, or a text to show as the form `error`. Without this option, or on `false`, the server's message shows. |

```typescript
const { fetch } = useSignIn({
  onPasswordChangeRequired: () => navigate('/forgot-password?default_method=email_or_username&reason=password_change_required'),
});
```

The bundled `SignIn` form does this for you: it opens `ForgotPassword` with the identifier filled in and a fixed notice. `ForgotPassword` shows that notice only for `reason=password_change_required` and never displays text from the URL.

**Returns:**

| Property | Type | Description |
|----------|------|-------------|
| fetch | `(payload: PassflowPasskeyAuthenticateStartPayload \| PassflowSecurityKeyAuthenticateStartPayload \| PassflowSignInPayload \| PassflowPasswordlessSignInPayload, type: 'passkey' \| 'security-key' \| 'password' \| 'passwordless', options?: PassflowAuthOptions) => Promise<false \| SignInOutcome \| PassflowPasswordlessResponse>` | Sign in function. `options` goes to core as the request's last argument. A passkey or security-key answer that asks for an emailed code enters the emailed-code step, without Resend |
| isLoading | `boolean` | Loading state |
| isError | `boolean` | Error state |
| error | `string` | Error message |
| readError | `() => AuthUiError \| null` | The error the latest `fetch` set; `null` after a success or `reset()`. Readable right after `await fetch()`, before the next render |

`fetch` resolves one of:

| Value | Meaning |
|-------|---------|
| `'signed-in'` | A password or passkey sign-in finished; the session is ready. |
| `'two-factor-required'` | The credentials were accepted but a second factor is still owed. There is no session yet; send the user to your 2FA screen. |
| `PassflowPasswordlessResponse` | The server's answer to a passwordless request. |
| `false` | The request failed (see `error`), was superseded, entered the emailed-code step, or was handed to `onPasswordChangeRequired`. |

Both outcome strings are truthy, so `if (await fetch(...))` also passes for `'two-factor-required'`, when there is no session yet. Check for `'two-factor-required'` before treating the user as signed in. Code that compared the result with `=== true` must check the outcome instead.

### useSignUp
Hook for implementing registration functionality. Supports password, passkey, and passwordless registration.

```typescript
const { fetch, isLoading, isError, error } = useSignUp();
```

**Returns:**

| Property | Type | Description |
|----------|------|-------------|
| fetch | `(payload: PassflowPasskeyRegisterStartPayload \| PassflowSecurityKeyRegisterStartPayload \| PassflowSignUpPayload \| PassflowPasswordlessSignInPayload, type: 'passkey' \| 'security-key' \| 'password' \| 'passwordless', options?: PassflowAuthOptions) => Promise<false \| SignInOutcome \| PassflowPasswordlessResponse>` | Sign up function. `options` goes to core as the request's last argument |
| isLoading | `boolean` | Loading state |
| isError | `boolean` | Error state |
| error | `string` | Error message |
| readError | `() => AuthUiError \| null` | The error the latest `fetch` set; `null` after a success or `reset()`. Readable right after `await fetch()`, before the next render |

`fetch` resolves the same outcomes as `useSignIn().fetch`.

### useNavigation
Hook for navigation between pages. Supports various routers (react-router, wouter, tanstack-router).

```typescript
const { navigate, setNavigate } = useNavigation();
```

**Returns:**

| Property | Type | Description |
|----------|------|-------------|
| navigate | `NavigateFunction` | Navigation function |
| setNavigate | `(newNavigate: NavigateFunction \| null) => void` | Function to update navigation handler |

### useProvider
Hook for working with federated authentication providers (OAuth) and SSO connections.

```typescript
const { federatedWithPopup, federatedWithRedirect, ssoWithRedirect } = useProvider(redirectUrl);
```

| Parameter | Type | Description |
|-----------|------|-------------|
| redirectUrl | `string` | URL to redirect after authentication |

**Returns:**

| Property | Type | Description |
|----------|------|-------------|
| federatedWithPopup | `(provider: Providers, inviteToken?: string, options?: PassflowAuthOptions) => void` | Popup authentication function |
| federatedWithRedirect | `(provider: Providers, inviteToken?: string, options?: PassflowAuthOptions) => void` | Redirect authentication function |
| ssoWithRedirect | `(connectionId: string, start?: { inviteToken?: string; options?: PassflowAuthOptions; redirectUrl?: string; loginHint?: string }) => void` | Starts one [SSO connection](#single-sign-on-sso) as a redirect. `loginHint` is the email address the provider can fill in. There is no popup |

### useGoogleNative
Hook for Google sign-in through the browser's account picker in a custom form. It falls back to the Google redirect on its own after a click. See [Google sign-in with the browser's account picker](#google-sign-in-with-the-browsers-account-picker).

```typescript
const { available, autoAvailable, pending, isPending, signIn, autoSignIn, cancelAuto } = useGoogleNative(redirectUrl, createTenant);
```

| Parameter | Type | Description |
|-----------|------|-------------|
| redirectUrl | `string` | URL to redirect after authentication (optional) |
| createTenant | `boolean` | Whether to create a tenant for a new user (optional) |

**Returns:**

| Property | Type | Description |
|----------|------|-------------|
| available | `boolean` | The picker can be used here. When false, `signIn` redirects. With `federatedSignInMode='native-then-redirect'` it stays true after a click's picker gave no token, though later clicks redirect |
| autoAvailable | `boolean` | A page-open attempt may start now. Gate `autoSignIn` effects on it, not on `available` |
| pending | `boolean` | Google has answered and the sign-in is completing; disable the form |
| isPending | `() => boolean` | The same, read at call time; start no other sign-in while it is true |
| signIn | `(inviteToken?: string, options?: PassflowAuthOptions) => Promise<GoogleNativeResult>` | Click path: picker, or the redirect |
| autoSignIn | `(signal: AbortSignal) => Promise<GoogleNativeResult>` | Page-open path; never redirects |
| cancelAuto | `() => void` | Cancels a page-open attempt that has no answer from Google yet |

`GoogleNativeResult` is `signed-in`, `two-factor-required`, `email-code-required`, `failed` (with the error to show), `fallback` (the redirect has started), `dismissed` (the picker gave no token; the next click opens it again, or redirects with `federatedSignInMode='native-then-redirect'`) or `none`.

### useResetPassword
Hook for resetting user password.

```typescript
const { fetch, isLoading, isError, error, isPasswordChanged, isPasswordSaved, isSignInFromApp, isSignInRefused } = useResetPassword();
```

**Returns:**

| Property | Type | Description |
|----------|------|-------------|
| fetch | `(newPassword: string) => Promise<boolean>` | Password reset function |
| isLoading | `boolean` | Loading state |
| isError | `boolean` | Error state |
| error | `string` | Error message |
| isPasswordChanged | `boolean` | The password was changed and nobody is signed in |
| isPasswordSaved | `boolean` | The password was saved, but the user is not signed in |
| isSignInFromApp | `boolean` | With `isPasswordSaved`: the user signs in from the app they came from, so show no link to your sign-in page |
| isSignInRefused | `boolean` | With `isPasswordSaved`: a sign-in hook refused the login after the reset, and `error` says that the person can't log in right now |

`fetch` resolves `true` only when there is a session. When `isPasswordChanged` is true, it resolved `false` and there is no error: show your login page.

When `isPasswordSaved` is true, `fetch` resolved `false` and `error` says what to do next, for example go back to the service and sign in with the new password. Show that text and do not ask for the password again.

### useUserPasskeys
Hook for managing user passkeys (create, edit, delete).

```typescript
const { data, createUserPasskey, editUserPasskey, deleteUserPasskey } = useUserPasskeys();
```

**Returns:**

| Property | Type | Description |
|----------|------|-------------|
| data | `PassflowUserPasskey[]` | List of user passkeys |
| createUserPasskey | `(relyingPartyId?: string) => Promise<void>` | Adds a passkey, then reads the list again |
| editUserPasskey | `(newName: string, passkeyId: string) => Promise<void>` | Renames a passkey, then reads the list again |
| deleteUserPasskey | `(passkeyId: string) => Promise<void>` | Removes a passkey, then reads the list again |
| isLoading | `boolean` | The list is being read for the first time |
| isBusy | `boolean` | An add, rename or remove is in flight; the list stays |
| isError | `boolean` | The last read or action failed; a failed action keeps the list |
| failedAction | `'list' \| 'add' \| 'rename' \| 'remove' \| null` | Which read or action failed |
| errorMessage | `string` | The error's own message |

### useUserSecurityKeys
The same for security keys: WebAuthn credentials the user picks after typing an email, phone or username. Adding one needs the app's `security_keys` setting to be `second_factor` or `sign_in`.

```typescript
const { data, createUserSecurityKey, editUserSecurityKey, deleteUserSecurityKey } = useUserSecurityKeys();
```

It returns the members of `useUserPasskeys`, with `createUserSecurityKey`, `editUserSecurityKey` and `deleteUserSecurityKey` in place of the passkey calls.

`Passkey` renders both lists for a signed-in user: passkeys, and security keys unless the setting is `off`. It takes `relyingPartyId` (default: the page's host name).

```tsx
<Passkey relyingPartyId='example.com' />
```

When the app takes recovery codes for [account recovery](#accountrecovery), `Passkey` has a section for them:

- **Get recovery codes** shows when the person has a passkey and no codes left. The same page opens by itself after a person adds their first passkey. **Show my codes** makes the codes and shows them once. **Not now** goes back to the list.
- **Replace recovery codes** shows when some are left, with their number, also without a passkey. A press reads the number again. The next page says that the old codes stop working at once. **Replace my codes** makes the new ones.

New codes need a login of the last 10 minutes with a second factor or a passkey. Otherwise the [step-up](#step-up) asks for it. On a page with no refresh token that is a new login: the page says so before, and after the login the same page opens and the person presses the button again. That login is on the hosted page, unless the app's settings on the server name your own sign-in screen. On the hosted page a passkey of your app's own domain does not work. An app with PKCE off avoids it with `offline` in its [scopes](#scopes).

There is no section when the number of codes cannot be read, or when the person has an authenticator app: their codes are replaced with a code from that app.

An app with a client secret and no refresh token cannot open the new login. When one must come first, the section has no button and tells a person with a passkey to log out and log in again with it. Without a passkey there is no section. With `upgrade.onSignInRequired` your app opens the login, so the button stays.

`useUserPasskeys` has no such section.

### useAppSettings
Hook for retrieving application settings and password policies.

```typescript
const { appSettings, passwordPolicy } = useAppSettings();
```

**Returns:**

| Property | Type | Description |
|----------|------|-------------|
| appSettings | `AppSettings \| null` | Application settings |
| passwordPolicy | `PassflowPasswordPolicySettings \| null` | Password policy settings |
| isLoading | `boolean` | Loading state |
| isError | `boolean` | Error state |
| error | `string` | Error message |
| scopes | `string[] \| undefined` | The sign-in scopes. `undefined` when neither the app nor the server set scopes; core then uses its defaults. Use `scopes ?? []` where an array is needed |

### useAuthCloudRedirect
Hook for redirecting to Passflow Cloud. The page shows nothing when the redirect cannot start. The failure is reported only as core's `Error` event, with operation `auth-redirect`, and a setup error also in the console. It does not work in a [cookie app](#cookie-apps) yet.

```typescript
const redirect = useAuthCloudRedirect(cloudPassflowUrl);
```

| Parameter | Type | Description |
|-----------|------|-------------|
| cloudPassflowUrl | `string` | Passflow Cloud URL. It must be the provider's `url`: core refuses another one |

**Returns:**

| Type | Description |
|------|-------------|
| `() => void` | Redirect function |

### useForgotPassword
Hook for initiating the password recovery process.

```typescript
const { fetch, isLoading, isError, error } = useForgotPassword();
```

**Returns:**

| Property | Type | Description |
|----------|------|-------------|
| fetch | `(payload: PassflowSendPasswordResetEmailPayload) => Promise<boolean>` | Password recovery function |
| isLoading | `boolean` | Loading state |
| isError | `boolean` | Error state |
| error | `string` | Error message |

### useAccountRecovery
Hook for the steps of an [account recovery](#accountrecovery). It logs nobody in: at the end, show your login page.

```typescript
const { phase, busy, error, identify, chooseProof, submitProof, createPasskey, setPassword, cancel } = useAccountRecovery();
```

| Option | Type | Description |
|--------|------|-------------|
| relyingPartyId | `string` | The domain the new passkey belongs to (optional, default the page's host name) |
| link | `{ token: string; userId?: string }` | What the administrator's link brought (optional). Read once, at mount. Your page takes it out of the address |

`phase.kind` says what to show:

| Kind | Show | Go on with |
|------|------|------------|
| `who` | A field for the email, phone or username | `identify({ email })`. It sends nothing, except after `askAdmin()`: then it sends the request to the administrator |
| `how` | The ways in the app's `recovery.methods`, and the administrator's token | `chooseProof(proof)` |
| `email-code` | A field for `codeLength` digits, and `minutes` | `submitProof(code)`, `resendEmailCode()` |
| `recovery-code`, `token` | A field. `token` has the one of the link | `submitProof(code)` |
| `asked` | The administrator was asked | |
| `second-factor` | The list `factors` | `chooseFactor(factor)` |
| `second-factor-code` | A field. `sent` says where a code went | `submitFactor(code)`, `resendFactorCode()` |
| `admin-only` | Only an administrator can help. `reason` is `no-factor` or `no-login` | `askAdmin()` |
| `set-up` | The new logins in `methods`, and `minutes` | `createPasskey()`, `openPassword()` |
| `password` | A field for the new password | `setPassword(password)` |
| `done` | The `result`: what was set up and what was removed | Your login page |
| `ended` | The recovery has ended. With `finishUnknown` the new login may be saved, because its request got no answer: ask the person to try it first | `startAgain()` |
| `incomplete` | The new login is saved, but an old one may still work | Your login page |

**Also returned:**

| Property | Type | Description |
|----------|------|-------------|
| who | `AccountRecoveryWho \| null` | Whose login is recovered |
| newLogin | `'passkey' \| 'password' \| null` | The new login that is saved, or may be because its request got no answer |
| busy | `'check' \| 'send' \| 'passkey' \| null` | The call in flight. A second call does nothing until it ends. Offer no way out of `set-up` and `password` meanwhile: the new login may be saved |
| error | `string \| null` | The text to show. The step stays |
| back | `() => void` | Goes one step back, where there is one |
| startAgain | `() => void` | Forgets the recovery and shows the first step |
| cancel | `() => void` | Forgets the recovery and keeps the step. Call it before you leave the page. An unmount does the same |

### useJoinInvite
Hook for accepting organization invitations.

```typescript
const { fetch, isLoading, isError, error } = useJoinInvite();
const emailCode = useEmailCodeStep();

const answer = await fetch(invitationToken);
if (!answer) return; // the join failed; `error` says why
// An account whose address the server has not verified gets an emailed code first.
if (emailCode.enter(answer)) return; // ask for the code, then call emailCode.verify(code)
// The join is finished and the user is signed in to the tenant.
```

When the join resolves, every mounted `useMembership()` under the same provider reads the membership again (core emits no event for a join).

**Returns:**

| Property | Type | Description |
|----------|------|-------------|
| fetch | `(token: string) => Promise<PassflowAuthorizationResponse \| null>` | Joins the tenant. Resolves the join's answer: the auth response, or an emailed-code step to finish with `useEmailCodeStep`. Resolves `null` on a failure, shown in `error` |
| isLoading | `boolean` | Loading state |
| isError | `boolean` | Error state |
| error | `string` | Error message |

### useLogout
Hook for logging out of the system.

```typescript
const { fetch, isLoading, isError, error } = useLogout();
```

**Returns:**

| Property | Type | Description |
|----------|------|-------------|
| fetch | `(options?: LogOutOptions) => Promise<boolean>` | Signs the user out, with the same `postLogoutRedirectUri` option as `useAuth().logout`. It waits while the page leaves for the server's sign-out (at most 10 seconds). Resolves `false` when the sign-out failed; the user is then still signed in |
| isLoading | `boolean` | Loading state |
| isError | `boolean` | Error state. The next `fetch` clears it |
| error | `string` | Error message. The next `fetch` clears it |

### usePasswordlessComplete
Hook for completing passwordless authentication.

```typescript
const { fetch, isLoading, isError, error } = usePasswordlessComplete();
```

**Returns:**

| Property | Type | Description |
|----------|------|-------------|
| fetch | `(payload: PassflowPasswordlessSignInCompletePayload, options?: PassflowAuthOptions) => Promise<PassflowValidationResponse \| null>` | Complete passwordless auth function |
| isLoading | `boolean` | Loading state |
| isError | `boolean` | Error state |
| error | `string` | Error message |
| readError | `() => string` | The same text as `error` (`''` when none), readable right after `await fetch()` |

### useSessionExpired
Hook for reacting to the end of a session, for example to redirect to your login page.

```typescript
const passflow = usePassflow();
const { isSessionExpired, expiredReason, resetSessionExpired } = useSessionExpired({
  // Not at once: another user may have signed in in another tab, and this tab then continues as that user.
  onSessionExpired: () =>
    setTimeout(() => {
      if (!passflow.isAuthenticated()) navigate('/signin');
    }, 1000),
});
```

When another user signs in in another tab, `onSessionExpired` is called with the reason `'identity_changed'`. If your app gets its tokens in the page, `SignIn` for that user follows at once, so a redirect straight from `onSessionExpired` would send a signed-in user to the login page. In a cookie app no `SignIn` follows, and the user has to sign in.

`SessionExpired` fires only when the session has really ended: the server refused the refresh token, or the last auth strike (`'refresh_failed'`), no successor token pair in time (`'successor_timeout'`, only without Web Locks or with `refreshCoordination: 'none'`), or another user's tokens in storage (`'identity_changed'`). A transient refresh failure (network error, 5xx) keeps the session and shows up as `RefreshFailing` / `RefreshRecovered` instead; use [useRefreshStatus](#userefreshstatus) for that. The state resets on `SignIn`, `Register` and `SessionRestored`, and on a `Refresh` that finds the user signed in, which is how a sign-in in another tab can arrive.

| Parameter | Type | Description |
|-----------|------|-------------|
| onSessionExpired | `(reason: SessionExpiredReason) => void` (optional) | Called when the session ends |

**Returns:**

| Property | Type | Description |
|----------|------|-------------|
| isSessionExpired | `boolean` | True once the session has ended |
| expiredReason | `SessionExpiredReason \| null` | Why it ended (`SessionExpiredReason` is exported from `@passflow/core`) |
| resetSessionExpired | `() => void` | Clears the expired state |

### useRefreshStatus
Hook for showing a "connection trouble" notice while token refresh is failing transiently. The session is kept during the episode; show the notice on `RefreshFailing` and hide it on `RefreshRecovered`.

```typescript
const { isFailing, since, nextRetryAt } = useRefreshStatus();
```

Set by `RefreshFailing`. Cleared by `RefreshRecovered`, `SessionExpired`, `SignOut`, `SignIn` and `Register`. The episode is known only from events, so a component that mounts after `RefreshFailing` starts idle: call the hook in a component that lives as long as the app, near `PassflowProvider`.

**Returns:**

| Property | Type | Description |
|----------|------|-------------|
| isFailing | `boolean` | True inside a transient-failure episode |
| since | `number \| null` | Epoch ms of the episode's first failure |
| nextRetryAt | `number \| null` | Epoch ms of the pending retry, when known |
