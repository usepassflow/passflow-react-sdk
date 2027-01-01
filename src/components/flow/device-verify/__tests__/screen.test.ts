import { describe, expect, it, vi } from 'vitest';
import type { UseDeviceVerifyProps } from '@/hooks/use-device-verify';
import { deviceErrorOfType } from '@/utils';
import { getDeviceLoginScreenProps } from '../screen';

const device = (overrides: Partial<UseDeviceVerifyProps> = {}): UseDeviceVerifyProps => ({
  status: 'ready',
  info: {
    mode: 'consent',
    user_code: 'WDJB-MJHT',
    app_name: 'Passflow CLI',
    csrf_token: 'csrf-token',
    methods: { password: true, passkey: true },
  },
  error: null,
  email: null,
  grantedScopes: [],
  requiredScopes: [],
  claims: [],
  awaitsApproval: false,
  noScopeOn: false,
  toggleScope: vi.fn(),
  isAuthenticated: false,
  isSecondFactorPending: false,
  secondFactorMethods: [],
  submitCode: vi.fn(),
  signInWithPassword: vi.fn().mockResolvedValue(undefined),
  signInWithPasskey: vi.fn().mockResolvedValue(undefined),
  approve: vi.fn().mockResolvedValue(undefined),
  confirmWithPassword: vi.fn().mockResolvedValue(undefined),
  confirmWithPasskey: vi.fn().mockResolvedValue(undefined),
  submitSecondFactor: vi.fn().mockResolvedValue(undefined),
  clearError: vi.fn(),
  ...overrides,
});

