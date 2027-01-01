# Changelog

All notable changes to `@passflow/react` are documented in this file.

## [0.76.0] - 2027-01-02

Needs the same `@passflow/core` as 0.74.0.

### Added

- **`Passkey` has a button for recovery codes**, when the app takes them for account recovery. It says how many codes the person has left. **Get recovery codes** shows with a passkey and no codes left, **Replace recovery codes** with some left. Before the new codes are made, the page says that the old ones stop working at once. The button reads the number again before the page opens. The offer after a first passkey stays. New `KeyListAction` is the section it uses.
- **The page says when the person may have to log in again for the codes.** This is for a page with no refresh token. After that login the same page opens, and the button works at once. `${origin}/`, or the address your hosted sign-in uses, must be a registered redirect URL, as for every step-up that opens a login.

### Changed

- **`Passkey` does not offer codes that the person cannot get:** to a person with an authenticator app, and in an app with a client secret when a new login must come first and there is no refresh token. In such an app the section has no button and tells a person with a passkey to log out and log in again with it. An app that passes `upgrade.onSignInRequired` opens its own login, so it keeps the offer and the button.
- **The file with downloaded recovery codes starts with "Passflow recovery codes. Each code works once."**, because codes for account recovery do not sign a person in.

## [0.74.0] - 2027-01-02

Needs `@passflow/core` 0.63.0. Account recovery also needs a Passflow server that has it. With an older server the sign-in form has no link to it.

**Check before you upgrade:**

- **Your app has a page of its own at `/recovery`:** set `accountRecovery: 'disabled'` in `screens` or a `pathPrefix`. Otherwise the provider shows or opens our flow at that address.
- **Your app has its own login form on another domain than the hosted login page:** give it its own `/recovery` page, or use one `relyingPartyId` for both domains. Otherwise a person who recovers on the hosted page is offered only a password, or a passkey with a warning where no password can be set.
- **Your app has `SignIn` on a route of its own and no `/recovery` page:** the form links to `/recovery` as soon as account recovery is on in the app's settings. Add the page, or set `accountRecoveryPath={null}` for no link.
- **Your app calls `useResetPassword`:** look at `isPasswordChanged`. When the server only confirms the new password, `fetch` resolves `false`, with no error, because nobody is signed in: say that the password is changed and send the person to your login form. With `isSignInRefused` the password is changed too: show `error` and do not ask for the password again. Apps that use the SDK's own pages change nothing.

### Added

- **A person who cannot log in can get back into their account.** The sign-in form has the link "I have trouble signing in" when the app's settings offer a way. The person proves who they are with an emailed code, a saved recovery code or a token from an administrator, and with a second factor if the account has one. Then they set up one new passkey or password. The old passkeys, security keys and password, and logins with a provider, stop working, and the person logs in with the new one. Codes and links to a verified email or phone go on working where the app offers them.
- **`AccountRecovery`, `AccountRecoveryForm` and `useAccountRecovery`**, for a route or a page of your own. `screens` takes `accountRecovery`, `PassflowFlow` has the page at `<prefix>/recovery`, and `SignIn` takes `accountRecoveryPath`.
- **`Passkey` offers recovery codes after a person's first passkey**, when the app takes them for account recovery and the person has none left. Showing them asks for a recent login.
- **`LoginScreen`:** the state `account-recovery`. The credentials state takes `recovery`, `two-factor-methods` takes `note`, and `new-password` takes `secondaryAction`.

### Changed

- **A password reset takes both answers of the server.** When the server only confirms the new password, the page says "Your password is changed", and the person logs in with it. Then they go where the reset link leads. When the answer holds a login, the SDK finishes that login as before, so people see no difference until your Passflow server changes its answer.
- **`prompt=login` in the address also keeps a live session from finishing an open sign-in request** (`parent_challenge_id`): the login form shows. Links between the hosted login page and your app keep it.
- **`prompt=login` in the address of a sign-in screen in your app always shows the login form**, also to a signed-in person. Before, the app opened. A sign-in that starts at the server then asks for the credentials again.
- **After a password reset, Log in always shows the login form**, also after a reload and with another session still in the browser. The same holds after a recovery.
- **An emailed login link with an open sign-in request ends the login with the link.** A live session in the browser no longer finishes that request first.
- **`useResetPassword` returns `isPasswordChanged`.**
- **`PassflowScreenProps` has `accountRecoveryPath`**, the address of the recovery page or `null`. Code that builds these props by hand must add it.

### Fixed

- **A reset whose login a sign-in hook refuses says "Your password is changed"** and that the person can't log in right now, with **Log in**. Before, the form stayed open with a used link. `useResetPassword` returns `isSignInRefused`.
- **Enter sends the forgotten-password form**, as on the login form.
- **When a step-up ends without a verification, the form behind its dialog shows no error** and can be used again. Before, it said "Upgrade authentication was cancelled" or, for example, "Could not add the key." The same holds for the SDK's hooks.
- **The reset page and the login-code page log less when a link is invalid.**
- **A recovery code can be typed or pasted with dashes or spaces at every field that asks for one.** The step-up dialog cut a long one. New codes show, copy and download in groups of four, such as `ABCD-EFGH-JKMN-PQRS`.
- **After a new password that was saved, a refusal for too many requests no longer speaks of a verification code** when none was being sent.

## [0.73.7] - 2027-01-02

Needs the same `@passflow/core` as 0.73.6.

### Fixed

- **On the hosted login page, a magic link that accepts an invitation opens the invitation's address**, with [`joined_tenant_id`](README.md#joined_tenant_id) added, in an app with PKCE off. A second factor still comes first. Before, the person joined and stayed on "You're signed in". This needs a Passflow server that names the invitation in the answer to the link; with an older server the page works as before.

## [0.73.6] - 2027-01-02

Needs the same `@passflow/core` as 0.73.5.

### Fixed

- **A person who cannot be asked for the second factor in place is sent to log in again.** This is for a page that holds the tokens and has no refresh token, for example when a person adds a passkey more than 10 minutes after the login. Your app's own sign-in opens, and then the same page. When the action names a level (`acr_values`), the hosted sign-in opens instead and asks for that level. Before, the dialog said "Verification is unavailable". It still says so when the hosted sign-in is needed and the app is not set up for it.
- **When the login just made was not enough, the dialog says what helps**, for example after a password login of a person whose second factor is a passkey: "Your last login is not enough for this. Log in with your passkey." **Sign in again** opens the login. Nothing opens by itself.

  **If your app passes `upgrade.onSignInRequired`**, it is now called in these cases too, and your sign-in must ask for the second factor.
- **The dialog also says so when the hosted sign-in cannot start for another reason**, for example when the app's settings cannot be read: "The sign-in page for extra verification can't be opened." Before, the person saw nothing.

## [0.73.5] - 2027-01-01

Needs `@passflow/core` 0.61.2.

### Changed

- **`logout()` also ends the session of the hosted login page** when a hosted sign-in was followed by a sign-in with the app's own form in the same tab. The browser then leaves the page, as after any hosted sign-in. Cookie apps are unchanged. This comes with core 0.61.2.

### Fixed

- **A signed-in person whose email address is not verified sees how to accept an invitation** (`error.api.invite.email.unverified`): "Your email address isn't verified yet. To accept this invitation, switch accounts and log in again." The hosted login page shows this text too, in place of the server's message.
- **On the hosted login page, an invitation the server cannot read shows "This invitation link is invalid or has expired."** Before, it showed the server's technical message. An invitation that names no inviter shows the same text.
- **An invitation the server could not check because of a fault of its own no longer shows as invalid or expired.** The join now asks to try again.
- **`logout()` finishes on the server also in WebKit, the engine of Safari, when the page navigates right after it.** A logout request that gets no answer is sent once more. This comes with core 0.61.1.
- **The form of the hosted login page no longer disappears and comes back empty while the page opens.** When an app's login request opened the page, the page showed the form, then "Continuing…", then a new form without what the person had typed. It now shows "Continuing…" first, and the form once, when it is needed. If Passflow does not answer one of these requests within 10 seconds, the page goes on without that answer.
- **The members screen shows its error text, and no empty link, when the server's answer to an invitation without an email has no link.**

## [0.73.4] - 2027-01-01

Needs the same `@passflow/core` as 0.73.3.

### Fixed

- **A step-up that needs a new login asks the hosted login page for one** (`max_age=0`), also in token-exchange mode. "Sign in again" in the step-up dialog does the same.

## [0.73.3] - 2026-12-31

Needs the same `@passflow/core` as 0.73.2.

### Fixed

- **A login for another app no longer stops at "You're signed in" when it starts with an emailed link and needs a second factor.** After the second factor the page now goes back to the app that asked for the login, by redirect or form post. Before, it ended on this page or on the app's own default address, and the other app never got its answer. This is for every second factor: a code from an authenticator app, an email or a text, a passkey, a push approval and a recovery code.
- **`onSuccess` of the second-factor forms, and the callback of `usePushWait`, get the server's answer.**

## [0.73.2] - 2026-12-30

Needs the same `@passflow/core` as 0.73.1.

### Fixed

- **A sign-in that can't be finished on the page no longer blames what the user typed.** The server refuses it when the app is turned off (`error.app.inactive`), and when the sign-in request belongs to another app (`error.app.parent.mismatch`). The screens now say "This sign-in can't be finished here. Go back to the app and start again." Before, a password sign-in said "Check your details and try again." with both fields in red. Now the sign-in, sign-up and password reset forms mark no field, and at the second factor the sign-in ends. The same text shows for an email code or link, and for a social or SSO sign-in.
- **A social sign-in whose provider did not confirm the email address names a way on** (`error.registration.email.not_verified_by_provider`, after a redirect): "Your login provider did not confirm this email address. Sign up with your email address or use another login method." Before, it told the user to verify the address at the provider.

## [0.73.1] - 2026-12-30

Needs the same `@passflow/core` as 0.73.0, and a server that sends `connection_id` with `error.auth.flow.connection.required`. With an older server the forms work as in 0.73.0.

### Fixed

- **When a sign-in request takes only one SSO connection, the forms offer it after a refused sign-up or another refused login.** The server's text shows with the button "Log in through your company". After a password that login opens at once. Before, the form showed only the text. This is also for a refused start of another SSO or social button, when the answer names the connection.

## [0.73.0] - 2026-12-30

Needs `@passflow/core` 0.61.0, and for SSO Passflow server 0.206.0 or later. With an older server the forms show nothing about SSO.

The sections of rc.1 and rc.2 below list the other changes since 0.72.6. Look at "Removed" in rc.1 before you upgrade: the old SSO calls and error ids have no alias.

### Fixed

- **The question whether an email address has a company login takes 5 seconds at most.** The form is locked while it runs. After that the form goes on as without a company login, and the server still refuses an address that must use one.
- **A sign-in form with SSO off starts no SSO connection**, neither from a refused password nor from `connection=` in the address. The form says why. Before, it started one that the server refused.
- **The error of an email address the server finds invalid is tied to its field** for screen readers, and goes when the address changes.

## [0.73.0-rc.2] - 2026-12-30

Needs the same `@passflow/core` as 0.73.0-rc.1. The login by company email needs a server with `POST /auth/sso/company-login`. With an older server the forms do not offer it.

### Added

- **The sign-in and sign-up forms offer the login of a person's company for their email address.** This is for an app with SSO on, when a company owns the email domain on the server. "Log in through your company" shows after an email address with no password, after an error of a password, before a code or a link is sent, and with a refused sign-up. The other ways to sign in stay. An address that must use its company's login opens it at once.
- **A social sign-in the server refuses for such an address** comes back to the sign-in form with `error.company.login_required`. The form shows the reason and the same button, and finishes no sign-in with a session the browser still has.
- **`ssoWithRedirect` takes `loginHint`**, the email address the provider can fill in.
- **A text of its own for `error.sso.already_connected`** after a redirect.

### Changed

- **In an app with SSO on, a code or a link for a company's address needs a second press.** The first one shows the company's login.
- **`LoginScreen`:** the credentials state takes `companyLogin` and `onEmail`.

### Fixed

- **An app with SSO and no login method of its own shows no sign-up link.** Its sign-up and forgot-password addresses open the sign-in form. Before, they showed forms that the server refused.

## [0.73.0-rc.1] - 2026-12-30

Needs `@passflow/core` 0.61.0-rc.2 and a server with the `/auth/sso` routes. With an older server the forms show nothing about SSO. The README has a new section, "Single sign-on (SSO)".

### Added

- **A company has its own sign-in page on the hosted login**, at `<prefix>/sso/<connection id>?appid=<app id>`. It shows the company's name and one button. When the sign-in is finished, the server opens the app.
- **After that sign-in the app opens with no second code.** The server opens it with `connection=<connection id>` and its own `iss` in the address, and the provider asks the server for the session of that sign-in, with an ordinary sign-in request. On a page other than the sign-in form's own address, the provider first compares `iss` with the server's discovery document. In a cookie app, in an app with a client secret and after a sign-out in the same tab, SSO starts with the connection instead, and an app with a second factor asks for a second code.
- **`connection=<connection id>` alone, on the address of your sign-in form, starts SSO with that connection**, once. For an app whose sign-in is on the hosted page, it goes along with the request to the server.
- **`useProvider` returns `ssoWithRedirect`**, which starts one connection.
- **Texts for more refused sign-ins:** an app that takes only SSO, an email address whose account is not connected to the company's sign-in, and an SSO sign-in that was not finished.

### Changed

- **The sign-in form has a button with the name of each SSO connection of the app**, in place of "Sign In with SSO" and its email step. It reads them from `sso` in the app's settings.
- **An app that takes only SSO shows only those buttons.** Its sign-up and forgot-password screens open the sign-in form.
- **An app that has only companies' own connections shows its other ways to sign in.** With no other way, a text says to sign in at the company's own address.
- **`LoginScreen`:** the `sso` state takes `connections`, `pendingId` and `onStart`. The credentials state takes `connections` and `onConnection`.

### Removed

There is no alias for any of these.

- **The lookup of SSO connections by email**, and with it core's enterprise calls, such as `enterpriseResolve`, and `connections` at the top level of the app's settings.
- **The error ids `error.federated.connection.*`.** The server sends `error.sso.*`, such as `error.sso.unavailable`.
- **`conn_<connection id>` as a provider, and the `loginHint` argument**, in `federatedWithRedirect` and `federatedWithPopup`. Use `ssoWithRedirect`.
- **In `LoginScreen`:** `onSso`, `ssoLabel` and the `sso` steps `email` and `picker`, with the types `LoginSsoEmailState` and `LoginSsoPickerState`.

## [0.72.6] - 2026-12-30

Needs the same `@passflow/core` as 0.72.5.

### Fixed

- **The device page goes on when only one sign-in method was turned off.** When the server refuses a password or a passkey as turned off, the page asks again which methods are left and shows them. Before, it stopped, also when the other method still worked. The text is now "This sign-in method is turned off. Sign in another way."
- **Back does not open an invitation that was used.** This is after a sign-up, a sign-in or a join with the invitation that ends at another address. Back to an invitation that is not used yet still works.

## [0.72.5] - 2026-12-30

Needs `@passflow/core` 0.60.2.

### Changed

- **`logout()` finishes the server sign-out also when the page navigates right after it**, reloads or closes, awaited or not. This holds for `useAuth().logout()`, `useLogout().fetch()`, `LoginButton` and core's `logOut()`. It needs Chrome 66, Safari 13, Firefox 133 or later; in an older browser, await it before you navigate. After a hosted sign-in, await it and do not set the address yourself: pass `postLogoutRedirectUri`.
- **`logout()` refreshes an expired access token first.**
- **Showing a sign-in form no longer creates the device ID.** The first sign-in call creates it.

### Fixed

- **A sign-in that only redirects keeps the stored scopes** of the session that is signed in.

## [0.72.4] - 2026-12-30

Needs the same `@passflow/core` as 0.72.3.

### Changed

- **`useAuth().logout()` and `useLogout().fetch()` wait at most 10 seconds** while the page leaves for the server's sign-out. When the user stays on the page, for example in the browser's "Leave site?" dialog, `LoginButton` works again after that. On a connection slower than 10 seconds they answer while the page is still leaving. Do not set the address yourself after them: pass `postLogoutRedirectUri`.

### Fixed

- **A passkey sign-up from a username or phone form puts the focus in the email field it opens.** This is for an app that needs a verified email. Before, the focus was lost with the pressed button.
- **A public page with a token of its own in the address shows your app when the app's settings are late.** This is with `signInRequired={false}`. Before, the page said "We could not sign you in" after 10 seconds.
- **The page after a forgotten password is under the path of `base_url`**, also when the server has only that flow in your app.

## [0.72.3] - 2026-12-30

Needs the same `@passflow/core` as 0.72.2. The email field needs a server that sends `registration_requires_proven_email` in `GET /app/settings`. With an older server the sign-up form stays as it was.

### Fixed

- **A passkey sign-up asks for an email address when the app needs a verified one.** This is for an app that requires a verified email or allows only some email domains. Before, the form had no email field and the server refused the sign-up. With an invitation the field may stay empty.
- **The emailed "Create your password" page says when an app takes invited people only.** The text is "You need an invitation to create an account here. If you have one, open it again in 15 minutes." Before, the page asked for a new link, which was refused too.
- **After a wrong one-time code, the code boxes are empty.** They stayed full, so each key of the next code sent another attempt, and typing the right code could lock the person out. This holds for the authenticator code, the emailed and texted codes, the passwordless code and the code before new recovery codes.

## [0.72.2] - 2026-12-30

Needs the same `@passflow/core` as 0.72.1.

### Changed

- **The second-factor landing reads its app from the `challenge_app_id` claim** of the `#tfa_token=` token, and from `aud` when the token has no such claim.

## [0.72.1] - 2026-12-30

Needs the same `@passflow/core` as 0.72.0.

### Changed

- **The password form applies the minimum length whenever it is above zero**, as the server does since 0.64.2. It no longer reads `restrict_min_password_length`, which a later server stops sending. With a server older than 0.64.2 that has this setting off, the form now asks for the minimum length too.

## [0.72.0] - 2026-12-29

Needs `@passflow/core` 0.60.0 or later, as 0.71.5 does. The new screens setting needs a server that sends `screens` in `GET /app/settings`. With an older server the sign-in screens stay where they were: a flow your code lists is in your app, every other flow is on the hosted page.

### Added

- **The app's settings on the server say where its sign-in screens are.** `<PassflowProvider url appId>` is enough: each flow opens in your app at the address set on the server, or on the hosted page. The `screens` prop still overrides it, flow by flow. With `signInRequired={false}` a list in your code is the whole list. Pass `screens={{}}` to take the server's setting. A flow with neither a path nor a hosted page says that the service is not set up correctly, and the console names the flow.
- **A sign-in in your app can share the server's session.** When the server has the sign-in on the page that opens, the provider goes through `/oidc/authorize` before it shows the form. When the server has a session, it answers at once and no form shows. Cookie apps, apps with a client secret and pages without https show the form at once.
- **An emailed sign-in link can open the sign-in's own address.**
- **The hosted login page links to your app's own sign-in, sign-up and forgotten password** when the server has them in your app, except when the sign-in ends on a page of the hosted login itself, such as `/web/push-enrolment`.

### Changed

- **A signed-out user sees "Checking your session" until the app's settings are there**, with an older server too. Before, "Taking you to sign-in" or the form's heading showed at once. When the server has not answered after 10 seconds, the page says "We could not sign you in", with a button that loads it again. Before, it waited without end.
- **For an app that already passes `passflowScreens` and leaves `signInRequired` on, once an admin sets screens on the server:** a component listed without a `route` opens at the server's address for that flow. The sign-in goes through `/oidc/authorize`, so the full address of `redirectUrl` must be one of the app's redirect URLs, also for an app with passwords only. Without `redirectUrl`, a sign-in ends on `base_url` with a slash when that is on the app's origin.
- **After a sign-out, the next sign-in in that tab asks for the credentials again.** This holds for a sign-in that the provider, `LoginButton` or `startHostedSignIn` starts, unless you pass `maxAge`.
- **New `sessionStorage` key:** `passflow_signed_out_<app id>`, from a sign-out to the next sign-in in that tab.
- **The provider sends one `GET /app/settings` for each page load**, also for a signed-in user. The pages of your app do not wait for it when the user is signed in or needs no sign-in, except at an address with `token`, `invite_token`, `challenge_id` or `parent_challenge_id`. With `signInRequired={false}` the provider itself sends none, but for two cases: `screens={{}}`, and with a list a page that opens at such an address. The request stores a device ID in the browser's local storage.
- **`useAuth().logout()` and `useLogout().fetch()` do not settle while the page leaves for the server's sign-out.** Choose where the browser lands with `postLogoutRedirectUri`. When the page stays, they answer at once.

### Fixed

- **An open sign-in goes along on a move from your app to a hosted page**, with an older server too. Before, the hosted page started a new sign-in and the open one was lost.
- **The browser's Back to the form of a finished sign-in opens the app** for a signed-in user. Before, the page said "Sign-in not completed".

## [0.71.5] - 2026-12-29

Needs the same `@passflow/core` as 0.71.4. The first text shows when the server refuses the sign-in method.

### Fixed

- **The device page says when a sign-in method is turned off.** When the server refuses a password or a passkey because the app does not use it, the page says that the method is turned off. Before, it said that something went wrong. When the app uses neither, the page says so at once. Before, it showed the code with no way to go on.

## [0.71.4] - 2026-12-29

Needs the same `@passflow/core` as 0.71.3. The text shows when the server refuses the reset for such an app.

### Fixed

- **Resetting a password in an app that does not use passwords says so.** This is on the forgot-password screen and on the new-password screen, which no longer asks for a new link.

## [0.71.3] - 2026-12-29

Needs the same `@passflow/core` as 0.71.2. Server 0.200.0 and later send the two errors below.

### Fixed

- **Two more refused social and SSO sign-ins say what to do.** One is an email address whose account signs in through the user's company: the page says to use the company's sign-in. The other is a company sign-in with a Google account that does not belong to an organization: the page says to sign in with the company's Google account. Before, the page showed a general error.

## [0.71.2] - 2026-12-29

Needs the same `@passflow/core` and server as 0.71.1. An agent's sign-in is marked on the server only with `@passflow/core` 0.60.1.

### Fixed

- **Two refused social and SSO sign-ins say what to do.** One is a sign-in at the identity provider with another account than the email the user entered; the other is an email address that already has an account. Before, the page showed a general error.

## [0.71.1] - 2026-12-29

Needs the same `@passflow/core` and server as 0.71.0.

### Changed

- **README: the WebMCP tools exist only while the form is on the screen.** After the sign-in the page is your app's own.

### Fixed

- **When the server gets too many requests (a 429), the forms and the WebMCP tools say so, in the server's words.** Before, a sign-in asked the user to check the details. This covers sign-in and sign-up, emailed codes and links, passkeys, forgot password and a new password. The new-password form no longer says the password was saved when that limit refused it.
- **The tenant members screen and `useTenantMembers` no longer say there are no open invitations when the server's first page is empty but more pages follow.**

## [0.71.0] - 2026-12-29

Needs the same `@passflow/core` and server as 0.70.3.

### Added

- **An agent in the browser can move between the sign-in and the sign-up form.** The new WebMCP tools `open_sign_up` and `open_sign_in` do what the link under the form does. `open_sign_up` is there only when the sign-in form shows its **Sign Up** link.

### Changed

- **After a finished sign-in or sign-up the WebMCP tools answer "The user is signed in. Nothing else is needed; the page moves on by itself."** The old answer sounded unfinished, and agents asked for the status again.

### Fixed

- **Back after a finished sign-in, sign-up, password reset or invitation no longer opens the used link again.** The page where the flow ends takes the place of the flow's last screen in the history. Before, Back opened the address with the used token, and the page sent it again. The move from an invitation link to the sign-in form takes the place of the link too, so Back from the form leaves the flow. With a hosted session the last screen stays in the history.

## [0.70.3] - 2026-12-29

Needs the same `@passflow/core` and server as 0.70.2.

### Added

- **The bank-lock request page says when a change did not run because an approver was blocked or removed.** This needs a later server; older servers never send it.

### Fixed

- **A pasted full code replaces the whole code field,** wherever the cursor or the selection is. After a refused code the last box stays selected, so a new code pasted there changed only that digit, and the form sent a wrong code. A shorter paste still changes only what is selected.
- **A held change that failed for a reason the page does not know says so in words.** Before, the bank-lock request page showed "Refused (0)".

## [0.70.2] - 2026-12-29

Needs the same `@passflow/core` and server as 0.70.1.

### Fixed

- **A code pasted with spaces or a dash fills the code boxes.** Codes copied from a mail often carry a space before them, a space or dash in the middle, or a non-breaking space; until now such a paste left the boxes empty with no message. White space and dashes are removed when what is left fits the code, on every screen with code boxes: emailed and texted codes, the authenticator app at sign-in, its setup, sign-in approval and step-up. Any other text is handled as before.
- **Pasting the same code again does not send it twice.** Screens that send a full code by themselves sent it again when the same code was pasted over it.
- **The device code screen puts the cursor in its field when it opens,** like the other code screens.

