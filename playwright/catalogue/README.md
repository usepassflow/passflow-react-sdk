# UI flow catalogue

Every sign-in flow Passflow ships, one Playwright test per variation.

To browse, run `pnpm catalogue` (Playwright UI mode). Pick a flow and press Run. Read the Annotations tab (description,
docs, config) and the Attachments tab (`config.json`, one screenshot per step, `served-app-settings.json`). Step through
the timeline.

`pnpm test` runs the catalogue too, so a flow that changed without its entry fails the release gate. On a PR,
`pnpm test:unit` checks every entry's metadata and file name, and `pnpm build` checks the types; the flows themselves run
in `pnpm test` before a release (`ui-tests.yml`). `pnpm catalogue:run` runs only the catalogue, without a UI.

**The rule:** a change to a sign-in flow (`src/components/flow/**`, `src/components/form/**`, a new app setting, a new
hosted page) updates its catalogue entry in the same PR.

Hosted entries show the SDK at this commit. The hosted login ships it with its next SDK update.

## Add, change, delete

- **Add** a flow: copy the nearest entry to `playwright/tests/catalogue/<family>/<id>.catalogue.ts`. The file name is the
  id. Fill in the title, a one-line description, the docs URL (under https://docs.usepassflow.com/, anchors welcome),
  config, mocksFrom, mocks and steps. That is the only file you touch.
- **Change** a flow: edit its file. Keep the step titles in human words. End every step on a visible `expect`. A step
  that acts in a second browser returns that page for its screenshot; the next step on the first page closes that browser.
- **Delete** a flow: delete its file.

An entry with no description, config or docs, or with a docs URL outside docs.usepassflow.com, fails `pnpm test` at load
time with the entry id and the problem.

## Config

`config` is what an admin, the server operator or the app developer writes, never what an endpoint answers: `app` fields
by their server names, `server` YAML, `resources` such as IdP connections, React `props`, and `account` for a condition
no setting controls. `props` must match the demo host page the entry opens (`src/dev-*.tsx`). Write placeholder ids as
`<…>`, and never write a secret.

The server passes some app fields to `/app/settings` as written (`SERVED_AS_WRITTEN` in `entry.ts`). Every one of them
whose value differs from `SERVED_BASE` must be in `config.app`. The other settings (`two_factor_settings`,
`cli_settings`, `oidc_settings`, the invite and verified-email rules) are documentation; their screens come from the mocks.

**The settings check:** every `/app/settings` answer the page got must match your `config.app`, or `SERVED_BASE` for
fields you leave out. It fails when another helper took over the settings route. It does not prove that the config makes
the screen. A page that reads no app settings gets a "not fetched" annotation instead, and a second browser is not checked.

## Mocks

In `mocks()`, in this order:

1. The helpers you reuse from `playwright/tests/*.helpers.ts`.
2. Your own few `page.route` lines. Match `url.pathname === '…'`, never the glob `'**/settings'`.
3. `installDiscovery(page)`, if the page has no app id on its URL.
4. **Last**, `serveApp(page, config.app, derived?)`, which owns `/app/settings`. Response-only fields (`defaults`,
   `push`, `connections`, `google`, the effective `bot_mode` and `anti_bot`) go in `derived`, never in `config.app`.

The one exception is the enrolment setup-link entry: its page must fetch no settings, so it does not call `serveApp`.

- Steps act in the browser only. Split a helper that also navigates (`enrolDeviceKey`, `underParent`): its routes go in
  `mocks()`, its browser half in a step titled "Prerequisite: …".
- Fulfil any landing outside the demo's origin with a one-line page. Any other request to another origin is aborted.
- Reset any module variable on the first line of `mocks()`, so a second run starts clean.
- End a sign-in on a `pkce_enabled: true` app with `expectSignedInPkce`, any other with `expectSignedIn`. A hosted entry
  that should stay on "You're signed in" passes `{ defaults: {} }` as `derived`.
- A federated or SSO sign-in uses `federatedStart`; copy `federated/federated-google-redirect.catalogue.ts`.
- Never open Storybook from an entry: `pnpm catalogue` does not start it.
- `noUnusedParameters` is on: name a parameter you ignore `_config`.

Entries run at en-US, UTC, 715×900. Change that only through the entry's `use` field.

## Pages this repo cannot run

They are `kind: 'reference'` entries with a `serverTest` link: listed, not run. When the entry shows a `run it` command,
run it in a usepassflow/passflow checkout to step through the real pages.

## Docs links

`pnpm catalogue:docs` checks every docs link and anchor on the live site (it needs the network). Link a page that is
merged but not live yet anyway: the check prints it as "not in sitemap" until the docs are released.

## Verified on Playwright 1.64.1

- UI mode shows a flow's annotations, with a clickable docs link, before the flow runs, and its screenshots and JSON after.
- An entry passes twice in a row in UI mode, and again after its file is edited while UI mode is open.
- `--list --reporter=json` carries the annotations; `check-docs-links.mjs` reads them there.
- An entry with a docs URL outside docs.usepassflow.com stops Playwright from loading the catalogue and fails `pnpm test:unit`.
- A helper that answers `/app/settings` after `serveApp` fails the settings check, which names the field.
- The entry files import outside Playwright, which is how `entries.test.ts` checks them.
- Every test's reported location is `runner.ts`, where the test is registered. Find an entry by its file in the sidebar, or
  run one with `pnpm catalogue:run <id>`.