describe('getDeviceLoginScreenProps', () => {
  it('maps consent to the canonical credential state and preserves one-tap approval', () => {
    const value = device();
    const screen = getDeviceLoginScreenProps(value);

    expect(screen?.state.kind).toBe('credentials');
    if (screen?.state.kind !== 'credentials') throw new Error('expected credentials state');

    expect(screen.state.notice).toMatchObject({ code: 'WDJB-MJHT' });
    screen.state.onPassword?.({
      method: 'email_or_username',
      emailOrUsername: 'jack@example.com',
      phone: '',
      password: 'secret',
    });
    expect(value.confirmWithPassword).toHaveBeenCalledWith('jack@example.com', 'secret');
  });

  it('replaces full-login credentials with approval after authentication', () => {
    const before = getDeviceLoginScreenProps(
      device({
        info: {
          mode: 'full_login',
          user_code: 'WDJB-MJHT',
          app_name: 'Passflow CLI',
          csrf_token: 'csrf-token',
          methods: { password: true, passkey: true },
        },
      }),
    );
    expect(before?.state.kind).toBe('credentials');

    const value = device({
      status: 'signed_in',
      isAuthenticated: true,
      email: 'jack@example.com',
      info: {
        mode: 'full_login',
        user_code: 'WDJB-MJHT',
        app_name: 'Passflow CLI',
        csrf_token: 'csrf-token',
        methods: { password: true, passkey: true },
      },
    });
    const after = getDeviceLoginScreenProps(value);

    expect(after?.state).toMatchObject({
      kind: 'device-approval',
      code: 'WDJB-MJHT',
      identity: 'jack@example.com',
      busy: false,
    });
    if (after?.state.kind !== 'device-approval') throw new Error('expected device approval state');
    after.state.onApprove();
    expect(value.approve).toHaveBeenCalledOnce();
  });

  it.each([
    ['consent', 'You approved Passflow CLI'],
    ['full_login', 'You approved Passflow CLI'],
    ['passkey', "You're signed in to Passflow CLI"],
  ] as const)('ends %s mode with "%s"', (mode, title) => {
    const info = { mode, app_name: 'Passflow CLI', csrf_token: 'csrf-token', methods: { password: true, passkey: true } };

    expect(getDeviceLoginScreenProps(device({ status: 'done', info }))?.chrome.title).toBe(title);
  });

  it('keeps authenticated approval visible while approval is working', () => {
    const screen = getDeviceLoginScreenProps(
      device({
        status: 'working',
        isAuthenticated: true,
        email: 'jack@example.com',
        info: {
          mode: 'full_login',
          user_code: 'WDJB-MJHT',
          app_name: 'Passflow CLI',
          csrf_token: 'csrf-token',
          methods: { password: true, passkey: true },
        },
      }),
    );

    expect(screen?.state).toMatchObject({ kind: 'device-approval', busy: true, identity: 'jack@example.com' });
  });

  it('maps a recoverable passkey error to retry instead of another automatic wait', () => {
    const retry = vi.fn().mockResolvedValue(undefined);
    const error = deviceErrorOfType('passkey_failed');
    const screen = getDeviceLoginScreenProps(
      device({
        status: 'ready',
        error,
        confirmWithPasskey: retry,
        info: {
          mode: 'passkey',
          app_name: 'Passflow CLI',
          csrf_token: 'csrf-token',
          methods: { password: false, passkey: true },
        },
      }),
    );

    expect(screen?.state.kind).toBe('passkey-progress');
    if (screen?.state.kind !== 'passkey-progress') throw new Error('expected passkey state');
    expect(screen.state.working).toBe(false);
    expect(screen.state.recoverable).toBe(true);
    screen.state.onRetry?.();
    expect(retry).toHaveBeenCalledOnce();
  });

  it('offers the passkey as a button, not a wait, when a vendor check must answer first', () => {
    const confirm = vi.fn().mockResolvedValue(undefined);
    const screen = getDeviceLoginScreenProps(
      device({
        status: 'ready',
        confirmWithPasskey: confirm,
        info: {
          mode: 'passkey',
          app_name: 'Passflow CLI',
          csrf_token: 'csrf-token',
          methods: { password: false, passkey: true },
          bot_mode: 'human_only',
          anti_bot: { provider: 'hcaptcha', site_key: 'site-key' },
        },
      }),
    );

    expect(screen?.state.kind).toBe('passkey-progress');
    if (screen?.state.kind !== 'passkey-progress') throw new Error('expected passkey state');
    expect(screen.state.working).toBe(false);
    expect(screen.state.message).toBe('Complete the check below, then continue with your passkey.');
    screen.state.onAction?.();
    expect(confirm).toHaveBeenCalledOnce();
  });

  it('maps refused mode to a terminal state with no retry', () => {
    const screen = getDeviceLoginScreenProps(
      device({
        status: 'refused',
        error: deviceErrorOfType('mode_disabled'),
      }),
    );

    expect(screen?.state).toMatchObject({ kind: 'status', tone: 'disabled' });
    if (screen?.state.kind !== 'status') throw new Error('expected status state');
    expect(screen.state.recoverable).toBeUndefined();
    expect(screen.state.onRetry).toBeUndefined();
  });

  it('names the turned-off method when the info leaves no way to sign in', () => {
    const screen = getDeviceLoginScreenProps(device({ status: 'refused' }));

    expect(screen?.state).toMatchObject({
      kind: 'status',
      tone: 'disabled',
      testId: 'device-mode-disabled',
      message: 'This sign-in method is turned off. Sign in another way.',
    });
  });

  it.each(['consent', 'full_login', 'passkey'] as const)(
    'lets someone already signed in approve in %s mode, whatever methods the info lists',
    (mode) => {
      const methods = { password: false, passkey: false };
      const info = { mode, user_code: 'WDJB-MJHT', app_name: 'Passflow CLI', csrf_token: 'csrf-token', methods };
      const screen = getDeviceLoginScreenProps(
        device({ status: 'signed_in', isAuthenticated: true, awaitsApproval: true, info }),
      );

      expect(screen?.state.kind).toBe('device-approval');
    },
  );

  it('asks for the second factor before any approval, in every mode', () => {
    for (const mode of ['consent', 'full_login', 'passkey'] as const) {
      const value = device({
        status: 'second_factor',
        isSecondFactorPending: true,
        secondFactorMethods: ['totp', 'recovery_codes'],
        email: 'jack@example.com',
        info: {
          mode,
          user_code: 'WDJB-MJHT',
          app_name: 'Passflow CLI',
          csrf_token: 'csrf-token',
          methods: { password: true, passkey: true },
        },
      });
      const screen = getDeviceLoginScreenProps(value);

      expect(screen?.state).toMatchObject({
        kind: 'second-factor',
        methods: ['totp', 'recovery_codes'],
        identity: 'jack@example.com',
        busy: false,
      });
      if (screen?.state.kind !== 'second-factor') throw new Error('expected second-factor state');
      screen.state.onSubmit('totp', '123456');
      expect(value.submitSecondFactor).toHaveBeenCalledWith('totp', '123456');
    }
  });

  it('passes on the authenticator code length the server named, and none when it named none', () => {
    const owing = { status: 'second_factor', isSecondFactorPending: true, secondFactorMethods: ['totp'] } as const;

    expect(getDeviceLoginScreenProps(device({ ...owing, secondFactorTotpDigits: 8 }))?.state).toMatchObject({
      kind: 'second-factor',
      totpDigits: 8,
    });
    const unknown = getDeviceLoginScreenProps(device({ ...owing }))?.state;
    if (unknown?.kind !== 'second-factor') throw new Error('expected second-factor state');
    expect(unknown.totpDigits).toBeUndefined();
  });

  it('keeps the second-factor screen while the code is checked', () => {
    const screen = getDeviceLoginScreenProps(
      device({ status: 'working', isSecondFactorPending: true, secondFactorMethods: ['totp'] }),
    );

    expect(screen?.state).toMatchObject({ kind: 'second-factor', busy: true });
  });

  it('asks once, in the subtitle, to compare the code with the terminal', () => {
    const info = (mode: 'consent' | 'full_login') => ({
      mode,
      user_code: 'WDJB-MJHT',
      app_name: 'Passflow CLI',
      csrf_token: 'csrf-token',
      methods: { password: true, passkey: true },
    });

    for (const mode of ['consent', 'full_login'] as const) {
      const screen = getDeviceLoginScreenProps(device({ info: info(mode) }));
      expect.soft(screen?.chrome.subtitle, mode).toBe('Continue only if this code matches your terminal.');
      if (screen?.state.kind !== 'credentials') throw new Error('expected credentials state');
      expect(screen.state.notice).toMatchObject({ code: 'WDJB-MJHT' });
      expect.soft(screen.state.notice?.message, mode).toBeUndefined();
      // The sign-in buttons span the card, as the code box above them does.
      expect.soft(screen.state.actionWidth, mode).toBe('card');
    }

    const approval = getDeviceLoginScreenProps(
      device({ status: 'signed_in', isAuthenticated: true, email: 'jack@example.com', info: info('full_login') }),
    );
    expect(approval?.state.kind).toBe('device-approval');
    expect.soft(approval?.chrome.subtitle).toBe('Approve only if this code matches your terminal.');
  });

  it('marks the heading that names the app on every device approval screen', () => {
    const info = (mode: 'consent' | 'full_login') => ({
      mode,
      user_code: 'WDJB-MJHT',
      app_name: 'Passflow CLI',
      csrf_token: 'csrf-token',
      methods: { password: true, passkey: true },
    });
    const screens = [
      getDeviceLoginScreenProps(device({ info: info('consent') })),
      getDeviceLoginScreenProps(device({ info: info('full_login') })),
      getDeviceLoginScreenProps(
        device({ status: 'signed_in', isAuthenticated: true, email: 'jack@example.com', info: info('full_login') }),
      ),
    ];

    expect(screens.map((screen) => screen?.state.kind)).toEqual(['credentials', 'credentials', 'device-approval']);
    for (const screen of screens) {
      expect(screen?.chrome).toMatchObject({ titleTestId: 'device-consent-app-name' });
      expect(screen?.chrome.title).toContain('Passflow CLI');
    }
  });

  it('returns no presentation while loading', () => {
    expect(getDeviceLoginScreenProps(device({ status: 'loading', info: null }))).toBeNull();
  });
});