## [0.70.1] - 2026-12-29

### Changed

- **Since 0.70.0, a password reset or an invitation that ends on the path in `redirectUrl` moves there in the app** also with `routerType="hash"` or `"memory"`, and with a `location` your app passes to `PassflowFlow`. A sign-in with a password always ended this way. Before, the page was loaded in full. The notes of 0.70.0 did not say so. With a full address in `redirectUrl` these flows still load the page.
- **README: a guarded page opened from the recovery codes in a cookie app.** By Back or a link, the user can end on your home page, signed in, and not on the guarded page. After **Continue** the asked page opens.

### Fixed

- **The recovery codes show also when the sign-in fails after the setup is saved,** such as on a lost connection. **Continue** then says "Your setup is saved. Sign in again." Before, the user saw an error at the code field and never got the codes.
- **When the server fails (a 5xx) at a sign-in or sign-up, the form says "Something went wrong. Try again later."** Before, it asked the user to check the details. The same text shows in the bank-lock components when the server fails.
- **`VerifyChallengeOTP` takes `shouldAutoFocus` as an optional prop, default `true`,** as the README says.

## [0.70.0] - 2026-12-29

Needs `@passflow/core` 0.60.0 or later. One code at the setup needs a server that finishes the sign-in with it; an older one always asks for a second code, as before.

### Changed

- **A user who sets up an authenticator app at sign-in types one code.** It confirms the setup and finishes the sign-in, and the recovery codes show in between. Before, the user typed a second code after them. In your app nobody is signed in before **Continue**: a user who leaves the recovery codes has saved the setup and signs in again. In a cookie app the browser is signed in with the code: the codes stay until the user leaves them, and Back, a link, a reload or a closed tab leave the user signed in. `useAuth().isSignedIn` turns true as the user leaves the codes. On the hosted page the session exists already while the codes show. A sign-in that another app started returns to that app after the codes. On a project's own login page the user has two minutes to save them with a server up to v0.196.0, and up to ten minutes with a later one.
- **README: the addresses of the invitation and password reset emails are set with the admin API,** not in the admin panel, as 0.69.0 said. See "Links in emails".

### Fixed

- **A path in `redirectUrl` works for every sign-in of `PassflowFlow` and of the single forms.** `redirectUrl="/"` went to the server as `/` for an emailed code or link, a sign-up and a password reset, and the server takes only full addresses. Now the server gets the full address, such as `https://app.example.com/`, which must be one of the app's redirect URLs. In `PassflowFlow` the user still moves to the path with no page load. The `redirectUrl` of `LoginButton` and `startHostedSignIn()` can be a path too. A full address and the scheme of a native app are sent as they are.
- **`VerifyChallengeOTP` without `numInputs` takes a code of six digits,** as the README says. Before, a typed code was not sent.

## [0.69.0] - 2026-12-29

Needs `@passflow/core` 0.59.6 or later, which this package installs, and the same server as 0.65.0.

### Breaking

- **`PassflowProvider` with only `url` and `appId` now signs users in on Passflow's hosted page.** Until 0.68 it showed our screens in the app. To keep them, add one prop:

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
  - **Emailed links.** The addresses you set for the invitation and the password reset can stay. Links that open the app are sent on to the hosted page. The email sign-in link (`/verify-challenge-magic-link`) and the two-factor setup link (`/two-factor-setup-magic-link/...`) are not sent on: with no sign-in screen in your app, the app does not open them. Let those emails open the hosted page.
  - **Scopes.** The hosted sign-in asks for the `scopes` of the provider, else for the defaults of `@passflow/core`. It does not read the app's default scopes on the server. An app that relies on them passes them as `scopes`.
  - **Sign-in approvals.** An app that serves `/push-approval` lists `pushApproval: { component: PushApprovalFlow }`.
  - **Look.** The hosted page has the look of the admin panel, not the CSS of your app.
  - **Tests and browser extensions** without a session now leave for another page. Set `signInRequired={false}` there.
