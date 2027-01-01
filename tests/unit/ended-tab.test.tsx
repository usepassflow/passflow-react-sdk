import * as core from '@passflow/core';
import * as pkg from '@passflow/react';
import { act, type ByRoleMatcher, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axios from 'axios';
import { type ReactElement, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keyFixture, requestFixture, requestId, rights, signStart, tenantId } from '../../src/test/bank-lock-fixtures';
import { invitationFixture, tenantId as membersTenantId, tenantFixture } from '../../src/test/tenant-members-fixtures';
import {
  cookie,
  deferred,
  endSession,
  noContent,
  page,
  type Reply,
  refused,
  signIn,
  stubPushBrowser,
  usePage,
} from './support/cookie-page';
import { jwt } from './support/handoff-harness';

/*
 * A cookie app's tab whose session ended because another user signed in in another tab: the browser's cookies are now
 * theirs. Nothing in this package may then send a request, open a prompt or leave the page for the user who is gone.
 *
 * Every export of the package has a row. A `signed-in` row lists the actions of the hook or component, each as steps.
 * The last step runs twice: in a live tab, where it must send or ask something, and in a tab that has just ended, where
 * it must not. The live run proves that the step does what its name says.
 */

type Tab = {
  net: ReturnType<typeof page>;
  push: ReturnType<typeof stubPushBrowser>;
  challenge: ReturnType<typeof deferred<Reply>>;
  show: (shown: boolean) => void;
};
/** Gets what the row's hook returns now. `ready` waits for what the step needs on the page. */
type Step<T = any> = ((hook: T, tab: Tab) => unknown) & { ready?: () => Promise<unknown> };
type SignedIn = {
  kind: 'signed-in';
  use?: () => unknown;
  ui?: ReactElement;
  /** Each action's steps. Without steps, mounting is the action. */
  actions: Record<string, Step[]>;
  /** What an action still does in an ended tab, with a comment that says why it may. Default: nothing. */
  allowed?: Record<string, string[]>;
  /** Enrols this browser's device key, which sign-in approvals need. */
  deviceKey?: boolean;
};
const hook = <T,>(use: () => T, actions: Record<string, Step<T>[]>, options: Partial<SignedIn> = {}): SignedIn => ({
  kind: 'signed-in',
  use,
  actions,
  ...options,
});
const component = (ui: ReactElement, actions: Record<string, Step[]>, options: Partial<SignedIn> = {}): SignedIn => ({
  kind: 'signed-in',
  ui,
  actions,
  ...options,
});

/**
 * Uses the last element that matches: a confirmation repeats the name of the button that opened it. It may still be on
 * its way. The wait is shorter than a test's time limit, so that a failure names the element.
 */
function onLast(role: ByRoleMatcher, name: string | RegExp | undefined, use: (element: HTMLElement) => unknown): Step {
  const find = () => screen.findAllByRole(role, { name }, { timeout: 3000 });
  return Object.assign(async () => use((await find()).at(-1)!), { ready: find });
}
const click = (name: string | RegExp) => onLast('button', name, (button) => fireEvent.click(button));
const type = (value: string) => onLast('textbox', undefined, (field) => fireEvent.change(field, { target: { value } }));
const answer =
  (path: string, reply: Reply): Step =>
  (_, { net }) =>
    net.routes.set(path, reply);
/** The button is not there once the session has ended. */
const clickIfShown = (name: RegExp): Step =>
  Object.assign(
    () => {
      const button = screen.queryByRole('button', { name });
      if (button) fireEvent.click(button);
    },
    { ready: click(name).ready },
  );
const allowNotifications: Step = (_, { push }) => push.allow();
const remount: Step[] = [(_, { show }) => show(false), (_, { show }) => show(true)];

const code = '123456';
const emailOnly = answer('/v2/user/2fa/methods', {
  data: { registered_methods: [{ method: 'email_otp', code_sent_to_hint: 'r***' }], total_count: 1 },
});
const deviceLimit = answer('/user/device/push', refused(409, 'error.2fa.push.device_limit'));
const holdChallenge: Step = (_, { net, challenge }) => net.routes.set('/auth/device/challenge', challenge.promise);
const answerChallenge: Step = (_, { challenge }) => challenge.resolve({ data: { challenge: 'late' } });
const invitation = jwt({ type: 'invite', tenant_name: 'Notes', inviter_name: 'Ann', exp: Math.floor(Date.now() / 1000) + 900 });

// A signature started before the end still opens the key prompt. It is harmless: core refuses the request that follows.
const keyPrompt = ['WebAuthn'];

const Elevate = () => {
  const { elevate } = pkg.useUpgrade();
  return (
    <button type='button' onClick={() => void elevate({ acrValues: '2', maxAge: 60 })}>
      Verify
    </button>
  );
};

const manageMembers: Record<string, Step[]> = {
  mount: [],
  'invite by email': [type('n@example.test'), clickIfShown(/^Invite$/)],
  'invite with a link': [clickIfShown(/^Invite$/)],
  resend: [clickIfShown(/^Resend/)],
  'get the link': [clickIfShown(/^Get link/)],
  'cancel an invitation': [click(/^Cancel/), clickIfShown(/^Cancel invitation$/)],
  'change a role': [
    click(/^Change role Grace/),
    onLast('combobox', 'Role', (field) => fireEvent.change(field, { target: { value: 'user' } })),
    clickIfShown(/^Change role$/),
  ],
  'remove a member': [click(/^Remove Grace/), clickIfShown(/^Remove$/)],
};

const signedIn = {
  BankLockKeysPage: component(<pkg.BankLockKeysPage />, {
    mount: [],
    add: [click('Add a key'), click('Continue')],
    remove: [click(/^Remove/), click('Remove')],
  }),
  BankLockRequestPage: component(
    <pkg.BankLockRequestPage tenantId={tenantId} requestId={requestId} />,
    {
      mount: [],
      sign: [click('Sign with security key')],
      'use the key': [click('Sign with security key'), click('Use security key')],
      veto: [click('Veto'), click('Veto')],
      reject: [click('Reject'), click('Reject')],
    },
    { allowed: { 'use the key': keyPrompt } },
  ),
  InvitationJoin: component(
    <pkg.InvitationJoin signInPath='/web/signin' />,
    { accept: [clickIfShown(/^Accept/)] },
    // The page has nobody to join now, so it asks for a sign-in.
    { allowed: { accept: ['go to /web/signin'] } },
  ),
  LoginButton: component(<pkg.LoginButton />, { 'sign out': [clickIfShown(/reader@example.test/)] }),
  PassflowProvider: hook(pkg.usePassflow, {
    'refresh the session': [(client) => client.refreshToken()],
    'restore the session': [(client) => client.restoreSession()],
  }),
  Passkey: component(<pkg.Passkey />, {
    mount: [],
    'add a passkey': [click('Create a Passkey')],
    'add a security key': [click('Add a Security Key')],
    'rename a passkey': [click('Actions for Laptop'), click(/^Rename/), click('Save')],
    'remove a passkey': [click('Actions for Laptop'), click(/^Remove/)],
    'rename a security key': [click('Actions for Stick'), click(/^Rename/), click('Save')],
    'remove a security key': [click('Actions for Stick'), click(/^Remove/)],
    'open the recovery codes': [click('Get recovery codes')],
    'get recovery codes': [click('Get recovery codes'), click('Show my codes')],
  }),
  PushEnrolment: component(
    <pkg.PushEnrolment serviceWorkerUrl='/worker.js' />,
    {
      'turn on': [click('Turn on')],
      'allow notifications': [click('Turn on'), allowNotifications],
      'answer the challenge': [holdChallenge, click('Turn on'), allowNotifications, answerChallenge],
      'turn off': [click('Turn on'), allowNotifications, click('Turn off')],
      'turn off elsewhere': [deviceLimit, click('Turn on'), allowNotifications, click(/^Turn off/)],
    },
    { deviceKey: true },
  ),
  TenantMembers: component(<pkg.TenantMembers tenantId={membersTenantId} />, manageMembers),
  TenantMembersPage: component(<pkg.TenantMembersPage tenantId={membersTenantId} />, manageMembers),
  TrustedDevices: component(<pkg.TrustedDevices />, {
    mount: [],
    revoke: [click(/^Revoke Unknown/), click('Revoke')],
    'revoke all': [click('Revoke all'), click('Revoke all')],
    'turn off approvals': [click(/^Turn off approvals/), click('Turn off')],
  }),
  TwoFactorPreferredMethodForm: component(<pkg.TwoFactorPreferredMethodForm />, {
    mount: [],
    choose: [click('Email code')],
    'choose none': [click(/^No preference/)],
  }),
  TwoFactorSetupForm: component(<pkg.TwoFactorSetupForm />, {
    mount: [],
    begin: [click('Get Started')],
    confirm: [click('Get Started'), type(code), click('Confirm & Enable')],
    'get recovery codes': [emailOnly, ...remount, click('Get recovery codes')],
    'confirm recovery codes': [emailOnly, ...remount, click('Get recovery codes'), type(code)],
  }),
  UpgradeProvider: component(
    <pkg.UpgradeProvider renderDialog={recordDialog}>
      <Elevate />
    </pkg.UpgradeProvider>,
    { elevate: [click('Verify')] },
  ),
  attachAuth: hook(pkg.usePassflow, {
    request: [
      () => {
        const client = axios.create();
        pkg.attachAuth(client);
        return client.get('/orders');
      },
    ],
  }),
  useAuth: hook(pkg.useAuth, {
    logout: [(auth) => auth.logout()],
  }),
  useBankLockKeys: hook(pkg.useBankLockKeys, {
    mount: [],
    reload: [(keys) => keys.reload()],
    add: [(keys) => keys.add('Desk')],
    remove: [(keys) => keys.askRemove('desk-key'), (keys) => keys.confirmRemove()],
  }),
  useBankLockRequest: hook(
    () => pkg.useBankLockRequest(tenantId, requestId),
    {
      mount: [],
      reload: [(request) => request.reload()],
      sign: [(request) => request.startSign()],
      'use the key': [(request) => request.startSign(), (request) => request.finishSign()],
      veto: [(request) => request.ask('veto'), (request) => request.confirm()],
      withdraw: [(request) => request.ask('withdraw'), (request) => request.confirm()],
    },
    { allowed: { 'use the key': keyPrompt } },
  ),
  useJoinInvite: hook(pkg.useJoinInvite, { join: [(join) => join.fetch(invitation)] }),
  useLogout: hook(pkg.useLogout, { logout: [(logout) => logout.fetch()] }),
  usePassflow: hook(pkg.usePassflow, {
    'update the profile': [(client) => client.updateProfile({ first_name: 'Ann' } as never)],
    'prove an address change': [
      (client) => client.requestAddressChangeProof({ type: 'email', address: 'n@example.test' } as never),
    ],
    'create a tenant': [(client) => client.createTenant('Notes')],
    'read a tenant': [(client) => client.tenant.getTenantDetails('notes')],
    'invite someone': [(client) => client.requestInviteLink({ email: 'n@example.test' } as never)],
  }),
  usePushEnrolment: hook(
    () => pkg.usePushEnrolment('/worker.js'),
    {
      'turn on': [(approvals) => approvals.turnOn()],
      'allow notifications': [(approvals) => approvals.turnOn(), allowNotifications],
      'answer the challenge': [holdChallenge, (approvals) => approvals.turnOn(), allowNotifications, answerChallenge],
      'turn off': [(approvals) => approvals.turnOn(), allowNotifications, (approvals) => approvals.turnOff()],
      'turn off elsewhere': [
        deviceLimit,
        (approvals) => approvals.turnOn(),
        allowNotifications,
        (approvals) => approvals.turnOff('phone'),
      ],
      'read the status again': [(approvals) => approvals.turnOn(), allowNotifications, ...remount],
    },
    { deviceKey: true },
  ),
  useRecoveryCodesByCode: hook(() => pkg.useRecoveryCodesByCode('email_otp'), {
    start: [(codes) => codes.start()],
    complete: [(codes) => codes.start(), (codes) => codes.complete(code)],
  }),
  useSessions: hook(pkg.useSessions, {
    mount: [],
    refetch: [(sessions) => sessions.refetch()],
    revoke: [(sessions) => sessions.revoke('session-z')],
    'sign out others': [(sessions) => sessions.signOutOthers()],
  }),
  useTenantMembers: hook(() => pkg.useTenantMembers(membersTenantId), {
    mount: [],
    reload: [(members) => members.reload()],
    invite: [(members) => members.invite('n@example.test', 'user')],
    resend: [(members) => members.resend('invite-1')],
    'get the link': [(members) => members.getLink('invite-1')],
    'change a role': [(members) => members.askChangeRole('grace'), (members) => members.changeRole('user')],
    'remove a member': [(members) => members.askRemove('grace'), (members) => members.confirm()],
    'cancel an invitation': [(members) => members.askCancel('invite-1'), (members) => members.confirm()],
  }),
  useTrustedDevices: hook(pkg.useTrustedDevices, {
    mount: [],
    refetch: [(devices) => devices.refetch()],
    revoke: [(devices) => devices.revoke('phone')],
    'revoke all': [(devices) => devices.revokeAll()],
    'turn off approvals': [(devices) => devices.turnOffPush('phone')],
  }),
  useTwoFactorManage: hook(pkg.useTwoFactorManage, {
    disable: [(manage) => manage.disable(code)],
    'regenerate codes': [(manage) => manage.regenerateCodes(code)],
  }),
  useTwoFactorMethods: hook(pkg.useTwoFactorMethods, {
    refresh: [(methods) => methods.refresh()],
    remove: [(methods) => methods.removeMethod('m1')],
  }),
  useTwoFactorPreferredMethod: hook(pkg.useTwoFactorPreferredMethod, {
    mount: [],
    refetch: [(preference) => preference.refetch()],
    set: [(preference) => preference.setPreferred('email_otp')],
    clear: [(preference) => preference.clearPreferred()],
  }),
  useTwoFactorSetup: hook(pkg.useTwoFactorSetup, {
    mount: [],
    begin: [(setup) => setup.beginSetup()],
    confirm: [(setup) => setup.beginSetup(), (setup) => setup.confirmSetup(code)],
  }),
  useTwoFactorStatus: hook(pkg.useTwoFactorStatus, {
    mount: [],
    refetch: [(status) => status.refetch()],
  }),
  useUpgrade: hook(pkg.useUpgrade, {
    elevate: [(upgrade) => upgrade.elevate({ acrValues: '2', maxAge: 60 })],
  }),
  useUserPasskeys: hook(pkg.useUserPasskeys, {
    mount: [],
    add: [(keys) => keys.createUserPasskey()],
    rename: [(keys) => keys.editUserPasskey('Desk', 'laptop')],
    remove: [(keys) => keys.deleteUserPasskey('laptop')],
  }),
  useUserSecurityKeys: hook(pkg.useUserSecurityKeys, {
    mount: [],
    add: [(keys) => keys.createUserSecurityKey()],
    rename: [(keys) => keys.editUserSecurityKey('Desk', 'stick')],
    remove: [(keys) => keys.deleteUserSecurityKey('stick')],
  }),
  withAuth: hook(pkg.usePassflow, { request: [() => pkg.withAuth(fetch)('/orders')] }),
} satisfies Record<string, SignedIn>;

const otherKinds = {
  /** Acts for the person who is signing in: credentials, a link's token or a second-factor token. */
  'sign-in': [
    'AccountRecovery',
    'AccountRecoveryForm',
    'ForgotPassword',
    'ForgotPasswordSuccess',
    'PassflowFlow',
    'ResetPassword',
    'SignIn',
    'SignInForm',
    'SignUp',
    'SignUpForm',
    'TwoFactorChallenge',
    'TwoFactorPasskeyForm',
    'TwoFactorPushForm',
    'TwoFactorRecoveryForm',
    'TwoFactorSentCodeForm',
    'TwoFactorSetupFlow',
    'TwoFactorSetupMagicLinkFlow',
    'TwoFactorVerifyFlow',
    'TwoFactorVerifyForm',
    'VerifyChallengeMagicLink',
    'VerifyChallengeOTP',
    // The list of the screens in this table.
    'passflowScreens',
    'startHostedSignIn',
    'useAccountRecovery',
    'useAntiBot',
    'useAuthCloudRedirect',
    'useEmailCodeStep',
    'useForgotPassword',
    'useGoogleNative',
    'usePasswordlessComplete',
    'useProvider',
    'usePushWait',
    'useResetPassword',
    'useSignIn',
    'useSignInEnding',
    'useSignUp',
    'useTwoFactorChallenge',
    'useTwoFactorSetupMagicLink',
    'useTwoFactorVerify',
  ],
  /** Another proof decides, not this session: a device proof or an administrator's bearer token. */
  'no-session': ['PushApprovalFlow', 'usePushApproval', 'UserRecovery', 'createUserRecoveryClient', 'useUserRecovery'],
  /** The hosted login page's own cookie. */
  'hosted-page': ['ConsentFlow', 'DeviceVerifyFlow', 'SignOutFlow', 'useConsent', 'useDeviceVerify', 'useSignOut'],
  /** Reads what core holds or tells, and sends nothing. */
  cache: [
    'readAuthLevel',
    'useAuthLevel',
    'useMembership',
    'usePassflowStore',
    'useRefreshStatus',
    'useSessionExpired',
    'useUser',
  ],
  /** Reads the app's public settings. */
  public: ['useAppSettings'],
  /** Draws its props, or handles the page itself. */
  ui: [
    'AntiBotCheck',
    'AuthLevelBadge',
    'BankLockKeysView',
    'BankLockRequestView',
    'Button',
    'ContinuingStatus',
    'CountryFlag',
    'Dialog',
    'DialogClose',
    'DialogContent',
    'DialogDescription',
    'DialogFooter',
    'DialogHeader',
    'DialogOverlay',
    'DialogPortal',
    'DialogTitle',
    'DialogTrigger',
    'FieldOtp',
    'FieldPassword',
    'FieldPhone',
    'FieldSelect',
    'FieldText',
    'Icon',
    'KeyList',
    'KeyListAction',
    'KeyListStack',
    'Link',
    'LoginAccountHint',
    'LoginAlert',
    'LoginButtonView',
    'LoginScreen',
    'Popover',
    'PopoverAnchor',
    'PopoverContent',
    'PopoverTrigger',
    'ProvidersBox',
    'PushEnrolmentView',
    'Spinner',
    'Switch',
    'TenantMembersView',
    'TrustedDevicesView',
    'TwoFactorPreferredMethodView',
    'UpgradeChallengeView',
    'UpgradeDialog',
    'UpgradeFactorList',
    'UpgradeStatus',
    'UserRecoveryView',
    'WindowCover',
    'useNavigation',
    'useOutsideClick',
  ],
  /** A constant, a class or a pure function. */
  value: [
    'DEFAULT_FACTOR_LABELS',
    'INERT_UPGRADE_CONTEXT',
    'PASSFLOW_PUSH_SERVICE_WORKER',
    'UPGRADE_FACTOR_CODE_CONTRACTS',
    'USER_RECOVERY_AUDIT_LOG_MISSING_ERROR_ID',
    'USER_RECOVERY_RATE_LIMITED_ERROR_ID',
    'USER_RECOVERY_STEP_UP_REQUIRED_ERROR_ID',
    'UpgradeContext',
    'UserRecoveryError',
    'authLevelFromAcr',
    'bankLockKeysScreen',
    'bankLockKeysTitle',
    'bankLockRequestScreen',
    'bankLockRequestScreenTitle',
    'describeAssuranceBar',
    'describeUserAgent',
    'dialogOutcomeFromError',
    'formatBankLockTime',
    'readAssuranceBar',
    'setupErrorMessage',
    'toDialogFactors',
    'toDialogState',
    'upgradeCodeNoticeText',
    'upgradeDialogDismissHandler',
    'upgradeResendErrorMessage',
  ],
};

/** Not an export of its own, but it sends the app's requests as `withAuth` does. */
const createClient = hook(pkg.usePassflow, { request: [(client) => client.createClient().get('/orders')] });

let prompts: string[];
beforeEach(() => {
  prompts = [];
});
function recordDialog({ open }: { open: boolean }) {
  if (open) prompts.push('dialog');
  return null;
}

const publicPaths = ['/settings', '/settings/password', '/app/settings'];
const device = {
  id: 'phone',
  user_agent: '',
  trusted: true,
  current: false,
  push_approval: true,
  created_at: '2026-12-01T00:00:00Z',
};
const key = (id: string, name: string) => ({
  id,
  name,
  enrolled_at: '2026-12-01T00:00:00Z',
  last_auth_at: '2026-12-02T00:00:00Z',
});
const lockRequest = `/user/bank-lock/tenants/${tenantId}/requests/${requestId}`;
const answers: Record<string, Reply> = {
  '/user/device/key': { status: 201, data: {} },
  '/auth/device/challenge': { data: { challenge: 'device' } },
  '/user/device/push': noContent,
  '/user/bank-lock/keys': { data: { keys: [keyFixture()] } },
  [lockRequest]: { data: requestFixture({ viewer: rights({ can_sign: true, can_veto: true, can_cancel: true }) }) },
  [`${lockRequest}/sign/start`]: { data: signStart() },
  [`/user/tenant/${membersTenantId}`]: { data: tenantFixture() },
  [`/user/tenant/${membersTenantId}/invitations`]: { data: { invites: [invitationFixture()] } },
  '/user/passkey': { data: [key('laptop', 'Laptop')] },
  '/user/webauthn': { data: [key('stick', 'Stick')] },
  '/user/sessions': { data: { sessions: [{ id: 'session-z', current: false }] } },
  '/user/2fa/status': { data: { enabled: false, recovery_codes_remaining: 0 } },
  '/user/2fa/setup/begin': { data: { secret: 'JBSWY3DP', qr_code: '', otpauth_url: 'otpauth://totp/x?secret=JBSWY3DP' } },
  '/v2/user/2fa/setup/start': { data: { setup_id: 'setup', code_sent_to: 'r***', recovery_codes: ['A1B2C3D4'] } },
  '/v2/user/2fa/trusted-devices': { data: { devices: [device] } },
  '/v2/user/2fa/preferred-method': { data: { preferred_method: 'totp' } },
  '/v2/user/2fa/methods': {
    data: {
      registered_methods: [
        { method: 'totp', reaches_acr_max: '2', requires_prepare: false },
        { method: 'email_otp', reaches_acr_max: '2', requires_prepare: true },
      ],
      total_count: 2,
    },
  },
};

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

async function openTab(row: SignedIn) {
  const net = page({
    path: `/web/account?invite_token=${invitation}`,
    settings: { push: { webpush_vapid_public_key: 'AQID' }, recovery: { methods: ['recovery_code'] } },
    provider: { deviceKey: row.deviceKey ?? false, upgrade: { renderDialog: recordDialog } },
  });
  const refresh_challenge = 'A'.repeat(43);
  net.routes.set('/auth/login', { data: { ...cookie('1'), refresh_challenge } });
  net.routes.set('/auth/refresh', { data: { ...cookie('1'), refresh_challenge } });
  for (const [path, reply] of Object.entries(answers)) net.routes.set(path, reply);

  const push = stubPushBrowser();
  const ask = push.asked.getMockImplementation()!;
  push.asked.mockImplementation(() => {
    prompts.push('notification permission');
    return ask();
  });
  const askKey = async () => {
    prompts.push('WebAuthn');
    throw new DOMException('Closed', 'NotAllowedError');
  };
  vi.stubGlobal('PublicKeyCredential', class {});
  Object.defineProperty(navigator, 'credentials', { value: { get: askKey, create: askKey }, configurable: true });
  vi.spyOn(window, 'open').mockImplementation((url) => {
    net.navigations.push(String(url));
    return null;
  });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);

  const signedInPage = {} as { current: ReturnType<typeof usePage> };
  let current: unknown;
  let show: Tab['show'] = () => undefined;
  const Use = () => {
    current = row.use?.();
    return row.ui ?? null;
  };
  const App = () => {
    signedInPage.current = usePage();
    const [shown, setShown] = useState(false);
    show = (next) => act(() => setShown(next));
    return shown ? <Use /> : null;
  };
  render(
    <net.Provider>
      <App />
    </net.Provider>,
  );
  const client = await signIn(signedInPage);
  if (row.deviceKey) await act(async () => void (await client.enrolDeviceKey()));

  const tab: Tab = { net, push, challenge: deferred<Reply>(), show: (shown) => show(shown) };
  return {
    client,
    async run(step: Step) {
      if (!row.use) await step(undefined, tab);
      else {
        await act(async () => {
          // A step-up waits for the user, so an action may never settle.
          void Promise.resolve(step(current, tab)).catch(() => undefined);
        });
      }
      await settle();
    },
    clear() {
      net.requests.length = 0;
      net.navigations.length = 0;
      prompts.length = 0;
    },
    /** Requests and prompts. */
    acts: () => [
      ...net.requests.filter(({ path }) => !publicPaths.includes(path)).map(({ method, path }) => `${method} ${path}`),
      ...prompts,
    ],
    navigations: () => net.navigations.map((to) => `go to ${to}`),
  };
}

