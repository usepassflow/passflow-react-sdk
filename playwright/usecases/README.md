# Use cases

Every sign-in flow Passflow ships, one Playwright test per variation. Each entry says what the flow is, which settings turn
it on and where the docs describe it, and walks through it with a screenshot per step.

**The rule:** a change to a sign-in flow (`src/components/flow/**`, `src/components/form/**`, a new app setting, a new
hosted page) updates its use case in the same PR.

## Browse

Once, and again after a Playwright update, install its browser: `pnpm exec playwright install chromium`.

```sh
pnpm usecases                        # Playwright UI mode
pnpm usecases:run                    # every flow, no UI
pnpm usecases:run '\d-<id>\.usecase'  # one flow; without the ending, every path that contains the text
pnpm usecases:docs                   # checks every docs link on the live site
```

In UI mode, pick a flow and press Run. The Annotations tab has the description, docs link and config. The Attachments tab
has `config.json`, one screenshot per step and `served-app-settings.json`. Filter by tag, such as `@passkey` or `@hosted`.

The list runs from the main flows to the additional ones, then enterprise SSO, then experimental features. The numbers in
the folder and file names set that order.

The servers use port 5173, so only one run at a time per machine. Hosted entries show the SDK at this commit; the hosted
login ships it with its next SDK update.

## Videos

```sh
pnpm usecases:video --no-voice       # films every flow into playwright/videos, in Docker or podman
```

The address bar in the videos is drawn: it shows the address of the real page without its secret values.

## Add a flow

Copy the nearest entry to `playwright/tests/usecases/<nn>-<section>/<nn>-<id>.usecase.ts`, with the next free
number in that section. That is the only file you add. An experimental feature goes in the last section.

```ts
const answer = tokens();
let logins: unknown[] = [];

usecase({
  id: 'signin-email-password', // the file name without its number
  title: 'Sign in with email and password',
  surface: 'sdk', // or 'hosted'
  family: 'sign-in',
  description: 'One line in plain words: what the user does and what happens.',
  docs: 'https://docs.usepassflow.com/guides/authentication/password#how-it-works', // the section that describes the flow
  config: {
    app: {
      auth_strategies: [
        /* … */
      ],
    },
    props: { PassflowFlow: { pathPrefix: '/web' } },
  },
  mocksFrom: ['signin.spec.ts'], // the specs and helpers the mocks come from
  mocks: async (page, config) => {
    logins = await answerPosts(page, '/auth/login', answer); // the bodies sent, for the last step to check
    await serveApp(page, config.app); // last
  },
  steps: [
    {
      title: 'Open the sign-in form',
      run: async (page) => {
        await page.goto('/web/signin');
        await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible();
      },
    },
  ],
});
```

| Entry to copy                                   | For                                      |
| ----------------------------------------------- | ---------------------------------------- |
| `01-sign-in/01-signin-email-password`           | a form in an app                         |
| `01-sign-in/07-signin-magic-link-other-browser` | a second browser                         |
| `04-providers/01-federated-google-redirect`     | a redirect to a provider, and SSO        |
| `05-second-factor/01-2fa-totp`                  | a second factor                          |
| `09-device-and-cli/03-device-consent`           | a hosted page                            |
| `07-hosted-login/01-hosted-session-signin`      | the hosted login with its cookie session |
| `10-sign-in-approvals/03-hosted-push-enrolment` | push approvals                           |
| `09-device-and-cli/08-ref-cli-copy-paste-code`  | a page only the server can show          |

Then run `pnpm usecases:run '\d-<id>\.usecase'` twice, look at every screenshot, and run `pnpm test:unit`,
`pnpm exec tsc` and `pnpm usecases:docs`.

## Change or delete a flow

- **Change:** edit its file, run it and look at the screenshots.
- **Delete:** delete its file. Nothing else lists it.

## Config

`config` is what an admin, the server operator or the app developer writes, never what an endpoint answers:

- `app`: app fields by their server names. `server`: YAML settings. `resources`: other objects, such as IdP
  connections or a provider's own settings.