describe('what approving a device grants', () => {
  // A GET /oidc/device/info body from a server that lists the access.
  const info = {
    mode: 'consent' as const,
    user_code: 'WDJB-MJHT',
    app_name: 'Passflow CLI',
    csrf_token: 'csrf-token',
    methods: { password: true, passkey: true },
    resources: [{ uri: 'http://localhost:8090/mcp', name: 'Sample' }],
    scopes: ['openid', 'mcp', 'offline_access'],
    scope_metadata: [
      { scope: 'openid', label: 'Sign in', description: 'Confirm your identity' },
      { scope: 'mcp', label: 'mcp', description: '' },
      { scope: 'offline_access', label: 'Offline access', description: 'Stay signed in (refresh tokens)' },
    ],
  };
  const access = {
    resources: [{ uri: 'http://localhost:8090/mcp', name: 'Sample' }],
    choices: {
      scopes: [
        { scope: 'openid', label: 'Sign in', description: 'Confirm your identity' },
        { scope: 'mcp', label: 'mcp', description: undefined },
        { scope: 'offline_access', label: 'Offline access', description: 'Stay signed in (refresh tokens)' },
      ],
    },
  };
  const noticeOf = (value: UseDeviceVerifyProps) => {
    const screen = getDeviceLoginScreenProps(value);
    if (screen?.state.kind !== 'credentials') throw new Error('expected credentials state');
    return screen.state.notice;
  };

  it('lists each resource and every scope, with the consent labels, before a one-tap approval', () => {
    expect(noticeOf(device({ info: JSON.parse(JSON.stringify(info)) }))).toMatchObject(access);
  });

  it('lists them on both full-login screens, before signing in and on the approval', () => {
    const fullLogin = { ...info, mode: 'full_login' as const };
    expect(noticeOf(device({ info: fullLogin }))).toMatchObject(access);

    const approval = getDeviceLoginScreenProps(device({ info: fullLogin, isAuthenticated: true }));
    if (approval?.state.kind !== 'device-approval') throw new Error('expected approval state');
    expect(approval.state).toMatchObject(access);
  });

  it('names a scope by itself when the server sends no label for it', () => {
    const notice = noticeOf(device({ info: { ...info, scope_metadata: undefined } }));
    expect(notice?.choices?.scopes).toMatchObject(
      info.scopes.map((scope) => ({ scope, label: scope, description: undefined })),
    );
  });

  it('keeps independent claims when a device scope is off', () => {
    const shared = { kind: 'access_list', name: 'name', entry: 'claim:name' };
    const claims = [
      shared,
      { ...shared, kind: 'scope', scope: 'mcp' },
      { kind: 'future', scope: 'mcp', name: 'rank', entry: 'claim:rank' },
    ];
    const choices = noticeOf(
      device({ info: { ...info, claims }, claims, grantedScopes: ['openid'], requiredScopes: ['openid'] }),
    )?.choices;
    expect(choices?.scopes).toMatchObject([
      { scope: 'openid', required: true, granted: true },
      { scope: 'mcp', granted: false, claims: [{ entry: shared.entry, label: 'name' }] },
      { scope: 'offline_access', granted: false },
    ]);
    expect(choices?.receives).toEqual([
      { entry: shared.entry, label: 'name' },
      { entry: 'claim:rank', label: 'rank' },
    ]);
  });

  it('keeps choices without claims', () => {
    const choices = noticeOf(device({ info, noScopeOn: true }))?.choices;
    expect(choices?.noScopeOn).toBe(true);
    expect(choices?.receives).toBeUndefined();
    expect(choices?.scopes.map(({ claims }) => claims)).toEqual([undefined, undefined, undefined]);
  });

  it.each(['signed_in', 'working'] as const)('maps final claims and required scopes during review (%s)', (status) => {
    const body = {
      ...info,
      scope_metadata: info.scope_metadata.map((row) => ({ ...row, required: row.scope === 'mcp' })),
      claims: [{ kind: 'access_list', entry: 'claim:preview', name: 'preview' }],
    };
    const error = status === 'signed_in' ? deviceErrorOfType('generic') : null;
    const screen = getDeviceLoginScreenProps(
      device({
        status,
        info: body,
        error,
        isAuthenticated: true,
        email: 'ada@example.com',
        awaitsApproval: true,
        grantedScopes: info.scopes,
        requiredScopes: ['openid'],
        claims: [
          { kind: 'custom', name: 'plan', entry: 'claim:plan', description: 'Your plan' },
          { kind: 'custom', name: 'region', entry: 'claim:region' },
        ],
      }),
    );
    if (screen?.state.kind !== 'device-approval') throw new Error('expected review');
    expect(screen.state.stopped).toBe(true);
    expect(screen.state.busy).toBe(status === 'working');
    if (error) expect(screen.state.error).toBe(error.message);
    const choices = screen.state.choices;
    expect(choices?.scopes[0]).toMatchObject({ scope: 'openid', granted: true, required: true });
    expect(choices?.scopes[1]?.required).not.toBe(true);
    expect(choices?.receives).toEqual([
      { entry: 'claim:plan', label: 'Your plan' },
      { entry: 'claim:region', label: 'region' },
    ]);
  });

  it('distinguishes full login from a stopped one-tap review', () => {
    const screen = getDeviceLoginScreenProps(
      device({
        info: { ...info, mode: 'full_login' },
        status: 'signed_in',
        grantedScopes: info.scopes,
        isAuthenticated: true,
        awaitsApproval: true,
        email: 'ada@example.com',
      }),
    );
    if (screen?.state.kind !== 'device-approval') throw new Error('expected approval');
    expect(screen.state.stopped).not.toBe(true);
    expect(screen.state.identity).toBe('ada@example.com');
  });

  it.each<[string[], string]>([
    [['tenant:z', 'tenant:a'], 'Only these tenants: z, a'],
    [['tenant:a'], 'Only these tenants: a'],
    [[], 'All your tenants'],
    [['tenant:z', 'tenant:all'], 'All your tenants'],
  ])('maps tenant access separately from the scoped line with %j selected', (on, label) => {
    const scopes = ['tenant:z', 'tenant:a', 'tenant:all'];
    const scope_metadata = scopes.map((scope) => ({ scope, label: scope, description: '' }));
    const tenants = { kind: 'access_list', name: 'tenants', entry: 'claim:tenants' };
    const claims = [tenants, { ...tenants, kind: 'scope', scope: 'tenant:z' }];
    const choices = noticeOf(
      device({ info: { ...info, scopes, scope_metadata, claims }, claims, grantedScopes: on, noScopeOn: !on.length }),
    )?.choices;
    expect(choices?.receives).toEqual([{ entry: tenants.entry, label }]);
    expect(choices?.scopes[0]).toMatchObject({
      scope: 'tenant:z',
      granted: on.includes('tenant:z'),
      claims: [{ entry: tenants.entry, label: 'tenants' }],
    });
  });

  it('shows no choices for missing or unusable lists', () => {
    const { resources: _r, scopes: _s, scope_metadata: _m, ...older } = info;
    const junk = { ...info, resources: 'none', scopes: [null, 7, ''], scope_metadata: 'x' } as unknown as typeof info;

    for (const body of [older, junk]) {
      const notice = noticeOf(device({ info: body }));
      expect(notice?.resources).toBeUndefined();
      expect(notice?.choices).toBeUndefined();
    }
  });
});