/** Runs the action up to its last step, ends the session if asked, and runs that last step. */
async function lastStepOf(row: SignedIn, action: string, ended: boolean) {
  const tab = await openTab(row);
  const steps: Step[] = [(_, { show }) => show(true), ...row.actions[action]!];
  const last = steps.pop()!;
  for (const step of steps) await tab.run(step);
  // An ended tab loads nothing more, so what the last step needs has to be there before the end.
  await last.ready?.();
  tab.clear();
  if (ended) await endSession(tab.client);
  await tab.run(last);
  return tab;
}

const cases = Object.entries({ ...signedIn, 'usePassflow().createClient': createClient } as Record<string, SignedIn>).flatMap(
  ([name, row]) => Object.keys(row.actions).map((action) => ({ name, action, row })),
);

/*
 * A test that reaches its time limit goes on running. The next test has to wait for it: two at once leave React's `act`
 * open, and then every later test in this file fails.
 */
let running: Promise<void> | undefined;
afterEach(() => running?.catch(() => undefined));
const whole = (test: (one: (typeof cases)[number]) => Promise<void>) => (one: (typeof cases)[number]) => {
  running = test(one);
  return running;
};

describe('A tab whose session ended because another user signed in', () => {
  it('has a row for every export of this package', () => {
    const own = Object.keys(pkg).filter((name) => !(name in core));
    const rows = [...Object.keys(signedIn), ...Object.values(otherKinds).flat()];
    const how =
      'Edit the table in tests/unit/ended-tab.test.tsx. An export that sends a request or opens a prompt for the ' +
      'signed-in user gets a row in `signedIn`, with all its actions. Any other goes in the list of `otherKinds` that fits.';
    expect(
      own.filter((name) => !rows.includes(name)),
      `Exports without a row. ${how}`,
    ).toEqual([]);
    expect(
      rows.filter((name) => !own.includes(name)),
      `Rows without an export: remove them. ${how}`,
    ).toEqual([]);
    expect(
      rows.filter((name, index) => rows.indexOf(name) !== index),
      `Rows given twice. ${how}`,
    ).toEqual([]);
  });

  it.each(cases)(
    '$name: "$action" acts in a live tab',
    whole(async ({ row, action }) => {
      const tab = await lastStepOf(row, action, false);
      await waitFor(() => expect(tab.acts()).not.toEqual([]));
    }),
  );

  it.each(cases)(
    '$name: "$action" does nothing in the ended tab',
    whole(async ({ row, action }) => {
      const tab = await lastStepOf(row, action, true);
      expect([...tab.acts(), ...tab.navigations()]).toEqual(row.allowed?.[action] ?? []);
    }),
  );
});