- **`signInPage` is gone.** Replace `"in-app"` with `screens={passflowScreens}`, and delete `"hosted"`. An invitation then opens on the hosted page too. To keep it in the app, use `screens={{ invitation: { component: InvitationJoin } }}`. An app that serves `/push-approval` lists `pushApproval: { component: PushApprovalFlow }`: with `"hosted"` the provider served it by itself, and now it does not.
- **A mix of both sides.** With `signIn` in your app, list `signUp`, `forgotPassword`, `resetPassword` and `invitation` there too, and set the addresses for their emails with the admin API (`login_app_settings`, see [Hosted login](https://docs.usepassflow.com/guides/apps/hosted-login)). Otherwise your app asks for the password again after a new password or an accepted invitation on the hosted page.
- **`LoginButton` opens the sign-in of your app** when `screens` lists `signIn`. For the hosted page, pass `authRedirectOptions`, such as `authRedirectOptions={{}}`.
- **`TenantMembers` shows nothing to a member who may not manage the tenant,** and nothing until the server has answered. Before, it showed a line of text. `TenantMembersPage` still shows that line.

### Added

- **`screens` on `PassflowProvider`:** for each sign-in flow, a screen in your app, the hosted page or nobody. Each screen can have an address of its own. It works with `signInRequired={false}` too, for an app with public pages. See "Screens" in the README.
- **`theme` on `PassflowProvider`:** colours and corners from your code, over those of the admin panel, and your own button and text field in our screens. See "Theme" in the README.
- **`tenantId` of `TenantMembers` and `TenantMembersPage` is optional.** Without it they show the user's only tenant, also when the sign-in asked for no tenant scopes. A user of several still needs it.
- **`onEmailSharedUnverified` of `useSignIn` can return a text,** which shows as the form error.
- **A router's `<Link>` to a sign-in screen opens it** in a browser with the Navigation API. In an older browser use `LoginButton` or a plain `<a href>`.
- **After the sign-in, the page opens that a `<Link>` or a guard of your app left for it,** in a browser with the Navigation API. See "Guards" in the README.

### Changed

- **The link copied from the members screen opens your app** when `screens` lists `invitation`, else the hosted page.
- **A person invited from the members screen ends in your app,** at `redirectUrl`, when `signIn` and `invitation` are both on the hosted page. Before, they ended on the hosted page. With `signInRequired={false}` and no `screens` they still do. `invite` of `useTenantMembers` takes the address as an optional third argument, `callback`.
- **The members screen no longer says that older invitations are hidden.** That was true only with a Passflow server before v0.195.5.
- **Buttons and fields follow `--passflow-radius`,** and so does the card of a sign-in screen above its own 6px. The default look is the same.

### A note on the hosted forgot password

With a Passflow server before v0.196.0, your own link to `/forgot-password` needs `?default_method=email_or_username` when that flow is on the hosted page. The link of our sign-in form already has it.

### Fixed

- **"Forgot password?": a screen reader announces the error of a refused request.** Before, the error was only drawn.

### A note on open invitations

The members screen lists every open invitation with a Passflow server v0.195.5 or later. An older server can leave some out: it lists only the newest for each email and the newest link.

## [0.68.0] - 2026-12-29

Needs the same `@passflow/core` and server as 0.65.0.

### Breaking

Only for an app that uses `useBankLockKeys`, `bankLockKeysScreen` or `BankLockKeysView` itself. `BankLockKeysPage` needs no change.

- **`bankLockKeysScreen` needs `onAskAdd`.** Pass the hook's new `askAdd`: `onAskAdd: askAdd`.
- **`useBankLockKeys`:** `phase` has the new kinds `naming` (`name`, `failure`) and `added` (`name`). `ready` has no `done` and no `failure`. After a failed add the phase is `naming`, and after a failed removal it is `confirm_remove` with `failure`.
- **`BankLockKeysViewState`:** the new states `name` and `added`. The `keys` state has no `nameLabel`, `note`, `added` and `error`, and its `onAdd` gets no name: it asks for the `name` state, whose `onContinue` gets the name.
- **`BankLockConfirmState` has an optional `error`,** shown under the question.

### Changed

- **The bank-lock keys show one thing per screen.** Before, the list, the note "Key added." and the field for the next key shared one card. Now "Add a key" opens a screen that asks for the name, then the key is touched, and then "Desk key was added." shows with "Done", which leads back to the list. A failed add returns to the name, with the reason and the typed name. A failed removal stays on its question, with the reason. A removed key only leaves the list: there is no note.

## [0.67.4] - 2026-12-28

Needs the same `@passflow/core` and server as 0.65.0.

### Fixed

- **"Check your email": the resend button is locked while the email is being sent, and a refusal shows on the card.** Before, a second press sent another email, and a refused one showed nothing.
- **A sign-in or sign-up with provider buttons only has its last line, such as "Don't have an account? Sign Up", under the buttons.** Before, it was above them.
- **When the server fails, a page that reads its session and the password reset say "Something went wrong. Try again later."** Before, they showed the server's own "Internal server error."

### Added

- **`LoginScreen` with the state `general-error` can leave out `onAction`.** The screen then has no button, for an error the user cannot leave.

## [0.67.3] - 2026-12-28

Needs the same `@passflow/core` and server as 0.65.0.

### Fixed

- **Every screen sits in the centre of the window.** Before, the "Powered by Passflow" line pushed the logo and the card about 26 pixels up. A screen taller than the window still starts at its top.
- **The error that ends a sign-in looks like every other error:** a title, the message in a card and a full-width button. Before, the whole message was a large red title over a small button. The title is now "Something went wrong", or the screen's own title. A screen reader reads the whole message.
- **"Check your email", after a password reset link or a sign-in link, shows its message in a card with a full-width button.** The message is one short text: "We sent a link to ada@example.com. Open it to reset your password."
- **A sign-in with a second factor that has no address to go to ends on "You're signed in", like every other sign-in,** on the hosted login and in your app. Before, the title stayed "Two-Factor Authentication".
- **The sign-in approvals and bank-lock cards have more space between their texts, fields and buttons.**
- **On the device approval, the line "Signed in as" has no focus ring.** It is a text, not a button.

### If you have your own CSS for the sign-in screens

- `justify-content` on `.passflow-form-main-wrapper` no longer moves the screen up or down while the "Powered by Passflow" line shows. To put the screen at the top, use `.passflow-form-spacer { display: none }`.
- `align-self` on `.passflow-branding` now places the line inside a new element, `.passflow-form-footer`. To centre the line, use `.passflow-form-footer { justify-content: center }`. `display: none` on `.passflow-branding` works as before.

These classes are gone: `passflow-error-container` and the classes that start with it, `passflow-button-go-back-error`, `passflow-button-resend-reset-password`, `passflow-button-resend-magic-link`, and the classes that start with `passflow-forgot-password-success` or `passflow-verify-challenge-magic-link`.

## [0.67.2] - 2026-12-28

Needs the same `@passflow/core` and server as 0.65.0.

### Fixed

- **`/forgot-password` opens without its query.** Before, it showed "Invalid default method param". It now asks for what the sign-in form asks first: the email or username, or the phone number.
- **A sign-in address opened without the query of its link or form goes to the sign-in:** `/password/reset`, `/forgot-password/success`, `/invitation`, `/verify-challenge-otp` and `/verify-challenge-magic-link`. Before, they showed an error, or a message about a link that nobody had sent. A damaged link still shows its error.
- **The step-up dialog wears the login theme after a page reload too.** If the page has not loaded the app's settings yet, the dialog reads them when it opens, once for each page load. Only the dialog takes the theme.
- **The icon beside a red message has the colour of the message on a dark card.**
- **An app's own `--passflow-warning` colours the warning button, the error of `LoginButton` and the red menu item on a dark card too.** A browser without CSS style queries shows the default red there.

## [0.67.1] - 2026-12-28

Needs the same `@passflow/core` and server as 0.65.0.

### Fixed

- **On React 18, a sign-in in the app ends on its page also when that page shows the sign-in to a signed-out user,** with `PassflowFlow` in place or behind a route guard that reads `isSignedIn`. Before, the page rendered once as signed out after the move, and the address ended on the sign-in, such as `/in-app/signin`.
- **Red messages read on a dark login theme,** in the step-up dialog and on the sign-in screens. The default red was too dark for a dark card. The colour of the card decides, so a white card looks the same in both themes.

### A note for the upgrade to 0.67.0

Two more cases set `signInRequired={false}`:

- **Your app's own tests** that render the provider without a session. With the default they find the sign-in in place of your app.
- **Pages of a browser extension.** A sign-in outside the page cannot come back to them, and they have no server to answer the addresses of the sign-in screens.

## [0.67.0] - 2026-12-27

Needs the same `@passflow/core` and server as 0.65.0.

### Breaking

- **`PassflowProvider` asks for the sign-in by itself.** Its children show only to a signed-in user. Everybody else gets the sign-in screens over the whole window, and then the page they asked for, with its query and fragment. After a sign-out, or when the session runs out, the sign-in shows again. To keep the behaviour of 0.66, set `signInRequired={false}`. The README section "Sign-in required" has the details. What to do:
  - **An app that wants this** can remove its sign-in routes, its route guards and the code that opens a login page after `logout()`.
  - **An app that keeps its own sign-in** sets `signInRequired={false}`: one that mounts `PassflowFlow`, or `SignIn`, `SignUp` and the other forms on routes of its own, or that starts the sign-in with `LoginButton` on a page for signed-out users. So does an app that mounts the device, consent or sign-out pages.
  - **An app with pages for everybody** sets `signInRequired={false}`, or puts the provider only around the part that needs a sign-in. So does an app whose pages the server renders, for example with Next.js: with the default, the server sends no HTML of the app.
  - **An app that keeps its session on its own server** (`tokenExchange`) sets `signInRequired={false}`.
  - **An app that gets its tokens in cookies** can use the default. When its cookies have expired, the app shows for a moment before the sign-in, because only the server knows that they have.
  - **A page with more than one `PassflowProvider` at the same time** sets `signInRequired={false}` on all but one. Only one can ask for the sign-in; the console names the mistake.
  - With `hostedSession` nothing changes: the sign-in is never asked for there.
- **The provider takes over the addresses of its sign-in screens:** `/signin`, `/signup`, `/verify-challenge-otp`, `/verify-challenge-magic-link`, `/forgot-password`, `/forgot-password/success`, `/password/reset`, `/invitation`, `/two-factor-verify`, `/two-factor-setup`, `/two-factor-setup-magic-link/:token` and `/push-approval`. If your app uses one of them itself, move the screens with `pathPrefix`, such as `pathPrefix="/auth"` for `/auth/signin`. Your server must answer these addresses with the app's page. An app with a hash router sets `signInRequired={false}`.
- **`${origin}/`, with its slash, must be one of the app's redirect URLs.** Social and hosted sign-in, emailed codes and links, and password reset come back there. If they come back to another page, set `redirectUrl` and register its full address. An app served under a path sets both, such as `pathPrefix="/app" redirectUrl="/app/"`.

### Added

- **`PassflowProvider` takes five props for the sign-in it asks for.** The last four have an effect only while `signInRequired` is on.
  - `signInRequired`, default `true`.
  - `signInPage`, `"in-app"` (default) or `"hosted"`. With `"hosted"` a signed-out user goes to Passflow's own sign-in page and comes back. That page needs `https` or localhost, and does not work for an app that gets its tokens in cookies or has a client secret. An invitation is still accepted in the app.
  - `redirectUrl`, default `/`: the page of your app where a sign-in outside it comes back, and where a user who asked for no page ends.
  - `pathPrefix`, default none: where the sign-in screens are.
  - `relyingPartyId`, default the page's host name: the domain passkeys belong to, for ones registered for a parent domain.
- **`TenantMembersPage` lets an owner or admin manage the people in one tenant.** They see the members and their roles, invite someone by email or with a link, change a role, remove a member, and resend, copy or cancel an open invitation. Anyone else sees that they can't manage the members. The page draws the whole window, so give it a route of its own. `TenantMembers` is the same content for a page of yours. Both take `tenantId`, `title` (default "Members") and `invitationUrl`, the address a copied invitation link opens. By default the link opens the provider's own invitation screen, or with `signInRequired={false}` it is the server's link.
- **`useTenantMembers(tenantId)` and `TenantMembersView` are for your own members page.** The hook reads the lists and runs the actions, and the view draws the card from a typed `state`. Their types are exported too.
- **The components `FieldSelect` and `WindowCover` are exported:** a select field that looks like the other fields, and the surface over the whole window that the provider uses.
- **`LoginAlert` takes `align`** (`"center"` by default, or `"start"`) **and `standing`** (default `false`), which keeps an empty `info` status in the page so that screen readers announce a text that arrives later.

### Changed

- **`redirectUrl` replaces `successAuthRedirect`** on `PassflowFlow`, `SignIn`, `SignUp`, `ResetPassword`, `VerifyChallengeOTP`, `InvitationJoin`, `TwoFactorVerifyFlow` and `TwoFactorSetupFlow`. The old name still works and is deprecated. When both are given, `redirectUrl` wins.
- **A step-up that needs a new sign-in uses the sign-in the provider asks for,** and then opens the same page again. `upgrade.onSignInRequired` still wins. With `signInRequired={false}` nothing changes.
- **"Sign in again", after a hosted sign-in that failed, shows "Taking you to sign-in" with a busy button while the browser leaves,** also with `signInRequired={false}`. Before, the screen stayed as it was. If the user stops the browser on the way, the page needs a reload.
- **The title of a dialog has the dialog's text colour,** in the step-up, in the rename of a key and in your own `DialogTitle`. Before, it took the colour an app gives its own `h2`, and could be close to white on the white dialog.
- **`DialogContent` has a background and a text colour of its own, those of a login card.** Before, it had neither: the page showed through, and its text took the colour of the app's page. A `className` with colours of your own still wins; set both the background and the text colour there.
- **Titles of the login screens keep their letter spacing in an app that sets one for its own `h1` or `h2`.**

### Fixed

- **On React 18, a sign-in that comes back with tokens in the address ends on the page it started on** also when that page is under the path of a `PassflowFlow` that your app mounts itself. Before, the address stayed on the flow's sign-in.

## [0.66.4] - 2026-12-27

Needs the same `@passflow/core` and server as 0.65.0.

### Added

- **`setupErrorMessage` is exported:** "This service is not set up correctly. Contact its administrator.", for a hosted page that shows this error itself.

### Fixed

- **`usePushApproval` reads a request again when `challengeId` becomes `null` and then the same id.** Before, the view stayed `invalid`. An answer that arrives while there is no id is dropped.
- **The bank-lock keys keep the typed key name until a key was added.** Before, the name was lost when the browser's key prompt was closed, the server refused the key, or the removal of a key was opened, and the next try added the key without it. If you make the `state` of `BankLockKeysView` yourself, without `bankLockKeysScreen`, set the new optional `added` to `true` after a key was added: it empties the field.
- **An application name of only spaces counts as no name on the line "Continuing…",** shown while a sign-in is handed over to your application.

## [0.66.3] - 2026-12-27

Needs the same `@passflow/core` and server as 0.65.0.

### Fixed

- **`useBankLockRequest` drops an answer that belongs to another change.** When `tenantId` or `requestId` changed while a signature, a veto or a withdrawal was running, its late answer showed on the new change, with the other change's data and buttons. A step-up that was open for the old change now sends nothing once it ends. A component that uses the hook no longer needs a `key` made of both ids.
- **`usePushApproval` drops an answer that belongs to another request.** When `challengeId` changed, or the request was read again, while an approval or a refusal was running, its result showed as the state of the request on screen.
- **The page that approves a sign-in from an emailed link starts afresh when the link's request changes.** Before, the details of the first request could stay on screen while a click answered the second.
- **`UserRecovery` and `useUserRecovery` start afresh when `userId` changes.** Before, one user's one-time code, confirmation, result or error stayed on the next user's card.
- **The logo's alt text names your application on every screen.** The screens for a forgotten password, the emailed or texted code, the sent link and the passkeys said "Service logo" also when the application has a name in Login Appearance.
- **An application name of only spaces counts as no name on the consent page and on the button "Return to the service".**
- **A long application name without spaces stays inside the card of the closed sign-up page.** Before, it ran out of the card on a phone.

## [0.66.2] - 2026-12-27

Needs the same `@passflow/core` and server as 0.65.0.

### Added

- **The mapping that `BankLockKeysPage` and `BankLockRequestPage` use is exported,** so an app that shows `BankLockKeysView` or `BankLockRequestView` inside its own page no longer writes it, or the texts, itself. `bankLockKeysScreen` and `bankLockRequestScreen` turn what `useBankLockKeys` and `useBankLockRequest` return into the view's `state`. `bankLockKeysTitle` and `bankLockRequestScreenTitle` give the title, and `formatBankLockTime` writes the times. The types `BankLockKeysScreenInput`, `BankLockRequestScreenInput` and `BankLockFailure` are exported too. The README has a complete example for each view.
- **The type `BankLockViewLink` is exported,** next to `BankLockViewAction`.

### Changed

- **The closed sign-up page has the title "Registration not available" and names your application.** It says "Acme is not accepting new registrations.", with the application name set in Login Appearance, or "New registrations are not accepted here." when there is none. The subtitle is gone. Before, the title was "Sign up" and the text "Registration is not possible in this app."
- **Texts that end users read say "service" where they said "app" or "application".** A test or a translation keyed on an old text needs the new one. The changed texts:
  - "This service is not set up correctly. Contact its administrator."
  - "This service does not allow the address it was asked to return to. Contact your administrator."
  - "Start the sign-in from the service", with "Open the service you want to use and sign in from there."
  - "We couldn't continue this authentication request. Return to the service and try again."
  - "Go back to the service to sign in." and "Start again, or go back to the service and sign in there.", for a sign-in request that is over. Its button is "Return to the service" when the application has no name.
  - "You need an invitation to create an account here."
  - "You already belong to this workspace. Open the service and sign in there."
  - "This sign-in belongs to another service. Start again from the service you want to use."
  - "Sign-in to this service is paused. Contact its administrator."
  - "Your new password is saved. Go back to the service and sign in with your new password."
  - "This service will receive", on the consent and device pages.
  - On the device page: "This sign-in method is turned off. Go back to your device and sign in another way.", "The service that asked you to sign in is no longer available. Start again from your device." and "This browser can't use a passkey for this sign-in. Open this page on another device, or go back to the service and start again."
  - "This service can't confirm it's you.", on the bank-lock keys page.
  - "This service can't email a reset link.", in `UserRecovery`.
  - On the consent page: "Choose what this service may use, then allow or deny.", "This service is not requesting access to any of your data." and, when the application has no name, "Returning you to the service."
  - "This consent link is missing required information. Please return to the service and try again." and "We could not load this consent request. Please return to the service and try again.", in `useConsent`.
  - The row "Service" on the pages that approve a sign-in, by push or by an emailed link. It was "Application".
  - "Service logo", the alt text of a logo when the application has no name. It was "Application logo". A name of only spaces counts as no name.

### Fixed

- **The "Signed by" row of a held change shows a signer who has no email,** by the user id. Before, that signer was missing.
- **"Remove" on the bank-lock keys and the links of the bank-lock views are at least 24px high,** the target size WCAG 2.2 asks for.
- **`BankLockRequestPage` starts afresh when `tenantId` or `requestId` changes.** Before, an answer that arrived late for one change could show on the next, for example the hash to sign. If you use `useBankLockRequest` in a component of your own, give that component a `key` made of both ids, as the README example does.

### Left out of the 0.66.0 entry

- **Since 0.66.0, `PushEnrolment`, `BankLockKeysPage` and `BankLockRequestPage` wait for the app settings before they show their content.** Until then they show their loading state. The bank-lock pages did not request the settings before. A failed request does not hold the pages: they then work without the settings. A request that never answers keeps them on loading.

## [0.66.1] - 2026-12-27

Needs the same `@passflow/core` and server as 0.65.0.

### Fixed

- **The button on the screen for a sign-in request that is over works again after the browser's Back.** Before, "Return to <app name>" or "Start again" could stay disabled when the browser restored the page as it was left.
- **The sign-in button for X says "X".** It said "Twitter". GitHub, GitLab, HubSpot, LinkedIn and TikTok are spelled as those companies spell them.
- **The button of the server's own OpenID Connect provider says "Another account" and has an icon.** It said "Oidc" with an empty icon.

A test that finds a provider button by its exact name, such as `google`, now needs `Google`.

## [0.66.0] - 2026-12-27

Needs the same `@passflow/core` and server as 0.65.0.

### Breaking

- **`PushEnrolment`, `BankLockKeysPage` and `BankLockRequestPage` now draw the whole page,** as the login screens do: the app's logo, the title, a centred card and "Powered by Passflow". They take the full height of the window, have their own `<main>` and `<h1>`, and set the app's theme on the page. Give each a route of its own and remove any layout, `<main>` or heading around it. To keep the content inside a page of your own, use `PushEnrolmentView`, `BankLockKeysView` or `BankLockRequestView` with `usePushEnrolment`, `useBankLockKeys` or `useBankLockRequest`. The views look as before, but a view only draws the `state` you pass. The SDK does not export the mapping its own pages use, so your app writes it itself: from the `status` of `usePushEnrolment`, or the `phase` of `useBankLockKeys` and `useBankLockRequest`, to the view's `state`, with every text that state carries. The README has a complete example for `PushEnrolmentView`. On the server the three pages now render nothing and appear after hydration, as the login screens do.

### Added

- **`BankLockRequestPage` takes `keysHref`,** the address of your keys page. A user who signs without a bank-lock key gets the link "Add a bank-lock key".
- **`BankLockKeysPage` takes `backHref`,** the address of the held change. The page then shows the link "Back to the request", also when the keys could not be loaded.
- **A held invitation says who is invited and with which role,** in a row of its own.

### Changed

- **The closed sign-up page says "Registration is not possible in this app."** Before, it said "This app does not create new accounts."
- **A code of fewer than six boxes under a label is as wide as six boxes.** A four-digit code fills the row, where it left a gap on the right.

### Fixed

- **The invitation page of the hosted login names the new account when another person signed in in the meantime.** Accept joins nobody and says "Your sign-in changed. Check the account before you accept." The next Accept joins the account it names. Before, the page asked to be opened again and did not say who was signed in.
- **"Try again" on a status screen has the focus when it appears,** such as on "Sign-in stopped" of the device page, so Enter works at once.

## [0.65.6] - 2026-12-27

Needs the same `@passflow/core` and server as 0.65.0.

### Fixed

- **`TwoFactorChallenge` puts the focus back in the code field after a wrong code,** so the user can correct the code without a click into the field first. This covers the authenticator, emailed and texted codes, and the recovery code. The recovery code field now also has the focus when it opens, as the code boxes do.
- **`TwoFactorChallenge` shows the error of a wrong recovery code.** Before, the field became free again without a word. The error goes away when the user edits the code.

## [0.65.4] - 2026-12-27

Needs the same `@passflow/core` and server as 0.65.0. The screen for a sign-in request that is over needs a server that names the reason in its answer; with an older one the page behaves as before.

### Changed

- **An approval link that expired says where to start again:** "This link expired. Start again from the page where you signed in." Before, it said only "Start again."

### Fixed

- **A login page opened with an OIDC sign-in request that expired, was already completed or is unknown says so, instead of showing a form that cannot work.** When the server sends the app's address, the one button is "Return to <app name>": the app gets `login_required` with its `state`, and can start a new sign-in. Otherwise the button is "Start again". Nothing goes to the app before the click, also with `prompt=none`.
- **When the request ends while the sign-in or sign-up form is open, the refused attempt reloads the page to that screen.** "Resend email" and "Start again" on the page that waits for an emailed link do the same. Before, the only way on was a sign-in without the request, so the user never got back to the app.

## [0.65.3] - 2026-12-27

Needs the same `@passflow/core` and server as 0.65.0.

### Changed

- **Custom CSS: the card of the emailed or texted code screen has a new size since 0.65.2.** `passflow-verify-otp-container` is at most 384px wide (`--passflow-surface-width`) and no longer grows with its content. The gap between the address and the code, and the padding under the code, are 24px. Before, they were 56px. The label, the boxes and the error start at the left edge. Before, they were centred.

### Fixed

- **"Resend" on the emailed or texted code screen puts the focus back in the empty code field.**
- **A late answer about an earlier code no longer marks the field as wrong after "Resend" or an edit.** `usePasswordlessComplete()` shows no error of a check that a later `fetch()` or `reset()` replaced.
- **The icon of a disabled button is grey in high contrast,** like its text.

## [0.65.2] - 2026-12-26

Needs the same `@passflow/core` and server as 0.65.0.

### Changed

- **The error of `UpgradeDialog` is a box that starts under the code field's left edge,** as on the second-factor screens. Before, it was a centred line.
- **`TwoFactorChallenge` draws "Enter the verification code" as the label of the code boxes,** so the label, the boxes and the error start at one left edge. Before, the boxes were centred. The error goes away when the user edits the code.
- **Custom CSS: the classes `passflow-verify-otp-error` and `passflow-verify-otp-error-text` are gone.** The error of the emailed or texted code screen now has `passflow-form-error` and `passflow-form-error-text`.

### Fixed

- **A wrong emailed or texted sign-in code says that the code is wrong,** with the server's text, and the user can correct it. Before, the screen said that the verification request is no longer available. `usePasswordlessComplete()` gives the same text for a payload with `challenge_type: 'otp'`. A code from an opened link keeps its text.
- **The error goes away when the user edits the code.** Before, it stayed until the next check.
- **"Resend" empties the code field.** Before, the old code was sent again for the new request, which used one of its attempts.
- **The address, the code boxes and the error of that screen start at one left edge, and a long error no longer widens the card.**
- **The selected code boxes have a thicker outline while the code is marked wrong.** Before, a click or a selection showed no change, so the field looked locked.
- **The hint of "Resend email" on the magic-link screen says that a new link can be requested.** Before, it said a new code.

## [0.65.1] - 2026-12-26

Needs the same `@passflow/core` and server as 0.65.0.

### Fixed

- **The Apple, GitHub and X (Twitter) logos on the provider buttons show in the dark theme.** They now take the button's text colour in every theme. Before, they were black on dark grey.
- **Everything in a `Button` with `variant='provider'` takes `--passflow-federated_button_text_color`,** also bare text and the spinner. Before, only the provider's name did. If your app sets `--passflow-federated_button_background_color`, set the text colour too.
- **Icons that take the text colour, such as the key on the passkey button, show in the high-contrast mode of Windows.** Before, that mode hid them.

## [0.65.0] - 2026-12-26

Needs the same `@passflow/core` and server as 0.64.0. The two changes below need Passflow server v0.185.0 or later. With an older server both screens stay as in 0.64.1.

### Added

- **The consent screen says which product a redirect address belongs to.** When the server (v0.185.0 or later) sends `known_as` for an unverified client, a grey line under the address says "This address belongs to <product>". It is not a verification. The server then leaves out the "not verified" sentence, but still warns about a look-alike name or a reported phishing address.

### Fixed

- **Reset password says "Password saved" when the user has to sign in from the app.** Passflow server v0.185.0 or later saves the password but sends no tokens when a client that registered itself asked for the reset. The screen now says "Your new password is saved. Go back to the app and sign in with your new password.", with no button to this page's own sign-in, and `useResetPassword()` has `isPasswordSaved` and the new `isSignInFromApp` true. Before, it said that the link is invalid.

## [0.64.1] - 2026-12-26

Needs the same `@passflow/core` and server as 0.64.0.

### Fixed

- **A hosted sign-in returns to the page it started on also when a `PassflowFlow` with `routerType="memory"` or `"hash"` is mounted.** The page is loaded in full. Before, the person was signed in but stayed on the app root, and with `"hash"` the start page was added after the `#`.

## [0.64.0] - 2026-12-26

Needs `@passflow/core` 0.59.0 or later 0.59 versions, and Passflow server v0.182.0 or later.

### Added

- **`PassflowProvider` has a `federatedSignInMode` prop: what a click on the Google button does.** `'native'` (default) opens the browser's account picker on every click. `'redirect'` redirects on every click, and nothing opens when the page opens. `'native-then-redirect'` opens the picker until one click's picker gave no token; later clicks redirect until the page loads again. In every mode a click redirects where the browser has no picker. It is read once, when the provider mounts.

### Changed

- **The default changes: a click on the Google button after the user closed the picker now opens the picker again.** Before, that click redirected to Google. For the old behaviour, set `federatedSignInMode='native-then-redirect'` on `PassflowProvider`.
- **`googleNative` is read once, when the provider mounts.** Before, a later change of the prop took effect.

### Deprecated

- **`googleNative`: use `federatedSignInMode`.** `googleNative={false}` still works and means `'redirect'`. When both are given, `federatedSignInMode` wins.

## [0.63.1] - 2026-12-26

Needs the same `@passflow/core` and server as 0.63.0.

### Fixed

- **A press on the passwordless or security-key button with an invalid email always shows "Invalid email" under the field.** Before, a press that left the focus in the field, as a touch browser may do, did nothing and showed no message. In an "Email or username" form the passwordless button now shows it for a username too, because a code or link needs an email address; before, it sent a request without an address, and the form asked to check the connection.
- **Spaces around a typed email or username are removed before it is sent.** Before, an "Email or username" form could send such an email as a username.

## [0.63.0] - 2026-12-26

Needs `@passflow/core` 0.58.0 or later 0.58 versions, and Passflow server v0.182.0 or later. The email address of a passkey sign-up needs server v0.183.0 or later. An older server ignores the address without an error, and the account has no email, as before.

### Fixed

- **"Sign Up with a Passkey" sends the email address typed in the form,** so the new account has it. An app that requires a proven email asks for the emailed code after the passkey, as after a password sign-up. Other apps can ask for it too, for example with an invitation; without a code the address stays unverified. Before, the address was dropped and the account had no email. An address that is not valid is now reported under the field before the passkey prompt opens. With an empty field nothing changes, and a typed username is still not sent.
- **A sign-up says when the account already exists:** "An account with this email already exists." with the link "Sign in instead", which keeps the app, the return address and the invitation. It shows on the password, passkey and security-key sign-ups and after a code sent by email; the text names a phone number or a username where that is the taken one. Before, the form showed a general error, such as "We couldn't create your account." Sign-in, password reset and the passwordless start do not change. If your app has its own screen with `useSignUp`: when the server refuses a code or its resend for this reason, the code step ends, and the error is in `error`, not in `emailCode.error`. The error has the new optional field `signInInstead`.
- **"Invalid email" also appears when a link of the sign-in or sign-up form is dragged and dropped** right after the address was typed. Before, it waited for the next click.
- **An invitation that the server refuses during the second factor ends that sign-in on every second-factor screen:** the screen says why and has one button, "Sign in", to the sign-in form without the invitation. Before, the person stayed on a screen where no code could work. The `onEnded` callback of the second-factor forms is also called with the new type `invitation_refused`, and gets the text for the user as its second argument. If your handler names its parameter type, add the new value. An exhaustive `switch` over `errorDetails.type` needs it too. The package now exports both types, `TwoFactorEndedType` and `TwoFactorErrorType`.
- **A broken or cut-off invitation link is named on the sign-in and sign-up forms, whatever the method:** "This invitation link is invalid or has expired." Before, the form showed its general error, such as "We couldn't create your account."

## [0.62.3] - 2026-12-26

Needs the same `@passflow/core` and server as 0.62.0. The texts for an expired invitation and for a company sign-in link opened again appear with a Passflow server later than v0.182.3; an older server sends other errors for them.

### Fixed

- **An expired invitation says so:** "This invitation has expired. Ask for a new one." Before, a sign-up or sign-in with it showed the general error.
- **An invitation that the server refuses during the second factor is named in the SDK's own words,** such as "This invitation link is invalid or has expired." Before, the code, passkey and recovery code screens showed the server's text, and the push and first-time setup screens showed a general error. The `failed` state of `usePushWait` has a new optional field `message` with this text.
- **A return to the sign-in page with a sign-in link that was already used or has expired says so:** "This sign-in link was already used or has expired. Start again." Before, the page showed the general error.

## [0.62.2] - 2026-12-26

Needs the same `@passflow/core` and server as 0.62.0.

### Fixed

- **The provider and SSO buttons stay readable under the pointer and with keyboard focus when a light theme gives them a dark fill.** Before, they turned light under a light label.
- **One mouse press on a button of the sign-in or sign-up form works while the email field holds an address that is not valid.** Before, "Invalid email" appeared during the press and moved the button away, so the press did nothing.
- **A sign-up or sign-in with an invitation that the server refuses says why, whatever the method:** the invitation is for another email address, is no longer valid, or is for a workspace the person already belongs to. Before, the form showed its general error, such as "We couldn't create your account." The invitation page outside the hosted login page shows the same texts.

## [0.62.1] - 2026-12-26

Needs the same `@passflow/core` and server as 0.62.0.

### Fixed

- **The provider and SSO buttons on the login screen stay readable on a dark theme under the pointer and with keyboard focus.** Before, they turned light under an almost white label.
- **Outlined, secondary and disabled buttons stay readable on a dark page when no Passflow theme is set,** such as "Try again" in `TwoFactorPreferredMethodForm`. Before, a page with `color-scheme: dark` gave them dark text and no fill. Without a theme they now have their light look on every page. If your page sets its own dark `--passflow-*` colours, also set `--passflow-color-scheme: dark`.
- **The hosted invitation page names no account when the server sends one that is not text.** Before, it could show an error page.

## [0.62.0] - 2026-12-26

Needs `@passflow/core` 0.57.0 or later 0.57 versions, and Passflow server v0.182.0 or later. For an older server stay on 0.60.4.

The section of rc.1 below lists the other changes since 0.61.0.

### Added

- **The hosted invitation page and the consent screen say which account is signed in,** in full: the email, else the username, the phone or the name. It needs a server that sends `account` with the session and the consent request. Without it, both screens stay as they were. When another person signs in in another tab, the invitation page names nobody.
- **Outside the hosted login page, the invitation page also names an account that has no email,** by the username, phone or name in its ID token. Before, it said only "You're already signed in."

### Changed

- **The ways back to a new sign-in, such as "Start again" and "Back to sign in", also drop `type`, `challenge_type` and `create_tenant` from the address,** so a new sign-in does not take them from the attempt before. If your app puts a parameter of its own with one of these names on the sign-in address, it is dropped too.
- **Types: `UseRecoveryCodesByCodeReturn` has a new required field `codeDigits`,** the length of the code that was sent. `UpgradeDialogCodeSent` has a new optional field `digits`. A mock or an object of your own of the first type needs the new field.

### Fixed

- **Outlined, secondary and disabled buttons follow an app's dark theme.** Before, outlined and secondary buttons stayed white on it. The buttons follow the theme that the app settings choose. The page around them keeps its own `color-scheme`. An app with no dark theme of its own gets the server's default one, which looks light: for a user on a dark system, a secondary button's label is then in the text colour instead of blue, and a disabled button has a light tint.
- **The hosted invitation page no longer asks "Continue with this account, or switch accounts?" when the sign-in changed or could not be checked.**

## [0.62.0-rc.1] - 2026-12-25

Needs `@passflow/core` 0.56.0-rc.13 or later 0.56 versions.

Needs a Passflow server that sends an ID token for the `openid` scope and `token_delivery` in the app settings, also for JSON apps: without the ID token, `useUser()` has no email there.

### Changed

- **An approver who refuses a held change sees Reject.** On `BankLockRequestPage` the button and its confirmation say **Reject** for an approver. The person who asked for the change still sees **Withdraw**.
- **The invitation text on sign-in and sign-up says what happens.** It reads "Signing in accepts the invitation." or "Creating your account accepts the invitation." Before, it promised an invitation page that does not follow.
- **A sign-up without an invitation, on an app that needs one, says "You need an invitation to create an account in this app."** Before, it showed the general error.
- **The code screen says "We sent a code to your email address" (or "phone number") and "Didn't receive a code?"** Before, it said "We sent OTP code to your email address" and "Don't receive a code?".

### Fixed

- **An emailed or texted second-factor code can have 4 to 8 digits.** The code boxes follow the length that the server says at sign-in, in the step-up dialog and for recovery codes, also after a new code is sent. Before, they always took six digits, so a code of another length could not be used. A server that does not say the length gets six boxes.
- **The email or phone button on the code screen goes back to the form that asked for the code.** Opened directly, with no form behind it, the screen goes to sign-in. So does a screen reloaded in an app that passes `location` and `navigate`. `VerifyChallengeOTP` used on its own takes `signInPath` for that and falls back to `signUpPath`. The hosted login page (`hostedSession`) is unchanged.
- **A sign-in or sign-up with a phone number ignores an email that an earlier attempt left in the URL.** Before, after "Start again" on an emailed link or "Back to sign in" from the second factor, the code screen showed the old email, and **Resend** sent a code to it.
- **The label of the "email or username" field on Forgot password focuses its field.**
- **`FieldPhone` takes a whole number that is pasted or filled in at once.** With a leading `+` it picks the country. Without one, only a number of the selected country works.
- **`FieldPhone` calls your `onPaste` first,** and leaves the field alone when you prevent the default. `onChange` always gets a real event.

## [0.61.0] - 2026-12-25

Needs `@passflow/core` 0.56.0 or later 0.56 versions, and Passflow server v0.182.0 or later. For an older server stay on 0.60.4.

The code is the one of 0.61.0-rc.10. The sections of rc.1 to rc.10 below list every change since 0.60.4. This one names what to check when you upgrade.

### Breaking

- **Every user signs in again once the server is upgraded to v0.182.0.** It refuses the refresh tokens issued before.
- **`useUser` reads `email` and `phone` from the ID token only.** Without the `openid` scope there is no ID token, so both are empty. If you set the app's default scopes on the server, put `openid` in the list.
- **React no longer adds the `id` scope,** and the server refuses it. Remove it from your `scopes`.
- **`useAppSettings().scopes` is `undefined` when none are configured.** It was `[]`.
- **A hosted sign-in starts at `/oidc/authorize` and comes back with a code, also with PKCE off.** For an app with PKCE off, check the list under "Changed" in rc.9. `passflow.authRedirectUrl()` is gone: use `startHostedSignIn(passflow)`.
- **An error in the address after a redirect shows a fixed English text for its id,** never the `message` in the address.
- **`useSignInEnding` has new endings:** `start-from-app`, `session-error`, `joined-signed-out`, `joined-refused` and `setup`. A `switch` with no default needs a case for each.
- **If you render `LoginScreen` yourself,** the `scopes` field of `LoginScreenNotice` and `LoginDeviceApprovalState` is now `choices`.

### Added

- **Cookie apps:** the server keeps the access and refresh tokens in HttpOnly cookies. Hosted sign-in does not work for them yet. See "Cookie apps" in the README.
- **`hostedSession`,** only for the login page that the Passflow server itself serves.
- **`useMembership()`:** the signed-in user's tenants.
- **The consent and device pages list the claims each scope releases.** The device page has scope switches.
- **Sign-up follows the app's registration flags.**
- **`LoginButton` can open the hosted sign-up page,** and it shows when a sign-out fails or the app is not set up.

## [0.61.0-rc.10] - 2026-12-24

Needs `@passflow/core` 0.56.0-rc.13 or later 0.56 versions.

Needs a Passflow server that sends an ID token for the `openid` scope and `token_delivery` in the app settings, also for JSON apps: without the ID token, `useUser()` has no email there.

### Fixed

- **PKCE off: a signed-in person who accepts an invitation through SSO again now arrives at the invitation's address.** Before, they joined but stayed on "You're signed in" when their identity provider did not ask them to sign in again.
- **PKCE on: after a refused social or SSO sign-in with an invitation, the hosted login no longer opens the invitation's address by mistake.** Before, that could happen when the person then signed in in another tab and opened the sign-in page again in the first one. The address got a `joined_tenant_id` although nobody had joined.

## [0.61.0-rc.9] - 2026-12-24

Needs `@passflow/core` 0.56.0-rc.13 or later 0.56 versions.

Needs a Passflow server that sends an ID token for the `openid` scope and `token_delivery` in the app settings, also for JSON apps: without the ID token, `useUser()` has no email there.

### Added

- **`LoginButton` can open the hosted sign-up page:** pass `authRedirectOptions={{ prompt: 'create' }}`. The option is new in core.
- **The hosted login names the joined tenant:** after an accepted invitation it opens the invitation's address with `joined_tenant_id=<tenant id>` added. It is a hint, not proof: see the README.

### Changed

- **From core: a hosted sign-in starts at `/oidc/authorize` in every app mode.** Before, an app with PKCE off went to the `/web` login page and got its tokens in the URL. Now it comes back with a code, as an app with PKCE on does. Check these for an app with PKCE off: the page is on `https` or localhost, it may call the Passflow server (`connect-src` in your CSP), `${origin}/` or your `redirectUrl` is registered exactly and is on the origin of the page that starts the sign-in, and no code of yours reads tokens from the URL.
- **From core: `passflow.authRedirectUrl()` is gone.** Use `startHostedSignIn(passflow)` or `passflow.authRedirect()`.
- **From core: a session whose refresh token the server refuses ends at once, in every tab,** with `SessionExpired` and reason `refresh_failed`. Before, one tab ended after 20 seconds with `successor_timeout`. A server that is down or busy (5xx, 429) still signs nobody out.
- **From core: Firefox no longer reports an `Error` event for a request it cancelled because the page was left,** for example when a hosted sign-in goes on to its start page.
- **The console says why a hosted sign-in was refused when the app is not set up for it.** It is one line with core's code and message, for example `[passflow] CONFIDENTIAL_CLIENT: …`. `startHostedSignIn` still rejects with the same error. `useAuthCloudRedirect` still shows nothing on the page: it reports only through core's `Error` event and the console.
- **In token-exchange mode the step-up no longer needs PKCE on.** Before, an app with PKCE off saw "Verification is unavailable".
- **The screen for a join that ended the session has a second sentence:** "If your password no longer works, choose Forgot Password."
- **The hosted sign-in form says when a social or SSO sign-in with an invitation failed and the person has not joined yet,** and asks them to open the invitation link again. An invitation that is for another address, no longer valid, or for a role the person already has gets its own text. An invitation without a `redirect_url` keeps the general text.
- **After an accepted invitation whose address the app does not allow, the hosted login says "You've joined the workspace".** Before, it said "We could not finish your sign-in". It still says that when it cannot be sure that the person joined, for example after a social sign-in with PKCE off.

### Fixed

- **On the hosted login a social or SSO sign-in with an invitation ends at the invitation's address again.** Before, the person stayed on "You're signed in".
- **`useSessionExpired` and `useAuth().isSessionExpired` clear when the user signs in again in another tab.** Before, they could stay true in this tab.
- **The step-up dialog no longer asks for a code it cannot use.** With tokens in the page and no refresh token, it says "This app is not set up correctly. Contact its administrator." Before, it asked for the code and then failed.
- **A hosted sign-in that the app is not set up for now says so.** A confidential app, a page on plain `http` that is not localhost, and an app with no app id show "This app is not set up correctly. Contact its administrator." in `LoginButton`, and in the step-up dialog when it sends the user to a new hosted sign-in. Before, nothing happened on the screen.
- **"Sign in again" after a failed hosted sign-in shows the same text when the app is not set up,** and the button goes away. Before, the click did nothing. After any other failure the button stays, so the user can try again.
- **In token-exchange mode the step-up dialog shows that text too.** Before, it said "The sign-in page for extra verification can't be opened." for every failure.

## [0.61.0-rc.8] - 2026-12-24

Needs `@passflow/core` 0.56.0-rc.9 or later 0.56 versions.

Needs a Passflow server that sends an ID token for the `openid` scope and `token_delivery` in the app settings, also for JSON apps: without the ID token, `useUser()` has no email there.

### Changed

- **An app now picks up later 0.56 versions of `@passflow/core` without upgrading `@passflow/react`.** The dependency is `^0.56.0-rc.9` instead of an exact version.
- **From core, cookie apps only: when another user signs in in another tab, this tab signs out.** `SessionExpired` comes with reason `identity_changed`. `logout()` in this tab then ends only this tab, not the other user's session.
- **From core, cookie apps only: in a tab whose session has ended, the client's signed-in calls and the requests through `withAuth`, `attachAuth` and `createClient` send nothing.** They fail with 401 `error.api.request.token.invalid` until a new sign-in in that tab, and so does `setTokens()` without an `id_token`. `withAuth`, `attachAuth` and `createClient` still send a request with its own `Authorization` header or to an origin that is not listed. They also send, without the session, when nobody has signed in or after an ordinary sign-out, until a user signs in in another tab.
- **In a cookie app the step-up dialog says "This app is not set up correctly. Contact its administrator."** when only a new sign-in can meet the step-up, or the user clicks **Sign in again**, and no `PassflowFlow` is mounted. Hosted sign-in does not work there yet. Pass `upgrade.onSignInRequired` to send the user to your own sign-in page.

### Fixed

- **A request that fails after a passed step-up shows its own error.** When the server refused the repeated request, or it got no answer, the dialog stayed open and said "Verification could not be completed". Now the dialog closes, the caller gets the request's error, and `useUpgrade().status` is `idle`. For example, the bank-lock keys page shows why a key was not added.
- **Cookie apps: "Turn on" on the sign-in approvals card asks and sends nothing in a tab whose session has ended.** When another user had signed in in another tab, it could turn approvals on for that user. Now the browser does not ask for notification permission, and the card says "We couldn't turn on sign-in approvals."
- **The step-up dialog closes when the session ends in its tab.** Before, it stayed open and asked for a code, for example when another user had signed in in another tab of a cookie app. In a cookie app it also does not open after that: a step-up that starts later settles as cancelled: `elevate()` gives `null`, and a request gets its own answer or error.

## [0.61.0-rc.6] - 2026-12-24

Needs `@passflow/core` 0.56.0-rc.5 (pinned exactly).

Needs a Passflow server that sends an ID token for the `openid` scope and `token_delivery` in the app settings, also for JSON apps: without the ID token, `useUser()` has no email there.

This release supports cookie apps: the server keeps the access and refresh tokens in HttpOnly cookies, and the page has only the ID token. Hosted sign-in does not work for them yet. See "Cookie apps" in the README.

### Breaking

- **An error in the address after a redirect shows a fixed text for its id, in English.** The `message` in the address is never shown, because anyone can write it into a link. An id without a text of its own shows the general redirect error. Errors in an API answer still show the server's text for the same ids as before.
- **`useSignInEnding` has a new ending, `setup`.** A `switch` over the endings with no default needs a case for it. It means that the app is not set up for this page, so the screen has no "Try again".
- **From core, cookie apps only: hosted sign-in is refused** with `COOKIE_DELIVERY_NOT_SUPPORTED`. `LoginButton`, `startHostedSignIn` and `useAuthCloudRedirect` cannot sign a user in. Use `PassflowFlow` or `SignIn`.
- **From core, cookie apps only: a sign-out that the server refuses or that cannot reach it fails.** `useAuth().logout()` rejects, `useLogout().fetch()` resolves `false`, and the user stays signed in.

### Added

- **`LoginButton` shows an alert when a sign-out fails:** "We couldn't sign you out. Try again." It stays until the next click, or until the user signs in or out. A function child gets the same text as `error`, and `LoginButtonView` takes an `error` prop.
- **A setup error has one text: "This app is not set up correctly. Contact its administrator."** It shows for `error.api.app.cookie.requires.pkce`, `error.api.origin.not.allowed` and `COOKIE_DELIVERY_NOT_SUPPORTED`, in every app: on the sign-in screens, in the step-up dialog, on the sign-in approvals card and in `LoginButton`. Before, the person saw a general "Try again" text or the raw message.

### Changed

- **`isSignedIn` also follows token refreshes and restored sessions.** After an outage, a signed-in person could show as signed out until the next sign-in. `useUser`, `useMembership` and `useAuthLevel` follow a restored session too, and it clears `isSessionExpired`.
- **Settings that arrive while a federated or hosted sign-in comes back apply after it ends (without `hostedSession`).** The client from `usePassflow()` stays the same until then. If that client is not signed in afterwards, the return counts as failed and the page goes nowhere.
- **When a step-up needs a new sign-in and the hosted sign-in is refused with a setup error, the dialog says so.** Before, nothing happened on the screen.
- From core: `withAuth`, `attachAuth` and `createClient` resolve a relative address with the page's `<base href>`. The request that saves a new password goes with credentials.

### Fixed

- **`useLogout` ends its loading state after a failed sign-out.** `isLoading` stayed `true`, and `isError` stayed set after a later success.
- **Cancel in the second-factor setup keeps the rest of the URL.** So does the address button on the manual code screen, without the old `email`, `phone` and `username`. Before, both dropped all of it.
- **The bank-lock keys page says "Add the key on the Passflow page."** when the server takes new keys only there (`error.banklock.key.hosted_only`). Before, it showed a general error.
- **Opening the second-factor setup with no sign-in pending goes to sign-in inside the app, once.** Before, it could also load the page twice.
- **Turning on sign-in approvals in an app with `interceptFetch` no longer signs the user out after the extra verification.**
- **`usePasswordlessComplete` fails when the answer asks for an emailed code,** because no screen that uses it can ask for one. Before, it counted as signed in.

In cookie apps only:

- **A signed-in person who opens an invitation sees the join screen,** not the sign-in form.
- **`useAuthLevel` and `readAuthLevel` read the level from the ID token.** It was always None.
- **Sign-in approvals can be turned on.** The card registers the browser with the session cookie. If that cookie has expired, it refreshes the session once and tries again.
- **`SignOutFlow` with `passflow` asks the server to end the app's session before the hosted one.** If the first fails, the hosted session stays. `SignOutFlow` still does not work in a cookie app: use `LoginButton` or `useAuth().logout()`.
- **A sign-in answer with no cookies and no next step is an error on the same screen.** Before, it counted as signed in.
- **The address opened after a sign-in never carries the ID token.**

## [0.61.0-rc.5] - 2026-12-24

Needs `@passflow/core` 0.56.0-rc.4 (pinned exactly).

### Changed

- **The sign-in approvals card follows the server's device list.** It showed "on" for any push subscription in the browser, also another person's. Now it shows "on" only when the server lists approvals for the signed-in person in this browser, else **Turn on**. When the list cannot be read, the subscription decides, as before. This is one more request when the card opens, only in a browser with a subscription. Without `hostedSession`, a failed read is also reported as core's `Error` event.
- **Turning approvals off no longer cancels the browser's push subscription.** It ends the approvals of the signed-in person only. Another person who uses the same browser keeps theirs.
- **The approvals card warns before it replaces a subscription made through another app.** A browser registered through one app approves the person's sign-ins for every app that has push approvals on. When approvals are off for this person and the browser's subscription was made through another app, the card shows "Turning this on stops sign-in approvals for anyone else who uses this browser." above **Turn on**. The `idle` state of `usePushEnrolment` and `PushEnrolmentView` has a new optional `replacesOtherApp` for this.
- **"Go back" on the general error screen opens the sign-in form of the same flow, without the old error.** Inside `PassflowFlow` it went to `successAuthRedirect` or `/`. In browser and hash flows it loads the page. A second factor still owed is given up. An error your app passes itself shows again. Outside `PassflowFlow` nothing changes.
- `useSignInEnding` has a new ending, `joined-signed-out`. Only `hostedSession` uses it.
- **From core: the session ends at the first refused refresh when the server says that the access was ended.**

### Fixed

- **An old redirect error no longer follows the person to the next screen.** The links between sign-in, sign-up, forgot password, invitation and second factor drop `code`, `error`, `error_description`, `error_uri` and `message` from the URL.
- **"Sign In" on the forgot password page and "Back to sign in" on the reset page keep the rest of the URL,** such as `state` and `parent_challenge_id`. Before, they dropped all of it.
- **The device page works under a gateway prefix, where the app mounts `DeviceVerifyFlow` at that path.** On a path such as `/x/oidc/device` its requests now keep the prefix, and an existing session is never used without asking. See the README for the cookie path.
- **With `hostedSession`, turning approvals on checks the person again right before it registers the browser.** If the person changed while the request was prepared, nothing is registered.
- **With `hostedSession`, the bank-lock pages check the person before they add or remove a key, start a signature, veto or withdraw.** If the person changed or the session could not be read, nothing is sent and the page says so. "Try again" loads the page for the person signed in now.
- **With `hostedSession`, the bank-lock pages say when the person changed while the step-up dialog was open.** Before, the dialog closed with no message.
- **The step-up dialog on the bank-lock pages gets the server's whole challenge,** with its factor list when the server sends one.
- **With `hostedSession`, a join that ends the session says so.** The person sees "You've joined the workspace" and **Sign in again**, not "You're signed in".
- **With `hostedSession`, the approvals card gives the reason when no factor on the account can meet the step-up.** Before, it offered "Confirm it's you" again and again.

## [0.61.0-rc.4] - 2026-12-24

Needs `@passflow/core` 0.56.0-rc.3 (pinned exactly).

### Added

- **`hostedSession` on `PassflowProvider`, for the login page that the Passflow server itself serves.** The browser session is an HttpOnly cookie and React holds no tokens. It needs a Passflow server with the hosted session routes. Do not set it in a normal app; without it this mode is off. See "Hosted login page" in the README.
- **`useAuth()` returns `isSessionLoading`, `sessionError` and `retrySession`.** A page of your own uses them to wait for the session and to offer "Try again". Without `hostedSession` they are `false`, `undefined` and a function that does nothing.
- **In this mode a sign-in ends only at a checked address.** That is the address of an invitation or password reset the server accepted, else a page of the login page's own. For any other address the person sees "Start the sign-in from the app".
- **In this mode a signed-in person does not see the form again.** `prompt=login` in the URL shows it anyway, except over an address that is not allowed or a sign-in that is just coming back.
- **In this mode, joining a workspace and turning sign-in approvals on or off first check that the same person is still signed in.** If not, nothing is sent. If the person changed or the session could not be read, the page says "Your sign-in changed or could not be checked. Reopen this page." If the session has ended, the page goes to sign-in.
- `useSignInEnding` has two new endings, `start-from-app` and `session-error`. Only this mode uses them.

### Fixed

- **A federated return to the flow's root signs the user in.** With `PassflowFlow` on `/auth`, a return to `/auth#access_token=...` or `/auth#tfa_token=...` lost the fragment on the move to `/auth/signin`, and the person saw the sign-in form with no error.
- **A one-tap device approval stops for Approve when the sign-in answer has no `claims` list.** The page then cannot tell what the app will receive, so it shows the access and waits for **Approve**.
- **A claim listed twice under "This app will receive" names its resource,** such as "email (for Notes API)".
- **Screen readers announce the hint "Turn on at least one permission to continue."** when it appears.
- **The device page in passkey mode lists the access while it waits for Approve.** Before, it kept showing the passkey screen, with nothing to press.

## [0.61.0-rc.3] - 2026-12-23

Needs `@passflow/core` 0.56.0-rc.2 (pinned exactly, as in rc.1).

### Breaking

- **The consent and device pages need a Passflow server that sends `claims` and applies `granted_scopes` on the device approve.** An older server is not detected and not supported.
- **The read-only scope list on the device notice and approval screens is gone.** `LoginScreenNotice.scopes` and `LoginDeviceApprovalState.scopes` are replaced by `choices` (`LoginScopeChoicesProps`): the same scopes, now with switches and their claims.

### Added

- **The consent and device pages list the claims each scope releases.** A claim with a scope sits under that scope's row and is hidden while its switch is off. Every other claim (an access list, a claim the sign-in hook or a module adds, or a kind the page does not know) is listed under "This app will receive". A custom claim shows its description when it has one, else its name. No claim has its own switch.
- **An access list's `tenants` claim says which tenants the app gets.** "Only these tenants: <id>, <id>" while only `tenant:<id>` scopes are on, else "All your tenants". The text follows the switches on both pages.
- **The device page has scope switches.** Every requested scope starts on; a required scope stays on. Before sign-in the required flags come from the device info; after sign-in, the server's `required_scopes` decides. **Approve** sends `granted_scopes`: the scopes left on, in requested order.
- **The device page asks for an explicit Approve when sign-in changes what it showed.** When sign-in (or the second factor) returns a claim the page did not show, or the server requires a scope the person turned off, the one-tap and passkey shortcuts stop, show the full list and wait for **Approve**.
- With every scope switched off, **Allow** and **Approve** are disabled and the hint "Turn on at least one permission to continue." shows.
- The types `ClaimDisclosure`, `LoginClaim` and `LoginScopeChoicesProps` are exported.

### Fixed

- **Sign-up is closed when the app has no way left to sign up.** With `passwordless_registration_allowed: false` and only passwordless strategies, `/signup` shows "This app does not create new accounts." instead of an empty form, and the sign-in form hides its Sign Up link.
- **A one-tap device approval retried after an error signs in again.** It cannot approve as an account other than the one entered.

## [0.61.0-rc.2] - 2026-12-11

### Fixed

- **Sign-up follows the app's registration flags.** With `registration_allowed: false` the sign-in form hides its Sign Up link and `/signup` shows "This app does not create new accounts." with a link to sign in. With `passwordless_registration_allowed: false` the sign-up form offers no passkey, security key, emailed or texted code, or link. A missing flag means allowed.

## [0.61.0-rc.1] - 2026-12-11

Needs `@passflow/core` 0.56.0-rc.2.

The rc pins `@passflow/core` to exactly 0.56.0-rc.2 (no caret), so an app on this rc does not pick up the next core rc without upgrading React.

### Breaking

- **React no longer adds the `id` scope.** The server refuses it. The hosted-login hand-off default is `openid profile` (was `openid profile id`), and scopes found in the app's configuration, and a PKCE app's default scopes, get `openid` added instead of `id`. An `id` the app asks for itself is sent as asked, and the server refuses it.
- **`useUser` reads `email` and `phone` from the ID token only.** The access token carries no profile data, so there is no fallback to it; `id` is still the ID token's `sub`, else the access token's. `phone` is the ID token's `phone_number`. `phone` needs a scope that carries `phone_number`; core's defaults do not request one.
- **Server-configured default scopes are sent as they are.** Without `openid` in them there is no ID token, so `useUser().email` and `phone` and ID-token membership are empty, and an app on cookie or BFF token delivery is not recognised as signed in at all (core's `isAuthenticated()` needs the ID token there). Such apps need `openid` in the server's list.
- **`useAppSettings().scopes` is `undefined` when no scopes are configured** (it was `[]`). Use `scopes ?? []` where an array is needed.
- **A provider without `appId` that is given `scopes` keeps them.** `/settings` discovery no longer replaces them.

### Fixed

- **Core's default scopes apply when none are configured.** The sign-in and sign-up forms sent an empty scope list, which kept core's `DEFAULT_SCOPES` (`openid offline email profile tenant:all`) from applying. An empty scope list from the server is now treated as none.
- **`useUser().phone` is read.** It read `phonenumber`; the server writes `phone_number`.
- `useUser` also re-reads when the access token expires with no refresh token, and never returns the previous instance's user after the provider rebuilds its instance.

### Added

- **`useMembership()`**: the signed-in user's tenants (`UserMembership | undefined`) from core's `getMembership()`. It re-reads on every session change and after a join through `useJoinInvite` resolves.

### Changed

- Releases with a `-rc.N` version publish under the `rc` dist-tag and get a prerelease page; `X.Y.Z` publishes under `latest`; any other version is refused.

## [0.60.4] - 2026-12-11

Needs `@passflow/core` 0.55.0.

0.60.3 was tagged but never published: its release UI tests failed on screenshots that still showed the old wording. 0.60.4 carries the 0.60.3 wording below, with no other change to the package.

### Changed

- The recorded screenshots of the ten-browser setup screen and of the approval page after the third wrong number show the 0.60.3 wording. Two light screenshots of the approval page after a wrong number show the current "Wrong number. 2 tries left." wording. Tests only.

## [0.60.3] - 2026-12-11

Tagged, never published. Its changes ship in 0.60.4.

Needs `@passflow/core` 0.55.0.

### Changed

Wording only.

- **At ten browsers, the setup screen says what the limit is and how to free a place.** It now reads "The sign-in approval screen already opens in 10 browsers, the most allowed. Turn off sign-in approvals in one of those browsers to use this one." (`pushEnrolmentMessages.deviceLimit`; it was "You've reached the 10-browser limit. Turn off sign-in approvals in one browser first.").
- **The approval page says why the request ended after the third wrong number, and what to do next.** It now reads "Wrong number 3 times, so this request has ended. Start the sign-in again on the other device." (`pushApprovalLastTryMessage`; it was "No tries left. Sign in again."). The person reading it is on the approving device, so "Sign in again" pointed at the wrong place.

## [0.60.2] - 2026-12-10

Needs `@passflow/core` 0.55.0.

### Fixed

- **A disabled filled button reads on a dark theme.** Under a dark colour scheme, a disabled primary, warning or dark button (such as **Verify** in the step-up dialog before the code is whole) had a white label on a light grey fill. Its fill is now the theme's `--passflow-input-border-color` and its label `--passflow-secondary-text-color`, so the label reads and the button still looks unlike an enabled one. A light theme keeps the grey fill and white label. It uses CSS `light-dark()`, so it follows the page's `color-scheme`, as the warning button's dark fill does.

### Changed

Wording only.

- **A step-up the account cannot meet reads as a setup gap, not an error.** The step-up dialog's heading for it is "Extra security isn't set up" (it was "No usable verification method"). The sentence under it is unchanged.
- When the user's methods cannot be read, the dialog says "We couldn't load your account's security settings. Try again later." (`UPGRADE_FACTORS_UNAVAILABLE_DETAIL`; it was "We couldn't load your verification methods. Try again later.").

## [0.60.1] - 2026-12-10

Needs `@passflow/core` 0.55.0.

### Fixed

- **The device approval page asks for the authenticator code the way sign-in does.** Its second step was a separate screen with a plain text field. It is now the sign-in code screen. The page shows one box per digit when the server's device sign-in answer says how long the code is (`totp_digits`, 6 or 8), and the code submits on its last digit, once. When the answer does not say, the code keeps a text field that takes up to eight digits and **Verify** submits it; no length is guessed. That field keeps digits only, so a code pasted as "1234 5678" arrives whole. A recovery code keeps its text field. The field's id is still `second-factor-code` in all three cases.
- **The rest of that step matches sign-in too.** The account is a line of the heading ("Signed in as jack@example.com"), the hint sits above the card, a wrong code shows in the error box and empties the boxes, and the switch to the other factor is the link under **Verify**: "Lost your device? Use recovery code" and "Have your device? Use authenticator app". The "Checking the code…" line is gone: **Verify** reads "Checking…" while the code is checked.
- **"Use another way" is one control everywhere.** The step-up dialog drew its own button for it. It now shows the same line and link as the sign-in screens: "Can't use this method? Use another way". It still opens and closes the list of the other methods.

### Added

- `LoginSecondFactorState` takes `totpDigits` (`6 | 8`), and `useDeviceVerify` returns `secondFactorTotpDigits`, read from the device sign-in answer. `DeviceVerifyFlow` passes it on.
- The step-up dialog's challenge state takes `alternativesPrompt` beside `alternativesLabel`: the sentence before the link. Its default is "Can't use this method?".
- `LoginTwoFactorCodeFactor` has a new variant, `{ type: 'totp-any-length' }`: an authenticator code of unknown length, typed into a numeric text field that takes up to eight digits.

### Changed

Wording only.

- **A step-up that the account cannot meet says it is a setup problem.** "This action needs a security level that isn't set up for this account. Add a passkey on this device, or contact customer support."
- "The sign-in page for extra verification can't be opened.", "Extra verification isn't available right now. Try again later." and "This account is blocked. Contact customer support." replace the sentences that named the app or the deployment.
- Sign-in approvals that cannot be turned on read "Sign-in approvals aren't set up. Contact customer support."

## [0.60.0] - 2026-12-10

Works with `@passflow/core` 0.55.0, which passes any provider name to the SDK's token function. The `recaptcha_enterprise` provider needs a Passflow server that offers it; until then no app's settings name it.

### Added

- **reCAPTCHA Enterprise as an anti-bot provider.** When the app's settings (or a 403 from attack protection) name `recaptcha_enterprise` with a site key, `AntiBotCheck` loads `https://www.google.com/recaptcha/enterprise.js` once and gets each token from `grecaptcha.enterprise.execute` with the `passflow_auth` action, as the `recaptcha` provider does with reCAPTCHA v3. The CSP hosts are the same as for `recaptcha`.
- `AntiBotVendor` includes `'recaptcha_enterprise'`.

### Fixed

- Both reCAPTCHA scripts define `window.grecaptcha`. The `recaptcha` check now counts its script as loaded only when the classic `grecaptcha.ready` is there (enterprise.js puts its own on `grecaptcha.enterprise`), not when any `grecaptcha` is, so a page that already has the Enterprise script still loads `api.js`, and the other way round.

## [0.59.0] - 2026-12-10

Needs `@passflow/core` 0.55.0.

### Fixed

- **A refused code send keeps the sign-in going, whatever the server's reason.** When the server refuses to send a sign-in code (the first one, a switch to another method, or a resend) and its answer names the challenge (`challenge_id`, `suggested_method`, `alternative_methods`), the sign-in screen keeps that challenge, shows the server's message and offers the other methods. Before, this worked only for the monthly SMS quota and the send limit; any other refused 429 ended the sign-in, and other statuses lost the challenge in `@passflow/core`. A refusal that names no challenge is handled as before, and a sign-in that is over (expired, 2FA not enabled) still ends.
- `TwoFactorErrorType` has a new kind, `send_refused`, for such a refusal. It is not terminal and always carries `challenge`; its message is the server's.

## [0.58.2] - 2026-12-08

Needs `@passflow/core` 0.54.0.

### Fixed

- **The step-up dialog asks for one-time codes in code boxes, as sign-in does.** "Extra verification required" asked for the authenticator, emailed and texted codes in a plain text field. Emailed and texted codes now get six boxes. An authenticator code gets one box per digit when the step-up challenge says how many digits it has (`totp_digits`, which `@passflow/core` 0.54.0 passes on as `challenge.totpDigits`, on the hosted step-up too). When the challenge does not say, as older servers and the `WWW-Authenticate` header do not, the authenticator code keeps the text field, which takes up to eight digits, so no one is locked out by a guessed length. Recovery codes keep their text field.
- **The code boxes behave like the sign-in code screen.** The code submits on its last digit, once; Verify is still there and waits for the whole code. A wrong code or a newly sent one empties the boxes, and the field gets its focus back when a check or a resend finishes.
- `FieldOtp` takes a `testId`. The step-up code contract says which field to draw (`entry: 'boxes' | 'text'`); `entry` is optional on a text field, so a contract written without it still types and still draws a text field.

## [0.58.1] - 2026-12-08

Needs `@passflow/core` 0.53.0.

### Fixed

- **The signed-out device screens' buttons line up with the code box too.** On the device sign-in and device approval screens that ask for an email and password, "Approve" / "Sign In" and the passkey button under it were narrower than the code box and card above them. They now span the same width, as the signed-in screen does. `LoginCredentialsState` takes `actionWidth: 'card'` for this; its default is unchanged, so normal sign-in screens look the same.

### Changed

Wording only. Error ids, props and component APIs are the same.

- **Wrong-code messages say "Wrong code."** "That code isn't right…", "That code does not match…", "That code was not accepted…" and "Invalid code. Please check…" are now one family: "Wrong code. Try again.", "Wrong code. Check the code on your device and try again.", "Wrong code. Check the code we sent and try again.", "Wrong code. Check your authenticator app and try again.", "Wrong code. 2 tries left.", "Wrong recovery code." and, for push approval, "Wrong number. 2 tries left."
- **Device sign-in errors say what happened and one thing to do.** The messages that sent the user to "whoever set it up" or "whoever manages it" are gone. A turned-off method reads "This sign-in method is turned off. Go back to the app and sign in another way.", a blocked account "This account is blocked. Contact the app's support.", wrong credentials "Wrong email or password.", a passkey error "The passkey didn't work. Try again."
- **Device end screens say each thing once.** The failed and refused screens share the title "Sign-in stopped", and the message under it says why. The approved screen reads "Go back to your terminal." and "You can close this page."
- **The access list heading is "It will connect to"** in place of "Resources it will access", on the device approval and consent screens.
- **The CLI sign-in stories use the same wording**: "Sign In with a Passkey", "Waiting for your passkey…", "This sign-in expired", "Start again in your terminal."

## [0.58.0] - 2026-12-08

Needs `@passflow/core` 0.53.0.

### Added

- **Castle as a third device-risk provider.** When an app's attack protection settings list Castle (`attack_protection.castle.publishable_key`), sign-in and sign-up send a Castle request token in the `X-Passflow-Castle-Token` header, beside the Fingerprint and Stytch ids; the device page's sign-in sends it too. The agent comes from the `@castleio/castle-js` npm package, loaded as its own chunk only when Castle is on, so the page needs no third-party script origin. When the agent cannot load, rejects the key, or does not answer within three seconds, the header is left out and sign-in goes on.

## [0.57.3] - 2026-12-08

Needs `@passflow/core` 0.52.0.

### Fixed

- **Device sign-in buttons now line up with the card above them.** On the device approval, device code entry and device second factor screens, the primary button ("Approve this device", "Continue", "Verify") was narrower than the code box and card and stopped short of their right edge. It now spans the same width. `LoginActionStack` takes `width='card'` for this; its default is unchanged.
- **The device screens ask you to check the code once.** The instruction to compare the code with your terminal appeared up to three times. The app name is now only in the title, and the subtitle says it once: "Approve only if this code matches your terminal." when signed in, "Continue only if this code matches your terminal." when signed out. The line under the code and the "Approve this request to finish signing in on the device." hint are gone.
- **The passkey key icon shows in the dark theme on the CLI authentication and device passkey screens.** Their passkey button ("Authenticate with Passkey", and "Try again" after a passkey error) drew a white key that almost disappeared on the light button the dark theme gives it. Every passkey button now comes from one shared `LoginPasskeyButton`, whose icon takes the button's text colour.

### Changed

- `LoginDeviceApprovalState` no longer has `appName` or `appNameTestId`; the title names the app. `LoginScreenNotice` takes `appName` and `message` together or not at all, and shows its sentence only when given them. `LoginScreenChrome` has a new `titleTestId`, put on the heading; the device screens set it to `device-consent-app-name`, so tests that look for that id still find the app name.

## [0.57.2] - 2026-12-08

Needs `@passflow/core` 0.52.0.

### Fixed

- **The first "turn on sign-in approvals" in a browser always failed.** In a browser that had never registered the push service worker, `PushEnrolment` showed "This browser couldn't turn on notifications." and only **Try again** worked: the subscription was requested while the new worker was still installing, and the browser refuses a subscription until the worker is active. `usePushEnrolment` now waits for the worker it registered to activate before it subscribes; a worker that fails to install still shows the same error.

## [0.57.1] - 2026-12-07

Needs `@passflow/core` 0.52.0.

### Fixed

- **Passkey management on a Passflow server older than v0.159.1.** Such a server has no security key list, and its app settings leave out `security_keys`, which reads as `second_factor`, so the screen showed a Security keys section with "Could not load your keys. Try again later." under the passkeys. A 404 from the security key list now hides the Security keys section; any other failed read still shows the error. `useUserSecurityKeys` (and `useUserPasskeys`) return a new `isUnavailable`, true when the first read of the list answered 404; that read is not reported as an error.

## [0.57.0] - 2026-12-07

Needs `@passflow/core` 0.52.0. Narrowing the step-up factors needs a Passflow server that answers `GET /v2/user/2fa/methods?purpose=upgrade` with `reaches_acr_max`; with an older server the dialog offers the factors as before.

### Added

- **Step-up in token-exchange (BFF) mode.** The step-up dialog is now installed in token-exchange mode too, with or without `backend`. It says "Confirm it's you on the sign-in page" with **Continue** and **Cancel**; **Continue** starts the hosted sign-in with the challenge's `acr_values` and `max_age`, and the user repeats the action after coming back. An app with PKCE off gets "Verification is unavailable" with "This app can't open the sign-in page for extra verification." New optional `upgrade.stepUpRedirectUrl` (also `UpgradeProvider`'s `stepUpRedirectUrl`) sets where that step-up comes back to; default `${origin}/`, as for the hosted sign-in.
- Dialog states `no-factor` (`UpgradeDialogNoFactorState`) and `redirect` (`UpgradeDialogRedirectState`), with their Storybook stories. `UpgradeDialogUiState` takes an optional `redirect`, and `UpgradeDialogHandlers` an optional `onRedirect`. A `renderDialog` override with an exhaustive `switch (state.kind)` sees the two new kinds.

### Changed

- **The step-up dialog offers only factors the user holds.** A challenge without `available_factors` (such as a 401 from the app's own API or a bank-lock action) used to offer every factor the SDK supports, so a user without an authenticator app was offered one. The provider now asks the Passflow server for the user's methods once per step-up and offers those that reach the level. A user with none sees "To continue, set up a second factor for your account first." with **Close**. When the list cannot be read, the dialog says "We couldn't load your verification methods. Try again later." A Passflow server that answers the methods without `reaches_acr_max`, or has no methods route (404), leaves the factors as before.
- `renderDialog`: an empty factor list used to reach an override as the `unsatisfiable` state; it now arrives as `no-factor`.
- Bank-lock pages: the link to the request's `approval_url` (and the keys page's alert) now shows when the step-up answers that none can run in the app, not when the dialog is absent.

## [0.56.0] - 2026-12-07

Needs `@passflow/core` 0.51.1. Security keys need a Passflow server v0.159.1 or later; on an older server the app setting is absent, which reads as `second_factor`, and nothing new shows at sign-in.

### Added

- **Sign in and sign up with a security key.** When the app's `security_keys` setting is `sign_in` and the passkey strategy is on, the sign-in and sign-up screens offer **Sign In with a Security Key** / **Sign Up with a Security Key**. The user types the email, phone or username the screen asks for, then picks the key. A second factor, the emailed code step and PKCE go through the usual flows. With `off`, `second_factor` or no setting, nothing new shows. `useSignIn().fetch` and `useSignUp().fetch` take the operation `'security-key'` with core's security-key payloads.
- **Security keys in passkey management.** `Passkey` is now exported. It lists the user's security keys beside their passkeys, with add, rename and remove, unless the setting is `off`. New `useUserSecurityKeys` and `KeyList`. `Passkey` takes `relyingPartyId` (default: the page's host name); the misspelt `relaingPartyId` still works and is deprecated.
- The hosted-login parent covers security keys: `/auth/webauthn/register/*` and `/auth/webauthn/authenticate/*` get `parent_challenge_id`, and their redirect is followed.

### Changed

- `useUserPasskeys`: `isLoading` is true only while the list is first read. An add, rename or remove sets the new `isBusy` instead, and `failedAction` says which one failed. The list is read again after each action, and a failed action keeps the list.

### Fixed

- A passkey sign-in or sign-up the server answers with an emailed code now shows the email code step. Before, the screen acted as signed in with no session. The step has no **Resend**, because repeating a passkey request would prompt again; the Google sign-in's code step hides it for the same reason.

## [0.55.0] - 2026-12-06

Needs `@passflow/core` 0.50.1. Works with every Passflow server: one that does not read `relying_party_id` on a 2FA challenge uses the request's origin, as before.

### Added

- A passkey second factor is checked against the same relying party as the first factor's passkey. `PassflowFlow` passes its `relyingPartyId` (the hosted login's `?rpid=`, or the page's host) to the second-factor screen, which sends it as `relying_party_id` with the challenge request, a method switch and a resend. New optional props and options carry it where the second factor is used on its own: `TwoFactorVerifyFlow` and `TwoFactorChallenge` take `relyingPartyId`, and `useTwoFactorChallenge({ relyingPartyId })` takes it as an option (new export `UseTwoFactorChallengeOptions`). Without a value no field is sent, and the server uses the request's origin.
- The setup screens at sign-in (the email link, and the authenticator start, code and recovery-code steps) name the account being set up, **Signing in as h\*\*\*@example.com**, when the server's enrolment answer carries `account_hint`. The verify screens already did. `LoginScreen`'s `chrome` takes an optional `account` for this; a two-factor state's own `account` still wins. `useTwoFactorEnrollment` returns the hint as `accountHint`.

### Fixed

- `TwoFactorChallenge`: **Use Passkey** runs the browser's passkey prompt and verifies its answer. Before, it sent an empty answer and never asked the browser, so a passkey challenge could not be passed there. A passkey the server refuses shows the error under the button, as a refused code does, and the button works again.

## [0.54.0] - 2026-12-06

Needs `@passflow/core` 0.50.0. The bank-lock pages need a Passflow server v0.159.1 or later with the bank lock configured; on any other server they say "Bank lock is not available on this server."

### Changed

- **The step-up dialog is always on.** `upgrade={true}` and `upgrade={false}` are deprecated and ignored; an options object still configures the dialog. A boolean logs one warning outside production. What an existing app will notice: any call the Passflow server answers with a step-up challenge now opens the dialog, and the call is sent once more after the user verifies. Nothing changes when no challenge arrives. Before, this happened only with `upgrade` or `backend` set, and otherwise the call failed with the server's error. A call the user does not confirm now rejects with one of core's `Upgrade…Error` classes instead of a `PassflowError`. The one exception is token-exchange mode without `backend`: the dialog stays off there, because the SDK cannot store the stronger session.
- `useRecoveryCodesByCode`: a step-up dialog the user closes leaves the phase as it was and sets no error. A step-up that fails gives the `step_up` phase, as a refused call did before.

### Added

- `BankLockRequestPage` (`tenantId`, `requestId`): one held change for a signed-in user. It shows the tenant, the change and its hash as the server sent them, the wait before the change runs, and offers **Sign with security key**, **Veto** and **Withdraw** as the server's `viewer` field allows. The hash to sign is on screen before the security key is touched.
- `BankLockKeysPage` (no props): the user's bank-lock security keys, with add and remove.
- A veto and a key add need a recent sign-in with two-factor. The step-up dialog opens and the action is sent once more. A closed or failed step-up returns to the request or the key list with no message. In token-exchange mode without `backend`, the request page links to the Passflow page for that request, and the keys page shows one alert with the server's error id.
- On an origin the server does not allow for security-key ceremonies, the request page links to the request's `approval_url`.
- New exports: the components `BankLockRequestPage` and `BankLockKeysPage` with `BankLockRequestPageProps` and `BankLockKeysPageProps`; the views `BankLockRequestView` and `BankLockKeysView` with `BankLockRequestViewProps`, `BankLockRequestViewState`, `BankLockKeysViewProps`, `BankLockKeysViewState`, `BankLockKeyRow`, `BankLockDetailRow`, `BankLockViewAction`, `BankLockLoadingState`, `BankLockFailedState`, `BankLockConfirmState` and `BankLockOriginState`; the hooks `useBankLockRequest` and `useBankLockKeys` with `UseBankLockRequestResult`, `BankLockRequestPhase`, `UseBankLockKeysResult` and `BankLockKeysPhase`.

## [0.53.1] - 2026-12-06

Needs `@passflow/core` 0.49.3. Works with every Passflow server. On a PKCE app the join's tokens come from the code exchange; from Passflow server v0.156.0 that exchange continues the session, and on an older server it starts a new one (new `sid`).

### Fixed

- Accepting an invitation works on a PKCE app. The join sends a code challenge and exchanges the code it answers with. Before, every PKCE app's join failed with `error.api.pkce.code.challenge.empty`.
- When the join answers with an emailed-code step (an account whose address the server has not verified), the invitation screen asks for the code, as on reset-password, and continues to the invitation's redirect once the code is right. **Back to the invitation** leaves the step. Before, the screen went on to the redirect without the code, and the join never finished.

### Changed

- **Type change:** `useJoinInvite().fetch` now resolves `Promise<PassflowAuthorizationResponse | null>`: the join's answer (the session, or an emailed-code step to finish with `useEmailCodeStep`), or `null` on a failure. It resolved `Promise<boolean>`. Code that types the result as `boolean` or compares it with `=== true` / `=== false` must change. A caller that only tests it for truth (`if (await fetch(token))`) works as before, but must now check for an emailed-code step before it treats the join as finished.

## [0.53.0] - 2026-12-06

Needs `@passflow/core` 0.49.1. Emailed and texted codes at step-up need Passflow server src/v0.114.0 or later.

### Added

- The step-up dialog takes emailed and texted codes (`email_otp`, `sms_otp`). Under the code field one line says where the code went, for example "Code sent to j\*\*\*@e\*\*\*.com". **Send a new code** asks for another one: the line then reads "New code sent to …", or "Your code is still on its way" when the server kept the code it had already sent. A server before src/v0.154.0 always keeps a code that is still valid, so there **Send a new code** sends a new one only after the first has expired. A refused request shows in the dialog's error line, and the code sent before still works.
- `UpgradeDialogChallengeState`: `codeNotice`, `onResend` and `errorAbout`, all optional. `errorAbout: 'resend'` marks `error` as a refused request for a new code, so the code field is not marked invalid. A `renderDialog` override that ignores them shows no line and no **Send a new code**, and works as before.
- `UpgradeDialogUiState`: `codeSent` and `resendError`. `UpgradeDialogHandlers`: `onResend`. All optional.
- New exports: the types `UpgradeDialogCodeNotice` and `UpgradeDialogCodeSent`, and the functions `upgradeCodeNoticeText` and `upgradeResendErrorMessage`.

### Changed

- When the step-up prompt opens on a factor that sends a code, `UpgradeProvider` selects that factor at once (`onFactorSelected`), so the code is sent before the user does anything. Before, the first answer asked for it. This also holds for an app that draws its own prompt through `useUpgrade()` or `renderDialog`: a code is now sent on open for a code factor.
- A prompt that re-opens after a wrong answer stays on the factor the user was on. Before, it went back to the first factor.
- `UpgradeChallengeView` calls `onSelectFactor` on every pick, the current factor included. Before, it skipped a factor it had already reported.
- **Verify** is unavailable while a new code is being asked for. The typed code stays in the field.
- The default label of `sms_otp` in the step-up dialog is "Text message code", as on the sign-in screens. It was "SMS code". The default factor labels now come from the sign-in screens' own names.

## [0.52.0] - 2026-12-06

The default wording of the screens below changed. Tests that match the old text need updating.

### Changed

- Six screens have a new layout and new default wording: the recovery codes, `TrustedDevices`, `UserRecovery`, the push approval page, the sign-in screen that waits for a push approval, and the sign-in approvals card (`PushEnrolment`). Secondary actions are text links or text buttons. A red button is left only on the confirmation that revokes a device or turns its approvals off in `TrustedDevices`, on the confirmation that resets two-factor in `UserRecovery`, and on **This wasn't me** on the approval page.
- `UserRecovery`: all three actions still ask for confirmation, now in place in the same card. **Recover two-factor** is now **Reset two-factor**, and its confirmation has a red **Reset** button. A failure that trying again cannot fix shows **Back** only. A reset link that could not be emailed shows as a failure.
- `TrustedDevices` shows a device's labels as one line of plain text joined with " · ", and the row action that turns approvals off reads **Turn off approvals**.
- Disabled `link` and `option` buttons fade instead of turning grey.
- The busy labels of the two-factor setup and sign-in screens end in "…" instead of three dots, for example "Verifying…".
- `UserRecoveryViewState`: `tone` on `confirm`, and `retryLabel` and `onRetry` on `failed`, are now optional. A custom renderer that calls `state.onRetry()` must now check that it is set.
- Under a dark colour scheme (`color-scheme: dark`), the red `warning` button is filled with `--passflow-warning-dark` instead of `--passflow-warning`, so its label stays readable when a dark theme lightens `--passflow-warning`.

### Removed

- The stylesheet no longer has rules for these class names: `passflow-user-recovery__buttons`, `passflow-trusted-devices__confirm-actions`, `passflow-trusted-devices__badge`, `passflow-trusted-devices__badge--not-trusted`, `passflow-trusted-devices__badge--current` and `passflow-trusted-devices__badge--push`. The first two are no longer rendered. The badge class names stay on the device's labels, which are now plain text.

### Added

- The two-factor setup and sign-in screens take the app's logo, custom CSS and powered-by setting from the app settings the provider has loaded. The forms load nothing themselves; the hosted two-factor sign-in and setup routes load the app settings, as the other hosted routes do.
- `UserRecoveryViewState`: `note` and `busy` on `actions`, and `warning` on `confirm`.

## [0.51.0] - 2026-12-06

Needs `@passflow/core` 0.48.0.

### Added

- Social sign-in and enterprise SSO starts pass a forced check when the app's settings carry `attack_protection.challenge: true`, which https://github.com/usepassflow/passflow/pull/693 sends. Core then POSTs the start, so a 403 that names the built-in check shows "Checking your browser…" and the start goes again once. A second refusal shows "We could not confirm you are human. Try again." Without the flag nothing changes: the start is the same GET navigation as before.

### Fixed

- A social start that core could not make now shows its error on the sign-in and sign-up form. Before, the user stayed on the form with no message. A failed check shows the anti-bot message, a sign-in refused by attack protection shows the server's message, and anything else shows "We couldn't start the sign-in. Try again."

## [0.50.0] - 2026-12-05

Needs `@passflow/core` 0.47.0 and Passflow server v0.145.0 for the native picker; older servers keep the redirect. Add your page's origin to the Authorised JavaScript origins of your Google client, or set `googleNative={false}`.

### Added

- Google sign-in through the browser's own account picker (FedCM). A click on the Google button on the sign-in and sign-up forms opens the picker and signs the user in without leaving the page. Where the browser has no picker, the picker cannot be used, or the user closed it once, the click redirects to Google as before. A refusal by the server shows on the form and does not redirect.
- A user whose last sign-in on this browser was with Google is offered the picker when the sign-in form opens. It does not open on sign-up, after a sign-in landing, on an app that asks for a human check (`bot_mode: human_only`), or once the user has started another sign-in. The browser remembers the last method per app under `passflow_last_sign_in_method_<appId>`.
- `googleNative` on `PassflowProvider`, default `true`. `false` keeps the redirect for every Google click, for a page whose origin is not one of the Google client's Authorised JavaScript origins.
- `useGoogleNative(redirectUrl?, createTenant?, federatedLanding?)` for a custom form: `available`, `autoAvailable`, `pending`, `isPending()`, `signIn(inviteToken?, options?)`, `autoSignIn(signal)` and `cancelAuto()`. `signIn` and `autoSignIn` resolve a `GoogleNativeResult`: `signed-in`, `two-factor-required`, `email-code-required`, `failed` (with the error to show), `fallback` (the redirect has started), `dismissed` or `none`. Gate the click path on `available`, and page-open effects (`autoSignIn`) on `autoAvailable`: it stays false after a sign-in landing and while a second factor is pending, and under an OIDC parent it turns true only once the silent session exchange has fallen back to the sign-in form and the parent allows prompting the user. While `isPending()` is true, start no other sign-in.
- `ProvidersBox` takes `pending`: that provider's button shows the loading state and every other button is disabled. `LoginScreen` credentials state takes `pendingProvider` the same way, and disables the form's other controls.

### Changed

- While a Google sign-in is running, every sign-in action of the forms is refused, including those started by an agent tool, which answer "A sign-in is already in progress."
- A form with only provider buttons now shows its error.
- `useAppSettings()` reports the provider's shared settings load: every consumer sees the same `isLoading`, `isError` and `error`, whichever component started the read, and a failed read stays failed for every consumer until `reset()`. Before, only the component that started the read saw its failure. A settings read answers only for the app it was started for: after the `appId` prop changes, the old app's answer is dropped and the new app's settings are read.

## [0.49.0] - 2026-12-05

Needs `@passflow/core` 0.46.0.

The forced checks, the risk provider ids and the device page's resend need a Passflow server that sends them (attack protection). Against an earlier Passflow server the SDK sends what it sent before.

### Added

- A human check the server's attack protection asks for is answered on any app, `bot_friendly` included. When a 403 names the built-in check, every screen that renders the check shows "Checking your browser…" while core solves it. When it names Turnstile, hCaptcha or reCAPTCHA, the screen the user is on draws that widget with the site key from the 403, and the request goes again with its token. No widget within 10 seconds, or a second refusal, shows "We could not confirm you are human. Try again."
- The session exchange on the hosted login and the device page's sign-in, which the SDK sends itself, are sent once more for a check the server names. The device page's passkey sign-in reuses the same passkey answer. Under `prompt=none` the exchange runs no check that needs a widget, and the relying party gets `interaction_required`.
- `ContinuingStatus` takes an optional `antiBot` prop (`AntiBotCheckProps`), drawn under its line. The provider uses it to show a check the exchange is asked for. The line is the live region and the check sits outside it.
- The resend on the passwordless code and link screens and on the password-reset confirmation renders the check too, so a resend the server challenges can pass.
- Browser risk ids: when the app's settings list Fingerprint or Stytch under `attack_protection`, the provider loads that vendor's agent from its CDN (no npm dependency) and core sends a fresh id with each password sign-in and sign-up. The device page adds them to its sign-in. An agent that fails or takes over 3 seconds is skipped and the sign-in goes on. An app without `attack_protection` loads nothing.
- `error.api.sign_in.refused` shows the server's message on sign-up, passwordless and passkey sign-in, the passwordless completion, an SSO start and a federated return.

### Changed

- `PassflowProvider` now owns core's anti-bot token function. It sets it on every instance it builds, on every app, and the mounted checks answer through it; `useAntiBot` no longer sets or clears it. A function you set with `passflow.setAntiBotTokenProvider()` replaces the provider's for that instance and then answers every token request, the SDK screens' included. Use `useAntiBot` with `AntiBotCheck` for a custom screen instead. A sign-in sent on a `human_only` vendor app with no check mounted now fails after 10 seconds instead of at once, with the same message.
- `ContinuingStatus` wraps its line in an outer element: the outer `.passflow-continuing-status` keeps the full-page layout, and the `role="status"` line is the inner `.passflow-continuing-status-line`.

### Content Security Policy

A hosted login that serves these apps must allow these hosts. A vendor check can now be asked for on an app that is not `human_only`, so add its hosts for every app whose attack protection can ask for a check.

| Vendor | `script-src` | `connect-src` | `frame-src` | Other |
|--------|--------------|---------------|-------------|-------|
| Fingerprint (any region) | `https://fpjscdn.net` | `https://api.fpjs.io`, `https://*.api.fpjs.io` | None | `worker-src blob:` |
| Stytch | `https://elements.stytch.com` | `https://telemetry.stytch.com` | None | None |
| Turnstile | `https://challenges.cloudflare.com` | None | `https://challenges.cloudflare.com` | None |
| hCaptcha | `https://hcaptcha.com`, `https://*.hcaptcha.com` | Same | Same | `style-src` same |
| reCAPTCHA v3 | `https://www.google.com/recaptcha/`, `https://www.gstatic.com/recaptcha/` | None | `https://www.google.com/recaptcha/`, `https://recaptcha.google.com/recaptcha/` | None |

The Stytch hosts were read from its script, not its documentation, and can change.

## [0.48.1] - 2026-12-05

### Fixed

- `usePushEnrolment`, `usePushApproval` and `usePushWait` are exported from `@passflow/react`, with their types: `UsePushEnrolmentReturn`, `PushEnrolmentStatus`, `UsePushApprovalReturn`, `PushApprovalView`, `PushApprovalInfo`, `PushApprovalState`, `UsePushWaitReturn` and `PushWaitState`. Their declarations shipped in 0.47.0 and 0.48.0, but the package root did not export them, so an app could not import them.

## [0.48.0] - 2026-12-05

Needs `@passflow/core` 0.46.0 and a Passflow server v0.138.0 or later.

### Added

- Sign-in approvals can be turned off for one browser. The browser keeps its device key and stays trusted.
- `TrustedDevices` marks each device with approvals on with a **Sign-in approvals** badge. Every device but this one also gets **Turn off sign-in approvals**, which asks for confirmation first, since only that browser can turn them on again. This browser turns them off from `PushEnrolment`, which also drops its push subscription. `TrustedDevicesView` takes the badge, the action and its busy device as an optional `push` group, and a confirmation with `action: 'push'`. `useTrustedDevices()` adds `turnOffPush(id)` and `turningOffPushId`; a failure lands in `revokeError`.
- `PushEnrolment` offers **Turn off** on a browser that is on. It turns approvals off on the server and drops the browser's push subscription. `usePushEnrolment()` returns `turnOff()`.
- At the 10-browser limit, `PushEnrolment` lists the browsers with approvals on, with when each was last seen and **Turn off**. Once one is off, this browser can be turned on.
- `PushEnrolmentView` takes the new actions as optional props, so a custom card that draws its own states keeps type-checking: `enrolled` shows **Turn off** only with `onTurnOff`, and `device-limit` lists `browsers` (each with `lastSeen`) only with `onTurnOff`.

### Fixed

- A push subscription the server refuses (`error.2fa.push.subscription.invalid`) is recognised. The client used to look for `error.2fa.push.subscription_invalid`, which the server never sends.

## [0.47.0] - 2026-12-05

Needs `@passflow/core` 0.43.1.

### Added

- `deviceKey` on `PassflowProvider` reaches `@passflow/core`: proofs by a browser key at sign-in and refresh, the key enrolled after a second factor, and a sign-out when the server says the key was reused. Off by default, read once when the provider mounts. `PassflowFlow` and `TwoFactorVerifyFlow` use the provider's setting.
- Sign-in approval by push (`push_webpush`). When the challenge asks for it, `TwoFactorVerifyFlow` (and `PassflowFlow`) shows the 6-digit number to type on the other browser, a countdown, and **Use another way**. It finishes the sign-in once the request is approved. A refused request explains it and starts the sign-in again. An expired one offers **Send a new request** or another way.
- `PushApprovalFlow`, also at `/push-approval` in `PassflowFlow`, is the page the notification opens. It shows where the sign-in comes from, takes the number, and answers **Approve** or **This wasn't me**. It also shows a wrong number with the tries left, an expired request, and a request already answered. It needs no session; it signs with the browser's device key.
- `PushEnrolment` turns approvals on for this browser. It asks for notification permission, subscribes with the app's VAPID key and registers the browser. When the server wants a fresh second factor, it opens the step-up prompt and tries once more. A browser that is already on offers **Turn on again**, which registers it afresh when the server no longer sends it requests. `PushEnrolmentView` draws its states for a custom UI.
- The service worker that shows the notification and opens the approval page ships as `@passflow/react/passflow-push-sw.js` and as the `PASSFLOW_PUSH_SERVICE_WORKER` string. By default it registers with the folder it is served from, so a worker served at the root replaces an app's own root worker. Pass `serviceWorkerScope` to `PushEnrolment` to give it its own scope. See "Sign-in approvals (push)" in the README.

### Changed

- `push_webpush` is listed with the other ways to sign in on the two-factor method list.
- `TrustedDevice` is core's `TwoFactorTrustedDevice`, where `trusted` is always set and `expires_at` is absent on a device without a grant. `TrustedDevices` shows `trusted` as the server sends it; it no longer counts a device without the flag as trusted.

## [0.46.0] - 2026-12-05

### Added

- `UserRecovery` lets an administrator help a user who lost their second factor. It offers three actions, each behind a confirmation step: send a reset link (24 hours) that replaces the authenticator app, clear the authenticator app and recovery codes so the user enrols again at their next sign-in, or issue a one-time bypass code (15 minutes), shown once. Pass `userId`, a `client`, and `appId` for the reset link (without it, that action isn't offered). Optional props are `title`, `onComplete` and `onStepUpRequired`. **Use it only in an operator's own admin console**, behind the operator's admin sign-in and with an admin token. Never put it in an end-user app: the admin token must never reach an end user's browser.
- `createUserRecoveryClient({ url, getAccessToken })` calls the server's recovery routes, `/admin/users/{id}/2fa/recovery/…`, with the administrator's token as a Bearer token. The same admin-console-only rule applies. A refusal throws `UserRecoveryError` with `status`, `id` and `retryAfter`. The reset link itself is never returned. It only goes to the user's email.
- When the server asks the administrator to sign in with a second factor first, `UserRecovery` calls `onStepUpRequired()`. Without that prop, it opens the `UpgradeProvider`'s level 2 prompt. If the step-up succeeds, the action runs once more. Without either, or if the step-up fails, it shows a "Verify it is you first" notice instead of an error.
- `TrustedDevices` lists the devices the signed-in user trusted to skip the second factor. Each row shows the browser, the platform, when the device was last seen, a Trusted or Not trusted badge and "This device". The user can revoke one device or all of them, each after a confirmation. The server has no route to revoke them all at once, so Revoke all revokes them one at a time and stops at the first failure. It then says how many were revoked.
- `useTrustedDevices()` adds `revokeAll`, `revokingId`, `revokeError` and `revokeAllResult`, and `describeUserAgent(ua)` names a browser and platform from a user agent. `UserRecoveryView` and `TrustedDevicesView` are the presentational components, with Storybook stories for every state.

### Changed

- `useTrustedDevices().isLoading` covers only the list read. A revoke no longer sets it, and a failed revoke sets `revokeError` instead of `isError`.

## [0.45.0] - 2026-12-04

### Added

- `AuthLevelBadge` shows how strong the session's sign-in is: three ascending bars, the first ones filled, and the level's name. The four levels are None, Single-factor, Multi-factor and Hardware-bound, read from the access token's `acr` claim ("0" to "3"). A higher claim shows as Hardware-bound, and anything unreadable shows as None. Pass `level` (0–3) or the raw `acr`, `size` (`small` inline or `large` for a profile or security page) and `showName` (default `true`). The badge is one image named "Sign-in strength: <name>", and the name stays when `showName` is `false`.
- `useAuthLevel()` returns the current session's level and re-renders on sign-in, sign-up, refresh (step-up included), sign-out and session expiry. `readAuthLevel(passflow)` reads it once, outside React. `authLevelFromAcr(acr)` is the mapping both use.

## [0.44.0] - 2026-12-04

### Added

- The recovery-codes screen has a Download button beside Copy to Clipboard. It saves the codes as `passflow-recovery-codes.txt`, a header line and then one code per line, made in the browser without a request. It appears at sign-in enrolment, in `TwoFactorSetupForm` and when recovery codes are got with an emailed or texted code.

### Changed

- The note "These codes will only be shown once. Make sure to save them!" is a neutral note with an info icon, in the secondary text colour, instead of red with a warning icon. A failed finish still shows its error in red under the codes.
- `LoginTwoFactorRecoveryCodesState` takes optional `downloadLabel` and `onDownload`. The SDK's own screens fill both. An app that builds this state for `LoginScreen` itself keeps compiling and shows no Download button until it passes both.

## [0.43.1] - 2026-12-04

Needs `@passflow/core` 0.42.1.

### Changed

- Apps get core 0.42.0 too. It adds the opt-in `deviceKey: true` option of `PassflowConfig`, off by default: a session is bound to a key kept in the browser, and every refresh carries a proof by that key (Passflow server v0.137.0 or later). With the option off, core opens no IndexedDB database and sends no new header or request.

### Fixed

- `LoginButton` signs the user out at the identity provider after a hosted sign-in through a SAML connection with SP-initiated logout. Before, core sent the browser to `/oidc/end_session` even with `followSamlLogout`, and by then the session had already ended at the logout request, so the identity provider never received a logout request and kept its session. Core 0.42.1 sends the browser to the identity provider's `saml_logout_url` instead, and its answer returns to `postLogoutRedirectUri`. The same applies to `useAuth().logout({ followSamlLogout: true })`.

## [0.43.0] - 2026-12-03

Needs `@passflow/core` 0.41.0.

### Fixed

- `LoginButton` and `useAuth().logout()` return to the app after a SAML sign-out when `postLogoutRedirectUri` is set to a registered redirect URL. Core now sends it to `POST /user/logout` as `post_logout_redirect_uri`, so the server sends the identity provider's answer back there. Before, only the hosted sign-out page (`SignOutFlow`) returned to the app. Needs Passflow server v0.137.1 or later; an older server ends on its own signed-out page.

## [0.42.0] - 2026-12-03

Needs `@passflow/core` 0.40.0. The login hint and the return to the app after a SAML sign-out need Passflow server v0.137.1 or later; an older server ignores both.

### Added

- Enterprise SSO sign-in passes the email the user typed to the identity provider as `login_hint`, so the provider's page starts with that address. The sign-in form sends it on the connection's federated start (`/auth/federated/start/conn_<id>`), in the same redirect mode as before.
- `useProvider().federatedWithRedirect` and `federatedWithPopup` take a fourth argument, `loginHint`, sent as `login_hint` when given.
- The hosted sign-out (`SignOutFlow`) ends the session at the identity provider too. When `POST /user/logout` answers `saml_logout_url` (a session from a SAML connection with SP-initiated logout), the page sends the browser there after the local tokens are cleared, instead of to `redirect_url`. An empty or unsafe address (such as `javascript:` or `data:`), a failed logout or no answer keep `redirect_url`. The page also sends its `post_logout_redirect_uri` in the logout body, so after the identity provider signs the user out, the server sends the browser back to the app. That return needs Passflow server v0.137.1 or later; an older server ends on its own signed-out page.
- `LoginButton` now always follows the SAML sign-out by default: a session from a SAML connection with SP-initiated logout also ends at the identity provider (core's `followSamlLogout`). Some providers then leave the user on their own signed-out page instead of the app: Microsoft Entra ID shows Microsoft's signed-out page. The new `followSamlLogout` prop, default `true`, turns this off: `<LoginButton followSamlLogout={false} />` signs out of the app only.

### Changed

- `useAuth().logout()` answers core's `LogOutResult` (`samlLogoutUrl` for a SAML session) instead of `void`. Code that awaits it or chains `.catch()` works as before; code that declares it as `() => Promise<void>` needs the new type.

### Fixed

- A refused SSO sign-in shows why: the sign-in page shows the server's text for `error.federated.connection.unavailable`, `upstream_refused`, `token_invalid`, `email_not_verified`, `identity_mismatch` and `reauthentication_required`. Any other error id keeps the generic message.

## [0.41.0] - 2026-12-02

### Added

- The passwordless approval page credits the source of the sign-in's location. When the server's `POST /auth/passwordless/approval/info` answer has `location.credit` (`{ text, url }`, for example "IP Geolocation by DB-IP" and `https://db-ip.com`), the page shows the text under the request details as a link that opens in a new tab. A server that sends no credit shows the page as before. A credit whose url is not an `https://` address is not shown.
- UI library: `locationCredit` on the `passwordless-approval` state, the `LoginLocationCredit` type, and the `PasswordlessApprovalLocationCredit` story.

## [0.40.1] - 2026-12-02

### Fixed

- An email-link sign-in in `PassflowFlow` sends the server the full address from `successAuthRedirect`. Before, with `successAuthRedirect="http://localhost:5173/"` on the page's own origin, the flow sent `"redirect_url": "/"` to `POST /auth/passwordless/start`, and the server refused it with `error.app.redirect.url.not.registered`. Password sign-in worked. Sign-up, password reset, federated sign-in and emailed codes send the full address too. A sign-in back to the app's own page still moves there without loading it again, and the error page's "Go back" still goes to that page. An app that passes a bare path, such as `successAuthRedirect="/"`, still sends that path as it is; the server refuses it for an email link unless it is registered.
- The device verification page (`DeviceVerifyFlow`) works on an app that only lets humans sign in (`bot_mode: human_only`). Before, it sent no anti-bot check, and the server answered `403 anti_bot_required`. The page now shows the app's check (the built-in one, Turnstile, hCaptcha or reCAPTCHA), which `GET /oidc/device/info` names. The passkey start and each sign-in send its value. When the address names another app or none, the page loads once more under the code's app (`app_id`), so the app's security policy allows the check's script. This applies to every app, bots allowed or not, so a device page opened from a QR code without `app_id` now loads twice. A refused or unavailable check has its own message instead of the generic error. In passkey mode with a vendor check, the passkey no longer starts on its own, because the widget has no token yet; the page asks the user to complete the check and continue with the passkey.

## [0.40.0] - 2026-12-01

Needs Passflow server v0.114.0 or later for emailed and texted codes. Needs `@passflow/core` 0.39.2.

### Added

- `TwoFactorVerifyFlow` signs in with a code the server emails or texts (`email_otp`, `sms_otp`), as the first method or one picked under "Use another way". The new `TwoFactorSentCodeForm` says where the code went and how long it lasts. "Send a new code" has the usual 30-second countdown and sends a new code; the old one stops working. Opening or reloading the screen never sends another code: the server keeps the one already sent.
- `TwoFactorSetupForm`: a signed-in user whose only second factor is an emailed or texted code still sets up an authenticator app there, and can also get recovery codes by a code sent to that address. Recovery codes need a sign-in with a stronger factor; when the session has none, the screen says so. The codes screen says the codes stand in for that emailed or texted code, and a spent text limit there says to try again next month.
- `useTwoFactorChallenge().resend` and `isResending`; `useRecoveryCodesByCode`; `useTwoFactorSetup().codeFactor`.
- UI library: the `sent` factor and `resend` on the `two-factor-code` state; `otherAction` on the `two-factor-setup` start step; `email_otp` and `sms_otp` in `LoginTwoFactorMethodId`.
- `TwoFactorErrorType` `sms_quota`, `send_limited` and `code_expired`; `TwoFactorError.retryAfter` and `challenge`.

### Changed

- The monthly text limit (`PassflowSmsQuotaExceededError`) no longer ends the sign-in. The screen says the limit is reached and lists the user's other methods. When the server names none, it offers a recovery code.
- A spent send limit (`PassflowSendLimitError`) no longer ends the sign-in. The screen says when to try again, from `Retry-After`, and "Send a new code" counts down from it (as minutes and seconds from a minute up). A refused switch keeps the current method; a refused resend keeps the code already sent.
- A code that no longer works (`error.otp.expired`) asks for a new code instead of ending the sign-in. Any other 429 still ends it.
- `TwoFactorSetupForm` for a signed-in user also reads `GET /v2/user/2fa/methods`, except on a setup link's page.

## [0.39.1] - 2026-12-01

### Fixed

- A provider with no `scopes` prop, in an app with PKCE on, signs in with the app's default scopes plus `id` and `offline`. Before, the code exchange returned only an access token: no ID token, no refresh token, and `LoginButton` read "Sign out" instead of the user's email. A Simple app (PKCE off) still signs in with the default scopes as they are, and the hosted login's hand-off scopes are unchanged, so a Simple app gets a refresh token in its URL only when it asks for `offline`.
- After an embedded sign-in in `PassflowFlow`, `useAuth().isSignedIn` turns `true` without a reload. When the provider replaced its client, which it does when the app settings change the scopes, the forms kept sending their requests on the old client. The tokens were stored, but the page kept showing the sign-in form until it was reloaded. This affected `useSignIn`, `useSignUp`, `useResetPassword`, `useJoinInvite` and `useForgotPassword`.

## [0.39.0] - 2026-12-01

### Breaking

- `LoginSignOutState` no longer has `account` and `accountTestId`. The account is the screen's subtitle, `chrome.subtitle`.

### Changed

- The `SignOutFlow` confirm screen is built from the sign-in screen's components. "Signed in as …" is the header's subtitle. Sign out sits under the header, as Sign In does. On an error, a card with the sign-in error line appears above it. Cancel is the link under Sign out, not a second full-size button. "Signing you out", loading and the info error are unchanged.
- A long address in a header subtitle wraps.

### Added

- `SignOutFlow` takes an optional `passflow` client. After a sign-out that succeeds, the screen ends that client's refresh token with `POST /user/logout`, deletes its stored tokens, then redirects. The revoke is given up after 3 seconds. A failed or abandoned revoke still deletes the tokens and still redirects. Without the prop nothing changes.
- The `SignOutFlowProps` type.

## [0.38.0] - 2026-11-30

### Changed

- `SignOutFlow` takes its look from the `app_id` that `GET /oidc/end_session/info` answers, and reads that app's settings once the info has answered. An empty `app_id` is the default look. A server that does not send the field keeps the look of the URL's `app_id`. The loading state, and the error shown when the info cannot be read, have the default look. Cancel is unchanged.

### Added

- `SignOutInfo.app_id`.

## [0.37.1] - 2026-11-30

### Fixed

- `SignOutFlow` has the look of the app its URL names in `app_id`: colours, background, logo, custom CSS, the dark or light style and the hidden Passflow branding, as the other hosted screens have. Without `app_id`, or when the app's settings cannot be read, it keeps the default look. It never waits for the settings.
- Cancel on `SignOutFlow`, with no page to go back to, opens the sign-in page of `app_id`. It opened the one of `client_id`, which can be a third-party client with no sign-in page of its own.

## [0.37.0] - 2026-11-30

Tested with Passflow server v0.89.0. The sign-in now calls `POST /v2/auth/2fa/challenge`, so the server must have that route.

### Added

- `TwoFactorVerifyFlow` offers every second factor the user can use in this browser: the authenticator app, a passkey, or a recovery code. It opens on the method the server suggests, and **Use another way** lists the others. Email, SMS and push are not offered, and a passkey is offered only where the browser supports WebAuthn. When the suggested method is email or SMS, the server still sends that code as the screen opens, and the user starts on the list of the other methods.
- A passkey as the second factor. The prompt opens only after **Use your passkey** is pressed. A prompt that ends without a passkey sends nothing to the server, and a passkey the server rejects leaves the screen usable. `TwoFactorPasskeyForm` is the form, and it takes what `useTwoFactorChallenge()` returned as `challenge`.
- `useTwoFactorChallenge()` returns `verifyPasskey`, `passkeyPhase`, `cancelled`, `errorDetails`, `offeredMethods` and `clearError`. `webauthn_options` is read both as JSON text and as an object. The types `TwoFactorSignInMethod`, `TwoFactorPasskeyPhase` and `TwoFactorChallengeResult` are exported.
- `TwoFactorVerifyForm` and `TwoFactorRecoveryForm` take `onUseAnotherWay` and `notice`. `TwoFactorRecoveryForm` takes `shouldAutoFocus`, off by default.
- `LoginScreen` takes the states `two-factor-passkey` and `two-factor-methods`, and the two-factor code state takes `note`. `LoginAlert` takes `layout`, and `layout='banner'` puts an error in a box. Storybook has the new states.
- The recovery-code screen says that a one-time code from an administrator does not trust the device. It shows while **Trust this device** is offered.

### Changed

- `TwoFactorVerifyFlow` sends one challenge request when it opens, so its first screen waits for that answer. Its links **Use recovery code** and **Use authenticator code** are replaced by **Use another way**. `TwoFactorVerifyForm` and `TwoFactorRecoveryForm` on their own keep theirs.
- The authenticator-code and recovery-code screens look different, also in `TwoFactorVerifyForm` and `TwoFactorRecoveryForm` on their own: the account is a line under the subtitle, **Trust this device** sits above the card, an error is in a box, and **Back to sign in** is a link. `TwoFactorChallenge` is unchanged.
- `requestChallenge()` and `switchMethod()` of `useTwoFactorChallenge()` resolve `{ ok: true, challenge }` or `{ ok: false, error }`. They resolved nothing before.
- A switch of method that the server limits (429) leaves the current method usable, with a note under it. A limited challenge request ends the sign-in, as a limited verify does.
- The exported type `UseTwoFactorChallengeReturn` is the hook's real return type. It was an older copy.

### Fixed

- `error.2fa.verify.fail.error` reads as a wrong answer. It no longer ends the sign-in.

## [0.36.0] - 2026-11-30

### Added

- `SignOutFlow`, the sign-out confirmation as an SDK flow. Mount it on `/web/signout`. It is standalone and needs no `PassflowProvider`. It reads `client_id`, `post_logout_redirect_uri` and `state` from the URL, asks the server who is signed in, and shows "Sign out of <app>?" with the account, Sign out and Cancel. Sign out confirms with the server and follows its redirect. Cancel goes back, or to the app's sign-in page when there is no page to go back to. It calls the server by relative paths, so it works only on the hosted login's own origin.
- `useSignOut()`, the hook behind it, with the types `SignOutInfo`, `SignOutStatus` and `UseSignOutProps`.
- The `LoginScreen` state `sign-out` (`LoginSignOutState`) and its Storybook stories.

## [0.35.0] - 2026-11-30

The new parts need Passflow server v0.84.1 or later. Without `account_hint` and `suggested_method` in its answers, the sign-in screens show no account line and `useTwoFactorChallenge()` lists the challenge's own method first. `TwoFactorPreferredMethodForm` needs the preferred-method routes: without them it shows that the methods could not be loaded.

### Added

- The two-factor code and recovery-code screens show the masked account the server sends with the challenge, as "Signing in as h\*\*\*@example.com". `TwoFactorVerifyForm` and `TwoFactorRecoveryForm` take it as `accountHint`; `TwoFactorChallenge` shows it from the challenge. `LoginScreen`'s two-factor code state takes `account`, and `LoginAccountHint` is exported.
- `useTwoFactorChallenge()` returns `suggestedMethod` (the method the server says to offer first), `accountHint`, and `methods` (everything the challenge can be answered with, the suggestion first). After `switchMethod()` they follow the answer to the switch. `TwoFactorChallenge` lists the methods in that order.
- `TwoFactorPreferredMethodForm` lets a signed-in user choose the second factor that sign-in offers first, or clear the choice. It lists only the methods the user can present on this app. `TwoFactorPreferredMethodView` is the presentational part, and `useTwoFactorPreferredMethod()` returns `methods`, `preferred`, `setPreferred`, `clearPreferred`, `refetch` and the loading, saving and error state. The app's own method priority still comes before the user's choice.
- The recovery-code screen says it also takes a one-time code from an administrator. The code has the same `XXXX-XXXX-XXXX` shape and goes in the same field.

### Changed

- A two-factor setup link that an administrator sent to replace an authenticator opens on "Set Up a New Authenticator", also for a user who is signed in and already has one. It no longer reads the status first, so it does not say two-factor is already on. Pressing **Get Started** uses the link and replaces the old authenticator: from then on only the new one works.
- `@passflow/core` is `^0.37.1`. Apps that upgrade from 0.33.x also get two changes made in core 0.35.2:
  - the type `PassflowSessionValidationResponse` is no longer re-exported. Use `PassflowSessionUser`;
  - the stored delivery mode and session state are kept per app, under `passflow_delivery_mode:<appId>` and `passflow_session_state:<appId>`.

### Fixed

- `Button variant='option'` follows the theme's surface colours. On a dark theme the rows were white.

## [0.34.0] - 2026-11-30

### Added

- The sign-in form has a "Sign In with SSO" button, under the same "Or continue with" divider as the social buttons. It shows only when the app has an SSO connection: `connections` in the app settings is not empty. An app with no connection, or a server that does not send the field, shows no button.
- The button opens an email step. The form asks the server which SSO connections match the email's domain:
  - one connection: the sign-in starts at once, as a redirect, the same way a social button starts;
  - two or more: the user picks one by name, then the sign-in starts;
  - none: the form says "SSO isn't set up for this email." The user can enter another email or go back to the sign-in form.
- A refused request shows a fixed message in the form, by error id: invalid email, no connection, more than one matching connection, and a refused start.
- `LoginScreen` takes the `sso` state (`step: 'email'` or `step: 'picker'`), and the credentials state takes `onSso` and `ssoLabel`. Storybook has the new states under `Sso*`.

### Changed

- `useProvider`'s `federatedWithRedirect` and `federatedWithPopup` accept an SSO connection as the provider, written `conn_<connection id>`, as well as a social provider.
- `@passflow/core` is `^0.36.1`.

## [0.33.3] - 2026-11-29

### Fixed

- A password sign-in by username that gets `error.api.login.email_shared_unverified` shows the server's message. It no longer starts an email link with no address.
- Only a password sign-in sends the email link on that error. A passwordless or passkey request that gets it shows the server's message.

### Changed

- `useSignIn`'s `onEmailSharedUnverified(options)` returns a boolean. Return `true` once the email link is on its way. With `false`, the server's message is the form error. This changes the 0.33.2 signature: a handler written for 0.33.2 returns nothing, so its form also shows the server's message until the handler returns `true`.

## [0.33.2] - 2026-11-29

### Fixed

- Password sign-in by an email that several accounts share, when none of them has confirmed it, no longer shows "We couldn't sign you in. Check your details and try again." The server refuses it with `error.api.login.email_shared_unverified`. If the app offers email link sign-in, the sign-in form sends the email link to that address and opens the "check your email" waiting screen, as if the user had chosen the email link. This holds even when email code sign-in is also offered. Otherwise the form shows the server's message, which says to sign in with the email link.

### Added

- `useSignIn` takes `onEmailSharedUnverified(options)`, which is called on that refusal. `fetch` then resolves `false` with no form error. Without the option, the server's message is the form error.

## [0.33.1] - 2026-11-26

### Fixed

- The sign-in form shows its loading state inside the button that was pressed again. It no longer adds a "Signing in…" block above the form. The pressed button shows a spinner before its label, looks disabled, and ignores further presses. It keeps focus, because it is `aria-disabled` rather than natively disabled. The other controls are disabled until the request ends.
- While a sign-in is in flight, the whole form is inert and looks it: fields, the "Passwordless experience" switch, the other buttons, "Use phone", "Forgot Password?", Sign Up and the social buttons. The typed values are kept.
- While a passkey sign-in waits, Cancel is a link under the passkey button and the only control that works. It abandons a prompt that never answers, as before.
- The password button says "Signing in…" only during a password sign-in.
- Screen readers hear "Signing in…" ("Creating account…" on sign-up) from a hidden status line while the form is busy.

### Added

- `Button` takes `loading`: a spinner before the label, `aria-busy` and `aria-disabled`, and presses are ignored.
- `Link` and `ProvidersBox` take `disabled`. A disabled `Link` has no address, is `aria-disabled` and is grey.
- `VisuallyHidden` takes `live`, a polite status line, and its `id` is optional. The credentials state takes `busyLabel`.

### Changed

- Disabled text and phone fields show grey text with a not-allowed cursor. A disabled `Switch` is dimmer (opacity 0.4).

## [0.33.0] - 2026-11-26

### Changed

- The consent screen shows a scope the server marks `required` as a plain line with no switch. It is always granted. Every other scope is a switch, and all switches line up in one column on the right edge.
- Each resource card lists that resource's scopes from `resources[].scopes`: required ones as plain lines, the others as switches that start in the server's `default_on` state (on when it is missing). A scope that any card marks required is required in every card it appears in.
- `Switch` has `role="switch"` with `aria-checked`, so screen readers announce a switch. Tests that find it by role should use `switch`, not `checkbox`.
- The scopes below the resources share one card, in the order the server lists them in `scope_metadata`. A requested scope the server lists nowhere is not shown and stays granted. A description line shows only when the server sends one.
- The server's warnings open the card, above "You'll be sent to".
- Allow sends the requested scopes except the switches that are off.
- A server that sends neither `required` nor `resources[].scopes` gets the same screen as before: every listed scope is a switch, and resource cards show only the resource.

### Added

- `ConsentScopeMetadata` has the optional field `required`. `ConsentResource` has the optional field `scopes`, with the new type `ConsentResourceScope`.

### Fixed

- The "Verified client" check stays beside its text when the badge wraps on a phone.

## [0.32.2] - 2026-11-25

### Fixed

- An OIDC sign-in whose answer from the server cannot be followed ends in an error message. Before, the page could stay on "Continuing…" or say the user was signed in. This covers the hosted session exchange, a sign-in form under an OIDC request, the consent page, and the emailed-link and typed-code pages.

## [0.32.1] - 2026-11-25

### Fixed

- An email-link sign-in for an OIDC request completes for an app without PKCE, in query mode and with `response_mode=form_post`. Before, the page the emailed link opens did not return the user to the relying party.

## [0.32.0] - 2026-11-25

### Changed

- The minimum `@passflow/core` is now 0.35.0.
- A new session (a sign-in, tokens in the URL, `passflow.setTokens()`) replaces the stored tokens. An app that calls `setTokens()` with only a new access token loses the stored refresh token, ID token and scopes. Pass every token you want to keep.
- A tab that holds a refresh token is signed out when another tab replaces the session with one that has no refresh token.
- `getTokens(true)` gives `undefined` tokens for an expired access token with no refresh token.

### Fixed

- A session with an access token and no refresh token stays signed in when the page becomes visible again and when another tab signs the same user in. Before, `isSignedIn` turned `false`.

## [0.31.0] - 2026-11-24

### Added

- The consent screen shows which client asks and where the user is sent: the client host, a "Verified client" badge, "You'll be sent to" with the redirect host, the resources, and the server's warnings above the scopes. An unverified client's host is as large as the title. Critical and high warnings are alerts; no warning disables Allow. A server that sends none of these fields gets the same screen as before.
- `ConsentInfo` has the optional fields `issuer`, `client_kind`, `client_host`, `redirect_host`, `verified`, `resources` and `warnings`, with the types `ConsentResource` and `ConsentWarning`.
- The OIDC errors `PassflowProvider` sends to the relying party itself carry `iss` (RFC 9207), in the query and in `form_post`, when the server names its `issuer`.
- The device approval screens list, before the approval, each resource's name with its address and the scopes the token will hold, labelled as on the consent screen. `DeviceVerifyInfo` has the optional fields `resources`, `scopes` and `scope_metadata`. A server that sends none of them gets the same screens as before. The passkey mode approves without a list, as before.

## [0.30.1] - 2026-11-23

### Changed

- The footer badge on the login screen reads "Powered by Passflow". It read "Secured by PASSFLOW".

## [0.30.0] - 2026-11-23

### Added

- Bot mode. On an app whose bot mode is `human_only`, the sign-in, sign-up and forgot-password screens run the human check the app's settings name. The built-in check shows "Checking your browser…" while it solves. Cloudflare Turnstile, hCaptcha and reCAPTCHA v3 load their script once, render with the app's site key and hand out a fresh token for each request. reCAPTCHA v3 uses a score key and the action `passflow_auth`. An app in `bot_friendly` mode renders as before.
- A failed human check shows one message on every covered screen: "We could not confirm you are human. Try again." When the check is unavailable (503 `anti_bot.unavailable`, the server or the vendor is down), the screen shows the same "temporarily unavailable" message as other 503s instead.
- `AntiBotCheck` renders that check, with the types `AntiBotCheckProps`, `AntiBotBuiltinCheckProps`, `AntiBotVendorCheckProps`, `AntiBotGetToken` and `AntiBotVendor`. `useAntiBot(appSettings)` returns its props, or `undefined` when the app asks for no check.
- `PassflowProvider` passes `antiBotWorkerUrl`, the `PassflowConfig` option, to `@passflow/core`. Serve the worker file `@passflow/core/anti-bot-worker.js` (`node_modules/@passflow/core/dist/anti-bot-worker.js`) from the app's own origin and pass its URL. The built-in check then solves in a Web Worker. Without it, the check runs on the main thread.
- WebMCP tools. On a `bot_friendly` app, `SignIn`/`SignInForm` and `SignUp`/`SignUpForm` register tools for an in-browser agent through `document.modelContext`, or else `navigator.modelContext`: `list_auth_methods`, `get_auth_status`, `sign_in_password` (sign-in) or `sign_up_password` (sign-up), `start_passwordless`, `complete_passwordless`, `start_social` and `sign_in_passkey`. Each is registered only when the app has its method on. `sign_in_passkey` only tells the agent to ask the user to click the passkey button. The tools go away when the form unmounts. If the browser refuses any registration (a duplicate name, a denied permission), the form registers none and works as before. Every request a tool sends carries `X-Passflow-Agent-Tool: 1`. No tool is registered on a `human_only` app, or on the device approval, passwordless approval and consent screens.

- On a `human_only` app, the silent sign-in `PassflowProvider` runs on the login page (`/auth/session/exchange`) answers the server's 403 `anti_bot.required` by sending the exchange once more with an anti-bot value from `passflow.antiBotToken({ operation: 'session.exchange' })`. An exchange the server does not refuse asks for no value, so other apps make no extra solve. With the built-in check, silent sign-in keeps working. With Turnstile, hCaptcha or reCAPTCHA, no widget is on the page at that point, so the server refuses the exchange. The user then signs in on the page, and a `prompt=none` request ends in `interaction_required`. This is a known limit of vendor captchas.

### Changed

- The minimum `@passflow/core` is now 0.34.0.
- `useSignIn().fetch`, `useSignUp().fetch` and `usePasswordlessComplete().fetch` take an optional last argument, `options` (`PassflowAuthOptions`), and pass it to core. So do `useProvider`'s `federatedWithPopup` and `federatedWithRedirect`, after `inviteToken`. `{ agentTool: true }` marks a request as sent by an agent tool.
- `useSignIn`, `useSignUp` and `usePasswordlessComplete` return `readError()`. It returns the error the latest `fetch` set, and you can read it right after `await fetch()`, before the next render.

### Fixed

- `PassflowProvider` accepted `antiBotWorkerUrl` but did not pass it to core, so the built-in check always ran on the main thread.
- `useForgotPassword` stayed in `isLoading` after a failed request. It now clears `isLoading` on failure.

## [0.29.0] - 2026-11-22

### Added

- `useSessions()` lists the signed-in user's sessions, one per sign-in on any device or app, and ends them. It returns `data`, `isLoading`, `isError`, `errorMessage`, `refetch()`, `revoke(sessionId)` and `signOutOthers()`. The session the app is signed in with has `current: true`.
- `revoke(sessionId)` ends one session and drops it from `data`. Ending the current session signs out as `logout()` does: `PassflowProvider` turns signed out and, after a hosted sign-in, the page goes to the hosted end-session page.
- `signOutOthers()` ends every session except the current one and returns how many it ended. `data` then holds the current session only.
- The session types of `@passflow/core` come from `@passflow/react` as well: `PassflowUserSession`, `PassflowSessionDevice`, `PassflowUserSessionList` and `PassflowRevokeOtherSessionsResponse`.

### Changed

- The minimum `@passflow/core` is now 0.33.0.

## [0.28.0] - 2026-11-21

### Changed

- A hosted sign-in started by the SDK now asks to return to the app root, `${origin}/`, instead of the page it started on. That covers `LoginButton`, the default step-up sign-in, the "Sign in again" action and `useAuthCloudRedirect`. After the sign-in, `PassflowProvider` takes the user back to the page they started on. Register `${origin}/` as a redirect URL of the app. Before, a sign-in started on a page such as `/account/settings` asked to return to that page and the hosted login refused it with "redirect_uri not registered for this client" unless that exact page was registered.
- A hosted sign-out with no `postLogoutRedirectUri` now returns to `${origin}/` too, since it defaults to the address the sign-in returned to.
- A `redirectUrl` passed in `authRedirectOptions` (or to `startHostedSignIn()`) is used as before, and the user stays where it lands. An app served under a sub-path (Vite `base: '/app/'`) passes `redirectUrl`, such as `${origin}/app/`, to `LoginButton`'s `authRedirectOptions` or to `startHostedSignIn()`, since the origin root is not its page.

### Added

- `startHostedSignIn(passflow, options?)` starts the hosted sign-in the same way, for an app with its own sign-in button.

## [0.27.0] - 2026-11-21

### Fixed

- A server render in Node no longer throws `window is not defined`. `PassflowFlow` and every public screen render on the server with `PassflowProvider` around them. No component reads `window` or `document` during render.
- A screen that reads the URL or the session renders nothing on the server and in the hydration render. It shows its content in the render right after hydration, so the server HTML and the browser's first render match. This covers `PassflowFlow`, `SignIn`, `SignUp`, `SignInForm`, `SignUpForm`, `InvitationJoin`, `ForgotPassword`, `ForgotPasswordSuccess`, `ResetPassword`, `VerifyChallengeOTP`, `VerifyChallengeMagicLink`, `TwoFactorVerifyFlow`, `TwoFactorVerifyForm`, `TwoFactorSetupFlow`, `TwoFactorSetupMagicLinkFlow`, `ConsentFlow` and `DeviceVerifyFlow`. A page rendered only in the browser shows them from its first render, as before.
- On a server-rendered page, a sign-in landing that owes its second factor goes to the flow's own 2FA route, such as `/auth/two-factor-verify`. It went to `/two-factor-verify` when the flow had a `pathPrefix`.
- `next build` with `cacheComponents` no longer stops on "unstable value `crypto.randomUUID()` in a Client Component". `@passflow/core` 0.32.1 mints its device id when the first request goes out, not while `PassflowProvider` renders. The minimum `@passflow/core` is now 0.32.1.
- React 18 no longer warns "useLayoutEffect does nothing on the server" from `PassflowProvider` and the hooks under it.
- On React 18, `FieldOtp` passes its `ref` to the code input and no longer warns that `ref` is not a prop.

### Added

- The bundles start with `'use client'`. A Next.js server component, such as `app/layout.tsx`, can import `PassflowProvider` and the other components from `@passflow/react` directly, with no `'use client'` wrapper of its own. Before, its build stopped on "Export Controller doesn't exist in target module".
- The README shows how to mount `PassflowFlow` in a Next.js App Router app: on an optional catch-all route under a prefix (`app/auth/[[...passflow]]/page.tsx`), so a reload of any flow path reaches the flow page; with `location` and `navigate` from Next.js's router, so leaving the flow loads the next page; and with the provider in the route's layout. A flow at the root uses `app/page.tsx` plus a required catch-all, `app/[...passflow]/page.tsx`, with `pathPrefix=""`.

## [0.26.2] - 2026-11-20

### Fixed

- A server-rendered page (Next.js, TanStack Start or any SSR framework) no longer logs "Hydration failed because the server rendered text didn't match the client" (React error 418) when a signed-in user reloads it. The server has no session, so it renders signed out; the browser now hydrates signed out too and shows the session in the render right after hydration. This covers `<LoginButton />`, `useAuth().isSignedIn`, `useUser()`, `usePassflowStore()` (which also no longer throws "Missing getServerSnapshot" on the server), the two-factor setup form and the invitation screen. A page rendered only in the browser shows the session from its first render, as before.
- `PassflowFlow` no longer throws "Missing getServerSnapshot" during hydration. Render `PassflowFlow` only on the client for now: it reads browser globals during render.

## [0.26.1] - 2026-11-19

### Fixed

- A sign-in through `PassflowFlow` whose `successAuthRedirect` is a full address on the page's own origin (`"http://localhost:5173/"`) no longer loads the page again. On the flow's built-in browser router, the flow moves to that path, query and fragment in the app, so the page draws once. Hash and memory flows, a `location` and `navigate` the app passes, and the hosted login page (`federatedLanding="login-page"`) still load such an address.
- The password length rule counts characters (code points), as the server does. An emoji counts as one, so the form no longer accepts an emoji password the server refuses.
- The free `withAuth(fetch, options)` and `attachAuth(instance, options)` take `origins`, like `usePassflow().withAuth` and `passflow.attachAuth`. Without it, a call to another origin went without a token.
- `dist/style.css` holds no empty `url()`. `--passflow-background-image` defaults to `none`, and a Next.js 16 app with Turbopack builds with the stylesheet imported. The build fails if any shipped stylesheet holds an empty `url()`.

## [0.26.0] - 2026-11-19

### Added

- `<LoginButton />`, one button that signs in and out. Signed out, it starts the hosted sign-in (`authRedirect`). Signed in, it shows the user's email and signs out on click, which ends the hosted session after a hosted sign-in. It is disabled and `aria-busy` while signing out.
  - Wrapping one element makes the app's own component the button. It keeps its props, ref and content; only `onClick` is replaced. Its own `onClick` runs first, and `preventDefault()` skips the action. A click with no event still works.
  - A function child receives `{ isSignedIn, label, user, busy }`. While signing out, a wrapped element also gets `disabled` and `aria-busy`.
  - `appearance="shadcn"` takes `--primary`, `--primary-foreground`, `--ring`, `--radius` and `--font-sans` from the app's shadcn theme. It accepts HSL triplets and complete colours (oklch, hex), falls back to the Passflow tokens, and follows theme switches (`class`, `style` or `data-theme` on `<html>` or `<body>`, and `prefers-color-scheme`).
  - The visual part is the `LoginButtonView` primitive.
- `useSignIn({ onPasswordChangeRequired })` for an account that must change its password. The bundled form opens forgot-password with the identifier filled in and shows a fixed notice.
- `useUser()` returns the signed-in user's `{ id, email, phone }`, after hosted and embedded sign-in.
- `useAuth().isSignedIn`, a boolean that updates on sign-in, sign-up, sign-out and session expiry.
- `UpgradeProvider` option `onSignInRequired` (default: the flow's sign-in route, else `authRedirect()`), and `failures: 'dialog' | 'caller'`.
- Exports `usePassflowStore`, `TwoFactorSetupFlow` and `TwoFactorVerifyFlow`.
- `TwoFactorSetupForm` shows an enrolled state for a user with two-factor authentication on.

### Changed

- Requires `@passflow/core` ^0.32.0 (was ^0.30.1). On 0.x a caret range stops at the minor, so an app on core 0.32.0 got a second, older core under this package. `usePassflow().withAuth(fetch, { origins })` then failed to compile, and the request went out with no token.
- `useSignIn().fetch` and `useSignUp().fetch` resolve `'signed-in'` or `'two-factor-required'` (both truthy) instead of `true`, the server's answer for passwordless, or `false`. Code that compared with `=== true` must check the outcome.
- `useAuth().logout` is typed `() => Promise<void>`. It and `useLogout().fetch` take core's `LogOutOptions` (`postLogoutRedirectUri`). After a hosted sign-in, core also ends the hosted login's session, so the page leaves and code after `await logout()` may not run.
- 2FA code entry sizes itself from the enrolment's code length. The step-up dialog allows 8 digits for authenticator codes; emailed and texted codes stay at 6.
- Step-up offers exactly the factors the server lists, in its order. Sign-in required closes the dialog and calls `onSignInRequired`. Unsatisfiable says the account can't reach the level. Rate limited gives the wait as a duration ("15 minutes", "1 day"). Insufficient offers "Sign in again".
- The hosted login page reads an exchange refusal with core's `parseUpgradeChallenge`, keeping the server's factor list and sign-in flag.
- Password rules follow the app's policy and the server's checks. The length rule applies only when a minimum is set, symbols are exactly the server's set, and capitals and small letters count in any script.
- Recovery codes are described in their current format, `XXXX-XXXX-XXXX`.
- Sign-in and sign-up subtitles use the application name from Login Appearance.
- The sign-in and sign-up email error shows once the user leaves the field or submits.
- "Trust this device" is hidden when the server says `device_trust_available: false`.

### Fixed

- Changing the `appId` prop switches the app: the old app's tokens no longer count as signed in, and the new app's settings, scopes and password policy are loaded.
- Cancelling a step-up dialog no longer hides the next step-up's outcome.
- The hosted step-up no longer cancels itself on a fast server. App settings that arrived after the refusal rebuilt the instance and closed the prompt, and a refusal could land before the new instance's step-up was enabled.
- A refused hosted sign-in return shows "Sign-in failed. Start again." instead of nothing.
- A confirm answer with no recovery codes skips the codes screen instead of showing an empty list or crashing.
- Forgot-password fills in the identifier from the URL, sends only the identifier on screen, and refuses an empty field.
- `FieldPhone` shows a value it is given and reports country changes.
- `useUrlParams` undoes only `&amp;` in the query, so a key such as `notice` is no longer decoded as an HTML entity.
- `LoginAlert` loads its own stylesheet, so its `info` tone is styled outside the login screen.

## [0.25.3] - 2026-11-15

### Changed

- The repository moved to the `usepassflow` GitHub organization. The package's `repository` and `bugs` links now point to `github.com/usepassflow/passflow-react-sdk`, and this release is published with npm provenance from that repository. No code changed.

## [0.25.2] - 2026-11-11

### Fixed

- A passkey prompt that never answers no longer locks the sign-in form. Some passkey providers (the 1Password extension) leave the browser's passkey request pending for good after the user dismisses their prompt. They ignore the WebAuthn timeout and an `AbortSignal`, and the form stayed on "Signing in…" with every control disabled. While a passkey request is in flight, the progress now offers Cancel. It returns to the form with "Passkey sign-in was cancelled.", and `useSignIn` ignores that request's late result. A late success is still the user's own sign-in, and `@passflow/core` may complete it. `useSignIn` adds `cancelPasskey()` and `pendingOperation`, and `LoginProgress` takes an optional `onCancel`.
- The "check your email" screen after a magic link is sent said "confirm your registration" during sign-in too. It now says "Open the link to continue."

## [0.25.1] - 2026-11-09

### Fixed

- On the hosted login the step-up dialog never opened. The provider rebuilds its `Passflow` instance when app settings change the scopes, and the session exchange kept the first instance, whose `hostedUpgrade` was never enabled. The app received `unmet_authentication_requirements` instead of the user being asked for a second factor. The exchange now steps up on the current instance.

## [0.25.0] - 2026-11-09

### Changed

- Requires `@passflow/core` ^0.30.1 (was ^0.29.0), for `passflow.hostedUpgrade`.
- Under an OIDC parent (`parent_challenge_id` in the URL) the provider always calls `/auth/session/exchange`, with the hosted session cookie only: it sends no `Authorization` header and refreshes no stored token first. The `prompt=login` and stored-token `max_age` checks the SDK made before the exchange are removed; the server judges the hosted session and answers 403 when it falls short.
- Exchange answers: 401 or 400 shows the sign-in form (`login_required` to the app under `prompt=none`). A 403 under `prompt=none` sends `interaction_required` to the app. A 403 naming `acr_values` or `max_age` opens the step-up dialog on `passflow.hostedUpgrade` and retries the exchange once; if the step-up is cancelled or fails, the app gets `unmet_authentication_requirements` when `acr_values` was asked, and the sign-in form shows when only `max_age` was. A 403 naming neither shows the sign-in form.
- Errors sent to the app follow the request's `response_mode`: a query-string redirect, or a POST form for `form_post`.
- While the step-up dialog is open under a parent, the "continuing" status shows behind it instead of the sign-in form.

### Added

- `{ form_post: { action, fields } }` answers from auth endpoints and the exchange are submitted as a hidden POST form, so apps registered with `response_mode=form_post` receive their code.
- `UpgradeProvider` prop `facade`: the upgrade facade to install and elevate through (default `passflow.upgrade`). `PassflowProvider` passes `passflow.hostedUpgrade` under a parent challenge, turns the upgrade dialog on there, and does not patch `fetch` for it.

## [0.24.0] - 2026-11-09

### Changed

- Fonts ship with the package. `style.css` no longer imports Google Fonts: Inter (variable, opsz and weight axes) and Gasoek One are served from `dist/fonts/` by relative `url()`, so a bundler that processes CSS (Vite, webpack) emits them on the app's own origin. No request goes to `fonts.googleapis.com` or `fonts.gstatic.com`, and a Content-Security-Policy needs only `font-src 'self'`. The family names are unchanged. Gasoek One ships its Latin subset only; it renders the "Secured by PASSFLOW" mark.

## [0.23.0] - 2026-11-08

### Changed

- Requires `@passflow/core` ^0.29.0 (was ^0.28.0). Its `authRedirect()` is now async and follows the app's mode: in SDK mode hosted sign-in returns an authorization code, which core redeems with PKCE. Core accepts URL tokens only for apps in Simple mode.
- After a sign-in that leaves for an external target, the hosted login reads the app's mode from `getAppSettings()`. A Simple-mode app gets its tokens in the URL fragment. An SDK-mode app, or an app whose settings don't say Simple, is sent to the address with nothing in it. If the settings can't be read, the screen shows "unavailable" with a retry, and nothing is sent.
- New `PassflowProvider` prop `handOff: { scopes?, state? }`: the scopes and `state` the app asked for when it opened the hosted login. In Simple mode `refresh_token` goes to the app only when those scopes include `offline` or `offline_access`, and `state` is echoed in the fragment. Without `handOff`, `getUrlWithTokens` returns every stored token, as before.
- A federated sign-in start carries `parent_challenge_id` from the page URL. In Simple mode it also carries the app's `state` and asks for the app's scopes. In SDK mode it asks for the sign-in scopes.
- Email-link approval is one click: the approval page shows the app and where and when the sign-in started, with "Sign in" and "This wasn't me" equally prominent. There is no code to type, and the waiting tab shows none. This needs the matching Passflow server, which accepts an approval without a code. `LoginPasswordlessWaitingState.matchCode` is removed, and `LoginPasswordlessApprovalFormState.onApprove` takes no argument.
- A waiting tab under an OIDC sign-in follows the `redirect_url` its status poll returns.

### Added

- The provider takes hosted sign-in code landings (`SignIn` source `oidc-landing`) and applies their tokens to the live instance. A refused landing (`Error` op `oidc.redirect`) sets `federatedLandingOutcome` to `'failed'`.
- A landing with `#access_token=` in the fragment is recognised and waits for the app id, like `?access_token=`.

### Fixed

- The sign-in page could render empty when app settings arrived while the app id was still being discovered, or when a late settings write overwrote values set meanwhile.
- The provider no longer rebuilds its `Passflow` instance when settings arrive or when the scopes are recomputed to the same set. `keyStoragePrefix`, `tokenExchange`, `platform`, `refreshCoordination` and `refreshStrikes` are read when the provider mounts.
- `useAuthCloudRedirect` no longer leaves an unhandled promise rejection. Failures arrive as an `Error` event.
- The hosted session exchange refreshes an expired access token before it asks for a code, so silent sign-in keeps working after the access token expires.
- A `#tfa_token` landing makes no session-exchange request. Under an OIDC sign-in it shows the second-factor screen even when a hosted session already exists.

## [0.22.0] - 2026-11-08

### Changed

- The consent page reads `consent_challenge_id` from its URL, where it used to read `parent_challenge_id`. It needs a Passflow server that sends `consent_challenge_id` in the consent link. Against an older server it shows "Invalid consent link".

## [0.21.0] - 2026-11-07

### Changed

- Requires `@passflow/core` ^0.28.0 (was ^0.26.0). Its exports, re-exported here, now include `SERVICE_UNAVAILABLE_ERROR_ID` and `SERVICE_UNAVAILABLE_MESSAGE`.
- When Passflow cannot be reached, or its gateway answers 502, 503 or 504, every sign-in screen now shows "Passflow is temporarily unavailable. Please try again in a moment." This covers sign-in and sign-up, the emailed code, the approve screen, the passwordless completion, the new password screen, invitations and the redirect check. Those screens used to show their own copy for a network failure. On the emailed code that copy asked the user to go back and start again.
- Tokens a federated sign-in returns in the URL (`?access_token=`) are now verified by core before they are saved, against the server's published keys and the app id. The provider takes them once the app id is known, so a hosted login that discovers its app still ends on "You're signed in". A token that fails verification leaves the sign-in form and saves nothing.

## [0.20.3] - 2026-11-05

### Fixed

- Resending an email link or OTP now keeps the invite from the first attempt. An invite-only app refused the resend for a new user.
- Resending an email link now asks for a tenant when the first attempt did. It used to ask for none.
- Forgot password with a username now reaches its success screen, and its resend goes by username. The screen used to show an error after the reset had been sent.
- The forgot-password success screen names the identity just submitted, not an `email` or `phone` left in the page URL.
- An opened email link sends its completion once under React StrictMode. It used to send it twice in development.
- An opened email link or a reloaded waiting tab that owes a second factor now stays in the flow on a hash router or under a path prefix. A provider-level `twoFactorVerifyPath` now also applies to the OTP screens.

## [0.20.2] - 2026-11-05

### Fixed

- Email link, OTP and forgot-password no longer fail to start on an app that doesn't list the server's default redirect in its redirect URLs. These calls, along with passkey sign-up and the OTP resend, now name an address only when the request gave one (`successAuthRedirect`, `successResetRedirect`).
- An opened email link whose answer is the sign-in page now shows "You're signed in". It used to treat that page as another address, which sent the user back to the sign-in form or showed an error.

### Changed

- With no target given, an email link, OTP or password reset now ends where the server's answer says: the app's first registered redirect URL, or the server's default if the app has none. Put the URL you want first in the list. This changes the ending for an app that lists the server's default with another URL ahead of it: users now go to that first URL. A tab waiting for its link to be approved ends on the default redirect from the app's settings.
- A `redirect_url` left on the sign-in, sign-up or forgot-password page URL is no longer carried into the attempt. Pass `successAuthRedirect` or `successResetRedirect` instead.

## [0.20.1] - 2026-11-05

### Fixed

- A federated sign-in that owes its second factor no longer ends on a bare 404 on the hosted login. The federated return carries `#tfa_token=` and no `appid`, so the provider ran app-id discovery: that held back the flow, so the landing navigated to the unprefixed `/two-factor-verify`, and it picked the default login app, under which the server refuses the token. On a page served by the API's own origin, with no app id configured, the provider now takes the app from the token's `aud` and skips discovery. It also adds `appid` to the 2FA URL, so a reload keeps the app. An `appId` prop still wins, and any other page behaves as before.
- A sign-in with nowhere to go now says so. When the target is the sign-in page itself, or there is no target, the user sees "You're signed in" and stays, with no tokens in the address bar, instead of landing back on the sign-in form as if it had failed. This covers sign-in, sign-up, magic link, OTP, 2FA, invitation and password reset endings, and a federated landing on the login page, with or without PKCE. Any other target still gets the redirect.

### Changed

- Validate the redirect target before completing sign-in. Sign-in now goes through `checkRedirectUrl` before it leaves for a full URL passed in `successAuthRedirect`, and an error screen appears if that fails. Add the URLs you pass to the app's redirect URLs. Requires `@passflow/core` 0.26.0 and a server with `POST /auth/redirect/check`.
- "Go back" on the error screen now only follows a path on the current origin. Any other target goes to `/`.
- The 2FA finished screen now reads "You're signed in", and the old "Successful verification! But there is no redirect URL" screen is gone.

## [0.20.0] - 2026-11-05

### Breaking

- The server must have the enrolment route (`GET /auth/2fa/enrollment`) before an app takes this version. A server without it answers 404, and every 2FA sign-in stops at "We could not continue your sign-in. Try again."
- Removed props: `signInPath` on `TwoFactorVerifyForm` and `TwoFactorRecoveryForm` (use `onBackToSignIn`), `twoFactorSetupPath` on `TwoFactorVerifyForm` and `TwoFactorVerifyFlow`, `useV2Flow` on `TwoFactorVerifyFlow`.
- Removed fields: `retryCountdown` on `useTwoFactorSetupMagicLink`'s return, `shouldAutoRedirect` on `TwoFactorError`.
- The wrapper classes `passflow-2fa-verify`, `passflow-2fa-recovery` and `passflow-2fa-setup` are gone, so custom CSS on them stops matching. These screens now render through `LoginScreen`.
- `TwoFactorSetupForm` no longer resets after `onComplete` when you pass one.

### Added

- First-time 2FA enrolment on the verify screen. The screen reads the server's enrolment state before asking for a code, then shows one of: the code entry, for an enrolled user; an emailed setup link, sent only on a tap with up to three sends; setup on the spot, with QR, secret, code and recovery codes, finishing with the same code; or "contact your administrator".
- `LoginScreen` states `two-factor-code`, `two-factor-setup` and `two-factor-recovery-codes`, each with Storybook stories. `LoginStatus` gains a secondary action, a busy primary action, an error line and a `working` tone. Also exported: their types, `signInSearch` and `isTerminalTwoFactorError`.
- `onEnded` and `onBackToSignIn` on `TwoFactorVerifyForm` and `TwoFactorRecoveryForm`, `onBackToSignIn` on `TwoFactorSetupForm`, and the `rate_limited` type on `TwoFactorErrorType`.

### Changed

- Requires `@passflow/core` `^0.25.0`.
- The setup link page uses the same look as direct setup and calls only what a link session may call. A used link says so and offers sign-in. Link error screens have the heading "We could not open this link".
- The sign-in search (`appid`, `parent_challenge_id`) now carries across the second factor screens, without attempt secrets such as `otp` or `token`.
- `.passflow-button--clean` has a transparent background, not white, so its text can be read in the dark theme.
- Code boxes narrow to fit their container, so six-digit boxes are 47.67px wide rather than 48px.

### Fixed

- The dead Set Up 2FA link on the verify screen is gone. It left a new user on a required app with no way forward.
- Eight-digit TOTP codes no longer run past the card.
- A rate limit on any of these screens shows its own message, not the server's fixed "15 minutes" text.
- A verify or recovery form whose sign-in has ended now says so and offers sign-in. Its "Redirecting to sign in..." message never redirected.
- `TwoFactorChallenge` sends one challenge under React StrictMode, not two, so it no longer spends two of the three budget units.

## [0.19.0] - 2026-11-04

### Added

- Cross-device magic-link sign-in. With PKCE on, the tab that asked for the link shows a 4-digit code and finishes sign-in itself once the link is approved. The device that opens the link shows the request details, asks for that code, and offers Approve and Deny. Resend replaces the request, and the tab waits on the new one.
- `federatedLanding` prop on `Passflow` (`'app'` by default, or `'login-page'`). With `'login-page'`, PKCE on and no `parent_challenge_id`, a federated sign-in returns to the login page, which finishes it and forwards to the app with tokens, once. `useProvider` takes the same value as its third argument.
- `federatedLandingOutcome` on `NavigationContext`: `'signed-in'` or `'failed'` after a federated landing.
- `LoginScreen` states `passwordless-waiting` and `passwordless-approval`, each with Storybook stories. Also exported: the `FederatedLanding` and `FederatedLandingOutcome` types, and the approval message helpers from the utils.

### Changed

- Requires `@passflow/core` `^0.24.0`.
- Federated PKCE landings now run from a committed effect through core's `deferFederatedLanding`, so they hold under React 18 StrictMode.

### Fixed

- A refused parent challenge (`error.auth.flow.parent.expired`, `.not.found`, `.completed`) shows its own message on the form instead of marking the credential fields invalid. Start again reloads the page without `parent_challenge_id`.
- `match_code` from a passwordless start is no longer put in the query of the verify screen.

## [0.18.0] - 2026-11-03

### Added

- Email verification code step. When an app's registration policy requires a verified email, `/auth/register` and `/auth/login` may answer with a challenge instead of tokens. Sign-up and sign-in then show a code screen bound to that challenge. The submitted code goes to `/auth/validate`, and its answer continues the flow as before: second factor, PKCE or redirect. Resend repeats the original request. Cancel goes back to the form.
- When the server's code budget is spent and it emails a link instead, the flow shows a "check your email" screen with no code input. The link opens the reset-password screen with a continuation grant. That screen titles itself "Create your password" and signs the user in with the tokens `/auth/password/change` returns.
- `useEmailCodeStep()` (with `UseEmailCodeStep` and `UseEmailCodeStepOptions` types) drives the code step for custom UIs. Also exported: `EmailCodeStep`, `EmailVerificationStep`, `readEmailVerificationStep`, `emailCodeStepReducer`, `initialEmailCodeStepState`, and the error helpers `authErrorFrom`, `authRedirectErrorFrom`, `invitationJoinErrorFrom`, `emailCodeErrorMessage`, `newPasswordErrorMessage`, `serverMessageFor` and `isPasswordSavedRateLimit`.
- `LoginScreen` states `email-code` and `new-password`, and an `info` tone for the `status` state, each with a Storybook story.
- `Button` honours `aria-disabled`: it looks disabled and ignores clicks but stays focusable, so focus is not lost while a resend cooldown runs.

### Changed

- Requires `@passflow/core` `^0.22.0`, which adds `verifyEmailCode` and the `EmailVerificationRequired` event.
- For these error ids the forms show the server's localized `error.message` instead of fixed copy: `error.registration.email.domain_not_allowed`, `email.required`, `email.not_verified_by_provider`, `error.invite.email.domain_not_allowed`, `error.verification.code.rate_limited`, and wrong, expired or used codes. The same list applies to errors that arrive in the URL from a federated sign-in. Other ids keep the fixed copy.
- The reset-password screen is built on `LoginScreen`. Its outer wrapper class is unchanged, but the elements inside it are different, so `custom_css` rules aimed at its inner classes need updating.

### Fixed

- A 429 from the server is recognised whether core passes it on as a `PassflowError` or as a raw HTTP error, so rate limits show the rate-limit message instead of a generic failure.
- A URL error message containing a literal `%` no longer breaks decoding.

## [0.17.0] - 2026-11-03

### Changed

- Requires `@passflow/core` `^0.21.0`: one token refresh per browser across tabs, with transient failures kept apart from the end of a session. See core's `docs/token-refresh.md`, "Migrating from 0.20.1". What reaches React apps: a network error or 5xx during refresh no longer signs the user out; `SessionExpired` fires only at a real end; `SignOut` fires once per sign-out.
- `SessionExpiredReason` is core's type, re-exported from the package root as before. It adds `'successor_timeout'` and `'identity_changed'`, so `useSessionExpired` and `AuthProvider`'s `onSessionExpired` can receive them. An exhaustive `switch` over the reason needs the new cases.

### Added

- `useRefreshStatus()` returns `{ isFailing, since, nextRetryAt }` while token refresh is failing transiently (`RefreshFailing` until `RefreshRecovered`), for a "reconnecting" notice. Call it in a component that lives as long as the app: a component that mounts mid-episode starts idle.

### Fixed

- `PassflowProvider` disposes the `Passflow` instances it replaces (its state changes on app ID discovery and app settings) and the one it holds on unmount. From core 0.21 each instance holds refresh timers, a `BroadcastChannel` and Web Locks, so an undisposed one went on acting as another tab.

## [0.16.0] - 2026-11-03

### Breaking

- `react-router` is no longer a peer dependency, and the package does not import it. The only peers are `react` and `react-dom`, `^18 || ^19`. `PassflowFlow` keeps its own small router, so it works the same in an app that routes with React Router, TanStack Router, Wouter, another router, or none. A host that installed `react-router` only for this package can remove it.
- `PassflowFlow` no longer picks up a host React Router `<Router>`, and the console warning about `routerType` inside one is gone. Inside an app router in browser mode it shares the address bar with it: each side sees the other's navigations, and Back reaches both. Mount it on a catch-all route (`/auth/*` in React Router, `/auth/$` in TanStack Router, `<Route path="/auth" nest>` in Wouter).
- `pathPrefix` is an absolute path from the root of the URL. When it is not given, the flow takes it from the first URL it sees, so `<PassflowFlow />` on `/auth` or `/auth/signin` uses `/auth`. Before, inside a host router, it was relative to the parent route.
- `TwoFactorSetupMagicLinkFlow` no longer uses React Router's `useParams`. It reads the token from the URL segment after `/two-factor-setup-magic-link/`, or from a new `token` prop.

### Added

- `<PassflowFlow />` with no props works: browser history, prefix from the URL, every screen at a fixed path under it (`/signin`, `/signup`, `/verify-challenge-otp`, `/two-factor-setup-magic-link/:token`, …).
- Full control: pass `location` and `navigate` together and the app's router owns the location, for example a TanStack Router memory history. Their types are exported as `PassflowFlowLocation` and `PassflowFlowNavigate`.
- `PassflowFlow` serves the 2FA setup magic link (`/two-factor-setup-magic-link/:token`) as one of its screens.

### Fixed

- Forms inside `PassflowFlow` read search params from the flow's location. In memory or hash mode, or under `location` + `navigate`, they read the address bar, which never carried them; forgot-password then threw "Invalid default method param".

### Internal

- Tests run the zero-config flow inside React Router, TanStack Router and Wouter (jsdom), and inside a TanStack Router app in Chromium. `@tanstack/react-router` and `wouter` are dev dependencies; `react-router` stays one, for those tests and the docs.
- The consumer type check installs no router.

## [0.15.1] - 2026-11-02

### Fixed

- `PassflowFlow` navigates through its own router whatever the provider's `router` prop says. With the default value, every step inside the flow did a full page load through `window.location` to an unprefixed path, leaving a memory, hash or host router. Hosts that pass `router="react-router"` were not affected.
- A navigation asked for with `replace: true` inside `PassflowFlow` replaces the history entry. It pushed a new one, because `replace` was handed to React Router as part of the destination.
- The passwordless OTP screen and the 2FA verify form name the code field with a visible "Verification code" label. They used hidden text only, which fails WCAG labelling (axe `label-title-only`) once a wrong code shows an error.

### Added

- `FieldOtp` takes an optional `label`: the field then draws its own visible label above the boxes. `labelledBy` still works; a field takes one or the other. New stories: With label, With label error.
- `PassflowProps`, the props of `PassflowFlow`, is exported from the package root.

### Changed

- `lodash` and `tailwind-merge` are no longer dependencies. lodash is CommonJS, so it could not be tree-shaken and added about 70 KB minified to an app's bundle; tailwind-merge resolved Tailwind class conflicts in a library that styles only with `passflow-*` classes.

### Internal

- CI loads the packed package in plain Node through both `require` and `import`, and fails if either throws or the two expose different exports.
- README examples import from `@passflow/react` instead of the old package name.
- Two flaky UI tests fixed: the Storybook audits wait for the theme to settle, and the FieldOtp length test no longer depends on keystroke timing.

## [0.15.0] - 2026-11-02

### Breaking

- `react-router` is now a required peer dependency, `^7.0.0 || ^8.0.0`, and is no longer bundled, so the SDK and the host share one router. `react-router-dom` is not a peer. A host on React Router 7 adds `react-router`, which `react-router-dom` 7 already installs; a host on React Router 8 needs React 19.2.7 or later, as React Router 8 itself does. Hosts on React Router 6 are no longer supported. A host that routes with Wouter or TanStack Router installs `react-router` too, because the package imports it.
- `PassflowFlow` inside a host React Router `<Router>` now uses that router. Mount it under a splat route, `<Route path="/auth/*" element={<PassflowFlow />} />`; `pathPrefix` is then relative to that route, and `routerType` is ignored with a console warning. Before, a nested flow ran a private router of its own. A flow with no host router behaves as before.
- The CommonJS entry is `dist/index.cjs`, renamed from `dist/index.cjs.js`. Under the package's `"type": "module"`, Node loaded the old file as an empty module, so `require('@passflow/react')` returned nothing; it now returns the full export set. React Router 8 is ESM-only, so a CommonJS consumer on it relies on Node's `require(esm)`.
- Requires Node `^22.12.0 || ^24.0.0 || >=26.0.0` (`engines`), the same lines as `@passflow/core`.

### Changed

- Requires `@passflow/core` 0.20.1 or later, up from 0.19.0.
- One-time-code fields are one input instead of one per digit. The browser's one-time-code autofill works, a whole code pastes in one go, and numeric codes accept digits only, with the numeric keypad on phones. The boxes look as before, and `custom_css` aimed at `.passflow-field-otp` still styles each box.
- An app's `customCss` is rendered as a `<style>` element inside `#passflow-wrapper`, and only when it is set, instead of in `document.head`. No `HelmetProvider` is needed.
- Developed on React 19. React 18 is still supported and tested in CI.

### Added

- `FieldOtp`, the code field above, with its Storybook stories.

### Fixed

- `TwoFactorSetupMagicLinkFlow` reads `:token` from the host's router. With the router bundled it read a separate copy and never saw the host's route params.
- Type declarations resolve under `moduleResolution` `node16`, `nodenext` and `bundler`, and the `require` entry has its own `.d.cts` declarations. CI type-checks the packed package as a consumer would, on TypeScript 5.9 and 7, with React 19 and React Router 8 and with React 18 and React Router 7.
- The ESM and CommonJS entries load in plain Node with no DOM, as server rendering needs. 0.14.0 threw `window is not defined` at module load, and its ESM entry failed to link its named imports from `lodash`.
- The `option` button's accessible name is all of its visible text, label and hint, so a voice-control user can say what they see (WCAG 2.5.3, flagged by axe 4.14).

### Removed

- The runtime dependencies `react-otp-input`, `react-helmet-async`, `history` and `tailwindcss-scoped-preflight`. `terser` is build-only, and React Router is no longer bundled.

Dependencies: `@simplewebauthn/browser` 14, `react-error-boundary` 6, `query-string` 10 and `tailwind-merge` 3 at runtime, with `input-otp` new. The toolchain moves to TypeScript 7, Vite 8.3, Vitest 5, Biome 2, pnpm 12 and Storybook 10.6; none of it ships.

## [0.14.0] - 2026-11-02

### Changed

- Password sign-up under an OIDC parent reaches the relying party. The provider's interceptor now covers `/auth/register`, so a sign-up on a PKCE app carries `parent_challenge_id` like sign-in does and follows the server's redirect back to the app.
- The line shown while a session is handed over to the app is `ContinuingStatus`, a themed library component, instead of an inline-styled placeholder.
- Requires `@passflow/core` 0.19.0 or later, up from 0.18.0.

Needs a server that accepts an OIDC parent on password sign-up (Passflow `src/v0.22.0`).

## [0.13.0] - 2026-10-30

### Added

- Every sign-in path reaches the 2FA screen when the server asks for a second factor: sign-up, password reset, the typed OTP and the emailed link join sign-in's password and passkey paths, and `PassflowProvider` sends a federated landing that carries `#tfa_token=` there too. The route is the mounted flow's own, or the new `twoFactorVerifyPath` prop on `PassflowProvider`, `SignUp`, `VerifyChallengeOTP` and `ResetPassword`. A signed-in user who opens a `#tfa_token=` link stays where they are.
- A "Trust this device" switch on the 2FA verify and recovery forms, off by default and labelled through `trustDeviceLabel`. Ticked, the server trusts the browser, and its later sign-ins skip the second factor while the app trusts devices.
- `useTwoFactorVerify().verify(code, options?)` and `.useRecoveryCode(code, options?)` take `{ trustDevice }`.
- `useTrustedDevices()` lists the user's trusted devices on the app and revokes one.
- `Button` gains a `link` variant, which the 2FA forms' "use a recovery code" links now use; `Switch` gets its Storybook stories.

### Changed

- Requires `@passflow/core` 0.18.0 or later, up from 0.17.0.

Needs a server that asks for the second factor on every sign-in path and sets trusted-device cookies (Passflow `src/v0.18.0`).

## [0.12.0] - 2026-10-29

### Added

- The device verification page asks for a second factor when the CLI's app requires one. `/oidc/device/authenticate` says so with `second_factor_required` and `second_factor_methods`, and that ticket can no longer approve. The page asks for an authenticator code, or a recovery code instead, posts it to `/oidc/device/second-factor`, and approves with the ticket that answers, which records both factors. A consent tap and the passkey mode approve straight after the factor; full login lands on the usual approval screen.
- `useDeviceVerify` gains a `second_factor` status, `isSecondFactorPending`, `secondFactorMethods` and `submitSecondFactor`.
- A `second-factor` `LoginScreen` state, with a catalogued Storybook story for entering a code, checking it, and a wrong code. It uses the sign-in's own two-factor copy and switches between an authenticator code and a recovery code.
- The device error taxonomy gains `second_factor_invalid` and `missing_second_factor`, each with the page's own copy.

Needs a server that sends `second_factor_required` (Passflow `src/v0.16.1`). Against an older server the page behaves as in 0.11.0.

## [0.11.0] - 2026-10-28

### Changed

- Requires `@passflow/core` 0.17.0 or later, up from 0.15.0. Nothing in this package's own code changed for it — `useUpgrade`, `UpgradeProvider` and `UpgradeDialog` behave exactly as in 0.10.0, and the one core symbol the provider imports as a value, `requiredAcrLevel`, is unaffected.

### Removed

- Twenty-eight names are no longer re-exported. `src/index.ts` carries `export * from '@passflow/core'`, so this package republishes core's entry surface; core withdrew these across 0.16.0 and 0.17.0, and they therefore leave this package's surface too. The published entry goes from 184 exported names to 156.

  Sixteen upgrade assembly functions, none of which a consumer was meant to call — the step-up flow is driven through `passflow.upgrade` and this package's `useUpgrade`:
  `attachUpgradeAuth`, `barOf`, `coreOutcomeToError`, `createUpgradeClient`, `createUpgradeFacade`, `handleChallenge`, `mergeChallenges`, `parseAcrToken`, `parseMaxAge`, `planReplay`, `readAcrValues`, `readUpgradeChallenge`, `settleAxiosOutcome`, `settleFetchOutcome`, `tagUpgradeOutcome`, `upgradeFetch`.

  Twelve types that only those functions produced, so no public API could hand a consumer a value of any of them:
  `ChallengeContext`, `ChallengeInput`, `ChallengeReadOptions`, `ChallengeReading`, `CoreOutcome`, `InterceptionScope`, `MaxAgeReading`, `ReplayHints`, `ReplayPlan`, `Settlement`, `UpgradeFacadeDeps`, `UpgradeInterceptorOptions`.

  `ChallengeChannel` and `UpgradeSessionPin` were part of that second group until review found each is still exposed by a public signature — `UpgradeChallenge.channels` and `AuthService.readSessionPin()` — so both remain exported. Everything the step-up UI needs is unchanged: `classifyUpgradeError`, `requiredAcrLevel`, the `isUpgrade*` predicates, the error classes, `UpgradeChallenge`, `UpgradeFacade` and the factor types.

## [0.10.0] - 2026-10-28

### Added

- `UpgradeDialog`, the UI for an assurance upgrade (step-up authentication). A request answered with an RFC 9470 challenge elevates the session and replays itself; this is what the user sees while that happens. It is a library component with a catalogued Storybook story per supported state, including the terminal ones: attempts exhausted, a session changed under the user, a retryable transport failure versus a final one, and an elevation that succeeded only to be challenged again.
- `useUpgrade` and `UpgradeProvider`. The provider wires the dialog to a configured `Passflow` instance and requires `@passflow/core` 0.15.0 or later; the hook reads the context and installs nothing, so a host rendering its own prompt can use it alone. A cancelled prompt resolves `null` rather than throwing.
- `Spinner`, with its own story.
- A `description` prop on the `option` button variant, exposed as an accessible description rather than folded into the name.

### Fixed

- The `option` button folded its hint into the accessible name, which read `"Authenticator appEnter the code from your app"`. The name is now pinned to the label through `aria-labelledby`, with the hint exposed through a merged `aria-describedby`.
- Eight Storybook accessibility audits were scoped to `#storybook-root`, which Radix's `Dialog.Portal` leaves empty and marks `aria-hidden`. They had been passing vacuously, auditing nothing at all. They now scope to `[role="dialog"]` and fail on an empty render.
- `pnpm test` no longer fails with `browserType.launch: Executable doesn't exist` after a `@playwright/test` bump. The script installs its browser first, which costs under a second when one is already present.

### Removed

- `upgrade-required-placeholder.tsx`, the internal stand-in the real dialog replaces. It was never exported from the package entry.

## [0.9.1] - 2026-10-26

### Fixed

- The consent screen no longer auto-focuses Allow. Pressing Enter on a freshly loaded `ConsentFlow` previously granted every requested scope; neither button takes initial focus now, so Deny stays a true peer of Allow.

## [0.9.0] - 2026-10-26

### Added

- `ConsentFlow`, the OIDC consent screen as an SDK flow. Mount it on `/web/consent`; it composes the same `LoginScreen` as sign-in, so consent no longer drifts from the rest of the hosted pages. It is standalone and needs no `PassflowProvider`: the staged request is addressed by `parent_challenge_id` on the URL and read with a same-origin cookie.
- `useConsent` and its types (`UseConsentProps`, `ConsentStatus`, `ConsentInfo`, `ConsentError`, `ConsentScopeMetadata`) for hosts that render their own consent UI. Decisions carry the server's CSRF token and honour both `query` and `form_post` response modes.
- A `consent` state on `LoginScreen` (`LoginConsentState`, `LoginConsentScope`): per-scope switches that all start granted, with Allow and Deny as peer actions.

### Fixed

- `Switch` now generates a unique input id. Every instance previously used the id `switch`, so with more than one on a page each label resolved to the first input and clicking a later row toggled the first. Pass `id` to override.

## [0.8.3] - 2026-08-19

### Removed

- The dead first-generation CLI authentication UI: the `cli-browser-auth`, `cli-qr-auth`, and `cli-auth` form components and the `useCLIAuth` hook, along with their exports and the `cli_browser` / `cli_qr` routes. They drove the server's superseded `/cli/auth` flow, whose completion endpoint was disabled server-side as a token-injection risk, so the UI could not complete a login. CLI authentication is served by the RFC 8628 device verification flow (`DeviceVerifyFlow` / `useDeviceVerify`), which is unaffected.

## [0.8.2] - 2026-08-19

### Fixed

- `PassflowFlow` no longer gates its first render on a peer-dependency check that could never fail. The check dynamically imported `react-router-dom` to detect a missing install, but the same module is imported statically, so an absent dependency fails at module load and the handler was unreachable. Consumers previously rendered an empty first paint while the check resolved; that render is gone, along with the `INEFFECTIVE_DYNAMIC_IMPORT` build warning.

## [0.8.1] - 2026-07-28

Version 0.8.1 is the first registry release after 0.7.1 and includes the previously unreleased 0.8.0 device-verification work.

### Added

- A typed, Storybook-backed `LoginScreen` component system covering credential, passkey, code-entry, invitation, device-approval, status, and general-error states.
- RFC 8628 device verification through `DeviceVerifyFlow`, `useDeviceVerify`, typed device errors, and explicit device approval screens.
- Shared CLI browser and QR authentication state mapping through the component library.
- Bundled country flags and an improved international phone field with no runtime dependency on third-party flag assets.
- Storybook accessibility tooling and Playwright coverage for authentication states, interactions, responsive layouts, themes, and accessibility.
- Typed authentication error classification and shared login-theme and invitation-chrome mapping utilities.

### Changed

- Sign-in, sign-up, invitation, CLI authentication, device verification, passwordless verification, and error screens now consume the shared UI component library instead of maintaining flow-local visual implementations.
- Authentication styling now resolves through the existing `--passflow-*` design tokens, with Storybook serving as the supported-state catalog.
- Build, Storybook, Vitest, Playwright, Vite, and pnpm tooling were upgraded and aligned with CI.
- The npm package now rebuilds during `prepack` and excludes demo, test, Storybook, and Playwright declarations from the published artifact.

### Fixed

- OIDC credential flows no longer cancel the relying party callback with a competing post-login navigation after the interceptor has followed `redirect_url`.
- Sign-in and sign-up user-facing errors no longer expose raw backend or redirect details.
- Password, phone, icon, switch, provider, focus, loading, and validation states received accessibility and interaction fixes.

[0.8.2]: https://github.com/usepassflow/passflow-react-sdk/compare/v0.8.1...v0.8.2
[0.8.1]: https://github.com/usepassflow/passflow-react-sdk/compare/v0.7.1...v0.8.1
