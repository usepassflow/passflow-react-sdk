import ReactDOM from 'react-dom/client';
import { App } from './app';
import { AccountApp } from './dev-account';
import { BankLockApp } from './dev-bank-lock';
import { CookieApp } from './dev-cookie-app';
import { CookieLoginApp } from './dev-cookie-login';
import { GoogleRedirectApp } from './dev-google-redirect';
import { HostedLogin } from './dev-hosted-login';
import { InAppSignInApp } from './dev-in-app-sign-in';
import { ConsentApp, DeviceApp } from './dev-oidc-pages';
import { PasskeysApp } from './dev-passkeys';
import { PreferredMethodApp } from './dev-preferred-method';
import { PushApp } from './dev-push';
import { SessionApp } from './dev-session';
import { SignOutApp } from './dev-sign-out';
import { StepUpApp } from './dev-step-up';
import { TanStackHostApp } from './dev-tanstack-host';
import { TrustedDevicesApp } from './dev-trusted-devices';
import { TwoFactorChallengeApp } from './dev-two-factor-challenge';
import { UserRecoveryApp } from './dev-user-recovery';
import './styles/index.css';
import React from 'react';

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Root element not found');
// /tanstack/* is a TanStack Router app around the flow, /hosted/* the hosted login app's mount, /account an app's own
// page with no flow, /step-up an app page whose API asks for a step-up, /two-factor-challenge an app page with the
// SDK's TwoFactorChallenge, /in-app a page that swaps PassflowFlow for the LoginButton on sign-in, /preferred-method
// an app page with the SDK's TwoFactorPreferredMethodForm, /web/signout the sign-out confirmation as the hosted login
// app mounts it, /push the sign-in approvals host with device keys on, /user-recovery an admin page with the SDK's
// UserRecovery, /trusted-devices an app page with the SDK's TrustedDevices, /bank-lock app pages with the SDK's
// BankLockRequestPage and BankLockKeysPage, /passkeys an app page with the SDK's Passkey, /google-redirect and
// /google-native-then-redirect the plain demo in those Google sign-in modes, /session the flow with a markup-free probe that
// writes useUser() and useMembership() to window, /web/consent the OIDC consent page and /device the device verification page (both through the dev proxy), /cookie-login the hosted login page with its
// cookie session, /cookie-app/<view> an app whose tokens stay in cookies, one SDK part per view; everything else is the plain demo.
const { pathname } = window.location;
const Host = pathname.startsWith('/tanstack')
  ? TanStackHostApp
  : pathname.startsWith('/hosted')
    ? HostedLogin
    : pathname.startsWith('/account')
      ? AccountApp
      : pathname.startsWith('/step-up')
        ? StepUpApp
        : pathname.startsWith('/two-factor-challenge')
          ? TwoFactorChallengeApp
          : pathname.startsWith('/in-app')
            ? InAppSignInApp
            : pathname.startsWith('/preferred-method')
              ? PreferredMethodApp
              : pathname.startsWith('/web/signout')
                ? SignOutApp
                : pathname.startsWith('/web/consent')
                  ? ConsentApp
                  : pathname.startsWith('/device')
                    ? DeviceApp
                    : pathname.startsWith('/push')
                      ? PushApp
                      : pathname.startsWith('/user-recovery')
                        ? UserRecoveryApp
                        : pathname.startsWith('/trusted-devices')
                          ? TrustedDevicesApp
                          : pathname.startsWith('/bank-lock')
                            ? BankLockApp
                            : pathname.startsWith('/google-')
                              ? GoogleRedirectApp
                              : pathname.startsWith('/passkeys')
                                ? PasskeysApp
                                : pathname.startsWith('/session')
                                  ? SessionApp
                                  : pathname.startsWith('/cookie-login')
                                    ? CookieLoginApp
                                    : pathname.startsWith('/cookie-app')
                                      ? CookieApp
                                      : App;
ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <Host />
  </React.StrictMode>,
);