- `props`: React props, matching the demo page the entry opens (`src/dev-*.tsx`).
- `url`: where the flow starts. `account`: a condition no setting controls.

Never list `recovery_codes` in `enabled_methods`: the server always allows them (`AllowsSecondFactor`,
`src/model/two_factor.go`).

Write placeholders as `<…>`, and never write a secret.

The server passes some app fields to `/app/settings` as written (`SERVED_AS_WRITTEN` in `entry.ts`). Put each one that
differs from `SERVED_BASE` in `config.app`: the last step of every run compares them with what the page was served. The
app's `screens` are served too, with the demo's own address in place of `<app>`: write `base_url: '<app>'`. The
other fields (`two_factor_settings`, `cli_settings`, …) are documentation. Nothing checks them, so make the mocks match them.

## Mocks

In `mocks()`, in this order: helpers from `playwright/tests/*.helpers.ts`, shared mocks from `mocks.ts`, your own
`page.route` lines, `installDiscovery(page)` if the URL has no app id, and **last** `serveApp(page, config.app, derived?)`.
`serveApp` owns `/app/settings`. Fields the server computes (`defaults`, `push`, `connections`, `google`, `token_delivery`) go in `derived`.
Playwright tries the newest route first, so a later route overrides a helper's.

- Move a mock to `mocks.ts` only when two entries repeat it and both get shorter.
- Match `url.pathname === '…'`, never the glob `'**/settings'`.
- Reset the entry's module variables on the first lines, so a second run starts clean.
- Another app's page is `serveOtherApp(page, address)`: the demo's signed-in page at that app's own address. Check it with
  `expectAtOtherApp`. When nobody is signed in there, name another demo page as `demoPath`.
- Only a page that is not ours, such as an identity provider's, is a one-line page. Every other request to another origin
  is aborted.
- The page a sign-in goes to in the app, `/signed-in`, is the demo's own (`src/dev-signed-in.tsx`). It
  shows the SDK's signed-in screen, and `serveApp` lets it through.
- Never write a text or a screen for the demo. A demo page shows the SDK's components with the SDK's texts, and gives only
  the label of its own action. What only a check reads goes in `VisuallyHidden`.
- With device trust off, send `device_trust_available: false` (`totpWithoutDeviceTrust`): without the field the SDK shows
  "Trust this device".
- `enrol-setup-link` calls `serveApp` in its last step, not in `mocks()`: the setup page must fetch no settings.

## Steps

- A title is what the user does, in plain words. State the flow needs first is a step titled "Prerequisite: …".
- A step acts in the browser and ends on a visible `expect`. Routes belong in `mocks()`, except those of a second page.
- A step in a second browser returns that page, so the screenshot shows it. Open it with `openSecondBrowser(page)`.
- The step that sends a form checks what the form sent (`answerPosts`; `signInWithPassword` for a plain password sign-in).
- End a sign-in with `expectSignedIn`, or `expectSignedInPkce` when `pkce_enabled` is true. A hosted entry that stays on
  "You're signed in" passes `{ defaults: {} }` as `derived`.
- Entries run at en-US, UTC, 715×900.
- Never open Storybook: `pnpm usecases` does not start it.

## Pages this repo cannot run

They are `kind: 'reference'` entries: listed and skipped, with a `serverTest` link. When one shows a `run it` command, run
it in a usepassflow/passflow checkout to step through the real pages.

## When it fails

- **"entry …: …" at load time, or in `pnpm test:unit`:** the metadata is wrong. The message names each problem.
- **The settings check names a field:** put it in `config.app`, or find the helper that answers `/app/settings` after
  `serveApp`. A page that reads no settings gets a "not fetched" annotation instead, which is fine. Settings
  that were asked for and could not be read fail the run.
- **The error points at `runner.ts`:** every test is registered there. The line in your entry is lower in the error.
- **`usecases:docs` says "not in sitemap":** the docs page is merged but not released yet. Keep the link.

On a PR, `pnpm test:unit` checks the metadata and `pnpm build` checks the types. The flows run in `pnpm test`, before a release.
