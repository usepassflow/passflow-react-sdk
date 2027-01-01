import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConsentInfo, UseConsentProps } from '@/hooks/use-consent';
import { getConsentLoginScreenProps } from '../screen';

const info: ConsentInfo = {
  client_id: 'acme-notes-client',
  app_name: 'Acme Notes',
  app_logo_url: 'https://acme.test/logo.png',
  requested_scopes: ['openid', 'profile', 'offline_access'],
  scope_metadata: [
    { scope: 'openid', label: 'openid', description: '' },
    { scope: 'profile', label: 'View your profile', description: 'Your name and picture.' },
    { scope: 'offline_access', label: '', description: '' },
  ],
  redirect_uri: 'https://acme.test/callback',
  state: 'state-1',
  response_mode: 'query',
  first_party: false,
  csrf_token: 'csrf-token',
};

const consent = (overrides: Partial<UseConsentProps> = {}): UseConsentProps => ({
  status: 'ready',
  info,
  grantedScopes: [...info.requested_scopes],
  claims: [],
  noScopeOn: false,
  error: null,
  scopeMetadata: (scope) =>
    info.scope_metadata.find((meta) => meta.scope === scope) ?? { scope, label: scope, description: '' },
  toggleScope: vi.fn(),
  allow: vi.fn().mockResolvedValue(undefined),
  deny: vi.fn().mockResolvedValue(undefined),
  ...overrides,
});

const consentState = (value: UseConsentProps) => {
  const screen = getConsentLoginScreenProps(value);
  if (screen?.state.kind !== 'consent') throw new Error('expected a consent state');
  return { screen, state: screen.state };
};

describe('getConsentLoginScreenProps', () => {
  const originalLocation = window.location;

  beforeEach(() => {
    Object.defineProperty(window, 'location', { value: { href: '' }, writable: true });
  });

  afterEach(() => {
    Object.defineProperty(window, 'location', { value: originalLocation, writable: true });
  });

  it('renders nothing while the request is loading', () => {
    expect(getConsentLoginScreenProps(consent({ status: 'loading', info: null }))).toBeNull();
  });

  it('renders nothing when ready without request metadata', () => {
    expect(getConsentLoginScreenProps(consent({ info: null }))).toBeNull();
  });

  it('maps an unusable link to a general error that returns to login', () => {
    const screen = getConsentLoginScreenProps(
      consent({
        status: 'invalid',
        info: null,
        error: { message: 'Consent request unavailable', description: 'Return to the service and try again.' },
      }),
    );

    expect(screen?.state).toMatchObject({
      kind: 'general-error',
      message: 'Consent request unavailable',
      detail: 'Return to the service and try again.',
      actionLabel: 'Back to login',
    });
    if (screen?.state.kind !== 'general-error') throw new Error('expected general-error');

    screen.state.onAction();
    expect(window.location.href).toBe('/web');
  });

  it('falls back to generic copy when an invalid link carries no error', () => {
    const screen = getConsentLoginScreenProps(consent({ status: 'invalid', info: null }));

    expect(screen?.state).toMatchObject({ kind: 'general-error', message: 'Consent request unavailable' });
  });

  it('maps a recorded decision to a success status naming the app', () => {
    const screen = getConsentLoginScreenProps(consent({ status: 'redirecting' }));

    expect(screen?.chrome.subtitle).toBe('Returning you to Acme Notes.');
    expect(screen?.state).toMatchObject({ kind: 'status', tone: 'success', testId: 'consent-redirecting' });
  });

  it('says the service when the app has no name yet', () => {
    const screen = getConsentLoginScreenProps(consent({ status: 'redirecting', info: null }));

    expect(screen?.chrome.subtitle).toBe('Returning you to the service.');
  });

  it('puts the app name and logo in the chrome so the screen reads as THIS app asking', () => {
    const { screen } = consentState(consent());

    expect(screen.chrome).toMatchObject({
      title: 'Allow Acme Notes to access your account?',
      subtitle: 'Choose what this service may use, then allow or deny.',
      customLogo: 'https://acme.test/logo.png',
      customLogoAlt: 'Acme Notes logo',
    });
  });

  it('counts an app name of only spaces as no name', () => {
    const unnamed = { ...info, app_name: '  ' };

    expect(consentState(consent({ info: unnamed })).screen.chrome).toMatchObject({
      title: 'Allow this app to access your account?',
      customLogoAlt: 'Service logo',
    });
    expect(getConsentLoginScreenProps(consent({ status: 'redirecting', info: unnamed }))?.chrome.subtitle).toBe(
      'Returning you to the service.',
    );
  });

  it('names the signed-in account in full, on the decision screen only', () => {
    const named = { ...info, account: 'maria@example.com' };

    expect(consentState(consent({ info: named })).screen.chrome.account).toEqual({
      prompt: 'Signed in as',
      hint: 'maria@example.com',
    });
    expect(getConsentLoginScreenProps(consent({ status: 'redirecting', info: named }))?.chrome.account).toBeUndefined();
  });

  it.each([[undefined], [''], [null], [7], [{}]])('names no account for %j', (account) => {
    const { screen } = consentState(consent({ info: { ...info, account: account as never } }));

    expect(screen.chrome.account).toBeUndefined();
  });

  it('names no account for a server that sends only a masked hint', () => {
    const older = { ...info, account_hint: 'm***@example.com' };

    expect(consentState(consent({ info: older })).screen.chrome.account).toBeUndefined();
  });

  it.each([
    ['notes.acme.example', 'Allow notes.acme.example to access your account?', 'notes.acme.example'],
    [undefined, 'Allow this app to access your account?', 'This app'],
  ])('names an app without a name by its host %s, never by the client id, and omits an empty logo', (host, title, name) => {
    const unnamed = { ...info, app_name: '', app_logo_url: '', client_host: host };
    const { screen, state } = consentState(consent({ info: unnamed }));

    expect(screen.chrome.title).toBe(title);
    expect(screen.chrome.customLogo).toBeUndefined();
    expect(state.appName).toBe(name);
  });

  it('maps each listed scope with its label, description and granted flag, as switches when nothing is required', () => {
    const { state } = consentState(consent({ grantedScopes: ['openid', 'offline_access'] }));

    expect(state.scopes).toEqual([
      { scope: 'openid', label: 'openid', description: undefined, required: undefined, granted: true },
      {
        scope: 'profile',
        label: 'View your profile',
        description: 'Your name and picture.',
        required: undefined,
        granted: false,
      },
      { scope: 'offline_access', label: 'offline_access', description: undefined, required: undefined, granted: true },
    ]);
  });

  it('lists the scopes in the order the server lists them, and marks the required ones', () => {
    const mcp: ConsentInfo = {
      ...info,
      requested_scopes: ['mcp', 'notes:read', 'email', 'openid', 'offline_access'],
      scope_metadata: [
        { scope: 'openid', label: 'Confirm who you are', description: "Lets the service know it's you", required: true },
        { scope: 'offline_access', label: 'Stay connected', description: '', required: true },
        { scope: 'email', label: 'See your email address', description: '', required: false },
      ],
      resources: [
        {
          uri: 'https://notes.example/mcp',
          name: 'Sample notes',
          scopes: [{ scope: 'notes:read', label: 'Read your notes', required: true, default_on: true }],
        },
      ],
    };
    const { state } = consentState(consent({ info: mcp, grantedScopes: mcp.requested_scopes }));

    expect(state.scopes.map(({ scope, required }) => [scope, required])).toEqual([
      ['openid', true],
      ['offline_access', true],
      ['email', undefined],
    ]);
    expect(state.scopes[1]?.description).toBeUndefined();
  });

  it("lists each resource's scopes inside its card, with the switch states the hook holds", () => {
    const resources: ConsentInfo['resources'] = [
      {
        uri: 'https://notes.example/mcp',
        name: 'Sample notes',
        scopes: [
          { scope: 'notes:read', label: 'Read your notes', required: true, default_on: true },
          { scope: 'notes:write', label: '', description: 'Change notes', required: false, default_on: false },
          { scope: 7, label: 'junk' } as never,
        ],
      },
      { uri: 'https://other.example/mcp', scopes: null },
    ];
    const { state } = consentState(consent({ info: { ...info, resources }, grantedScopes: ['notes:read', 'notes:write'] }));

    expect(state.resources).toEqual([
      {
        uri: 'https://notes.example/mcp',
        name: 'Sample notes',
        scopes: [
          { scope: 'notes:read', label: 'Read your notes', description: undefined, required: true, granted: true },
          { scope: 'notes:write', label: 'notes:write', description: 'Change notes', required: undefined, granted: true },
        ],
      },
      { uri: 'https://other.example/mcp', name: undefined, scopes: undefined },
    ]);
  });

  it('draws a scope required in one card as required in every card it appears in', () => {
    const resources: ConsentInfo['resources'] = [
      { uri: 'https://a.example/mcp', scopes: [{ scope: 'notes:read', label: 'Read', required: false, default_on: false }] },
      { uri: 'https://b.example/mcp', scopes: [{ scope: 'notes:read', label: 'Read', required: true }] },
    ];
    const { state } = consentState(consent({ info: { ...info, resources }, grantedScopes: ['notes:read'] }));

    expect(state.resources?.map((resource) => resource.scopes?.[0]?.required)).toEqual([true, true]);
  });

  it('shows no scope list when the server sent no usable metadata', () => {
    const { state } = consentState(consent({ info: { ...info, scope_metadata: null as never } }));

    expect(state.scopes).toEqual([]);
  });

  it('is busy only while a decision is in flight', () => {
    expect(consentState(consent({ status: 'ready' })).state.busy).toBe(false);
    expect(consentState(consent({ status: 'working' })).state.busy).toBe(true);
  });

  it('surfaces a failed decision as the screen error', () => {
    const { state } = consentState(consent({ error: { message: 'Could not submit your decision.' } }));

    expect(state.error).toBe('Could not submit your decision.');
  });

  it('routes the screen callbacks to the hook', () => {
    const value = consent();
    const { state } = consentState(value);

    state.onToggleScope('profile');
    state.onAllow();
    state.onDeny();

    expect(value.toggleScope).toHaveBeenCalledWith('profile');
    expect(value.allow).toHaveBeenCalledTimes(1);
    expect(value.deny).toHaveBeenCalledTimes(1);
  });
});

describe('consent disclosures', () => {
  it('keeps independent claims when a scope is off', () => {
    const shared = { entry: 'claim:name', name: 'name', kind: 'access_list' };
    const claims = [
      shared,
      { ...shared, kind: 'scope', scope: 'profile' },
      { kind: 'scope', scope: 'notes:read', entry: 'claim:tags', name: 'tags' },
      { kind: 'custom', entry: 'claim:plan', name: 'plan', description: 'Your plan' },
      { kind: 'custom', entry: 'claim:team', name: 'team' },
      { kind: 'future', entry: 'claim:rank', name: 'rank', scope: 'profile' },
    ];
    const body = {
      ...info,
      requested_scopes: [...info.requested_scopes, 'notes:read'],
      resources: [{ uri: 'https://api.example', scopes: [{ scope: 'notes:read', label: 'Read notes' }] }],
      claims,
    };

    for (const granted of [true, false]) {
      const grantedScopes = granted ? body.requested_scopes : ['openid'];
      const { state } = consentState(consent({ info: body, claims, grantedScopes }));
      expect(state.scopes.find(({ scope }) => scope === 'profile')).toMatchObject({
        granted,
        claims: [{ entry: shared.entry, label: 'name' }],
      });
      expect(state.resources?.[0]?.scopes?.[0]).toMatchObject({
        granted,
        claims: [{ entry: 'claim:tags', label: 'tags' }],
      });
      expect(state.receives).toEqual([
        { entry: shared.entry, label: 'name' },
        { entry: 'claim:plan', label: 'Your plan' },
        { entry: 'claim:team', label: 'team' },
        { entry: 'claim:rank', label: 'rank' },
      ]);
    }
  });

  it('includes an undrawn mcp release only while granted', () => {
    const claims = [{ entry: 'claim:tools', name: 'tools', kind: 'scope', scope: 'mcp' }];
    const body = { ...info, claims, requested_scopes: [...info.requested_scopes, 'mcp'] };
    const map = (grantedScopes: string[]) => consentState(consent({ info: body, claims, grantedScopes })).state;
    expect(map(body.requested_scopes).receives).toEqual([{ entry: 'claim:tools', label: 'tools' }]);
    expect(map(info.requested_scopes).receives).toBeUndefined();
  });

  it('maps an empty selection without claims', () => {
    const { state } = consentState(consent({ grantedScopes: [], noScopeOn: true }));
    expect(state.noScopeOn).toBe(true);
    expect(state.receives).toBeUndefined();
    for (const row of state.scopes) expect(row.claims).toBeUndefined();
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
    const { state: choices } = consentState(
      consent({
        info: { ...info, requested_scopes: scopes, scope_metadata, claims },
        claims,
        grantedScopes: on,
        noScopeOn: on.length === 0,
      }),
    );
    expect(choices.receives).toEqual([{ entry: tenants.entry, label }]);
    expect(choices.scopes[0]).toMatchObject({
      scope: 'tenant:z',
      granted: on.includes('tenant:z'),
      claims: [{ entry: tenants.entry, label: 'tenants' }],
    });
  });
});

describe('client identity in getConsentLoginScreenProps', () => {
  const stateFor = (fields: Partial<ConsentInfo>) => consentState(consent({ info: { ...info, ...fields } })).state;
  const urlClient: Partial<ConsentInfo> = {
    client_kind: 'metadata_document',
    client_host: 'notes.acme.example',
    redirect_host: 'notes.acme.example',
  };

  it.each<[string, Partial<ConsentInfo>, Record<string, unknown>]>([
    [
      'a verified URL client',
      { ...urlClient, verified: true },
      { clientHost: 'notes.acme.example', redirectHost: 'notes.acme.example', verified: true, prominentHost: undefined },
    ],
    [
      'an unverified URL client',
      { ...urlClient, verified: false },
      { clientHost: 'notes.acme.example', verified: undefined, prominentHost: 'client' },
    ],
    ['a URL client without a verified field', urlClient, { verified: undefined, prominentHost: 'client' }],
    [
      'an unverified dynamic client',
      { client_kind: 'dynamic', redirect_host: 'acme.test', verified: false },
      { clientHost: undefined, redirectHost: 'acme.test', verified: undefined, prominentHost: 'redirect' },
    ],
    [
      'an unverified URL client without a client host',
      { client_kind: 'metadata_document', redirect_host: 'acme.test', verified: false },
      { clientHost: undefined, redirectHost: 'acme.test', prominentHost: 'redirect' },
    ],
    [
      'a verified dynamic client',
      { client_kind: 'dynamic', redirect_host: 'acme.test', verified: true },
      { redirectHost: 'acme.test', prominentHost: undefined },
    ],
    [
      'a registered client',
      { client_kind: 'registered', redirect_host: 'acme.test', verified: false },
      { clientHost: undefined, redirectHost: 'acme.test', prominentHost: undefined },
    ],
  ])('maps %s', (_name, fields, expected) => {
    const state = stateFor(fields);

    for (const [key, value] of Object.entries(expected)) expect(state[key as keyof typeof state], key).toBe(value);
  });

  it.each([
    ['localhost', true],
    ['localhost:8080', true],
    ['app.localhost', true],
    ['127.0.0.1', true],
    ['127.0.0.1:3000', true],
    ['127.255.10.1', true],
    ['::1', true],
    ['[::1]', true],
    ['[::1]:3000', true],
    ['127.0.0.1.evil.com', false],
    ['localhost.evil.com', false],
    ['notlocalhost', false],
    ['evil127.0.0.1', false],
    ['127.evil.com', false],
    ['128.0.0.1', false],
    ['::2', false],
    ['com.example.app', false],
    ['acme.test', false],
  ])('reads the redirect host %s as loopback: %s', (redirect_host, loopback) => {
    const state = stateFor({ ...urlClient, verified: true, redirect_host });

    expect(Boolean(state.redirectLoopback)).toBe(loopback);
    expect(state.redirectHost).toBe(redirect_host);
  });

  it('leaves every new prop undefined for a server that sends none of the fields', () => {
    const state = stateFor({});
    const keys = [
      'clientHost',
      'redirectHost',
      'prominentHost',
      'verified',
      'redirectLoopback',
      'resources',
      'warnings',
    ] as const;

    for (const key of keys) expect(state[key], key).toBeUndefined();
  });

  it.each<[string, null | []]>([
    ['null', null],
    ['empty', []],
  ])('maps %s lists to undefined', (_name, list) => {
    const state = stateFor({ ...urlClient, resources: list, warnings: list });

    expect(state.resources).toBeUndefined();
    expect(state.warnings).toBeUndefined();
  });

  it('passes resources and warnings through in server order', () => {
    const resources: ConsentInfo['resources'] = [
      { uri: 'https://mcp.example.com/mcp', name: 'Example MCP' },
      { uri: 'https://api.example.com' },
    ];
    const warnings: ConsentInfo['warnings'] = [
      { code: 'phishing_domain', severity: 'critical', message: 'Critical.' },
      { code: 'brand_lookalike', severity: 'high', message: 'High.' },
      { code: 'localhost_redirect', severity: 'notice', message: 'Notice.' },
      { code: 'unverified_client', severity: 'info', message: '<b>Info.</b>' },
    ];
    const state = stateFor({ ...urlClient, resources, warnings });

    expect(state.resources).toEqual(resources);
    expect(state.warnings).toEqual(warnings);
  });

  describe('a client the server knows', () => {
    const warnings: ConsentInfo['warnings'] = [
      { code: 'brand_lookalike', severity: 'high', message: 'High.' },
      { code: 'localhost_redirect', severity: 'notice', message: 'Notice.' },
    ];
    // Callbacks differ on every call, so only the data is compared.
    const dataFor = (fields: Partial<ConsentInfo>) =>
      JSON.parse(JSON.stringify(stateFor({ ...urlClient, warnings, ...fields })));

    it('adds only the name: the host stays prominent and the warnings stay', () => {
      const data = dataFor({ known_as: 'Acme' });

      expect(data).toEqual({ ...dataFor({}), knownAs: 'Acme' });
      expect(data).toMatchObject({ prominentHost: 'client', warnings });
      expect(data).not.toHaveProperty('verified');
    });

    it.each([[undefined], [null], [''], ['  \t'], [7], [true], [{ name: 'Acme' }], [['Acme']]])(
      'changes nothing for known_as: %j',
      (known_as) => {
        expect(dataFor({ known_as: known_as as never })).toEqual(dataFor({}));
      },
    );

    it('leaves a verified client as verified only', () => {
      const data = dataFor({ verified: true, known_as: 'Acme' });

      expect(data).toEqual(dataFor({ verified: true }));
      expect(data.verified).toBe(true);
    });
  });

  it.each([['false'], ['true'], [1], [{}], [null], [false]])('does not read verified: %j as verified', (verified) => {
    const state = stateFor({ ...urlClient, verified: verified as boolean });

    expect(state.verified).toBeUndefined();
    expect(state.prominentHost).toBe('client');
  });

  it.each([['text'], [1], [true], [{}], [{ length: 1 }], [[null, 1, {}]]])('reads the list %j as none', (list) => {
    const state = stateFor({ ...urlClient, resources: list as never, warnings: list as never });

    expect(state.resources).toBeUndefined();
    expect(state.warnings).toBeUndefined();
  });

  it('skips unusable items and keeps every warning that has text', () => {
    const junk = [null, undefined, 1, 'text', [], {}, { uri: {}, message: {} }, { uri: '', message: '' }];
    const state = stateFor({
      ...urlClient,
      resources: [...junk, { uri: 'https://api.example.com', name: {} }] as never,
      warnings: [
        ...junk,
        { code: 'new_code', severity: 'severe', message: 'New.' },
        { code: {}, message: 'No code.' },
        { code: 'phishing_domain', severity: 'CRITICAL', message: 'Shouted.' },
      ] as never,
    });

    expect(state.resources).toEqual([{ uri: 'https://api.example.com' }]);
    expect(state.warnings).toEqual([
      { code: 'new_code', severity: 'severe', message: 'New.' },
      { code: 'unknown', severity: 'info', message: 'No code.' },
      { code: 'phishing_domain', severity: 'critical', message: 'Shouted.' },
    ]);
  });
});

describe('a server response for a pasted URL client', () => {
  // Typed as ConsentInfo with no cast, so a renamed or retyped field fails the type check.
  const response: ConsentInfo & { request_id: string } = {
    request_id: '3MXTaXuNmk5tJzTcd9ccKtqRCNQ',
    client_id: 'https://claude-login.example.com/oauth/client.json',
    app_name: 'Claude Connector 2',
    app_logo_url: '',
    requested_scopes: ['mcp', 'offline_access'],
    scope_metadata: [
      { scope: 'mcp', label: 'mcp', description: '' },
      { scope: 'offline_access', label: 'Offline access', description: 'Stay signed in (refresh tokens)' },
    ],
    redirect_uri: 'http://localhost:53111/callback',
    state: 's1',
    response_mode: '',
    first_party: false,
    csrf_token: 'x',
    issuer: 'http://localhost:8799',
    client_kind: 'metadata_document',
    client_host: 'claude-login.example.com',
    redirect_host: 'localhost',
    verified: false,
    resources: [{ uri: 'http://localhost:8090/mcp', name: 'Sample' }],
    warnings: [
      {
        code: 'brand_lookalike',
        severity: 'high',
        message: 'This app looks like Claude, but claude-login.example.com does not belong to it.',
      },
      {
        code: 'localhost_redirect',
        severity: 'notice',
        message: 'Access goes to an app on this computer. Allow it only if you started this sign-in yourself.',
      },
      {
        code: 'unverified_client',
        severity: 'info',
        message: 'This app is not verified. Check that you know its address before you allow it.',
      },
    ],
  };
  const stateOf = (body: ConsentInfo) =>
    consentState(
      consent({
        info: body,
        grantedScopes: [...body.requested_scopes],
        scopeMetadata: (scope) =>
          body.scope_metadata.find((meta) => meta.scope === scope) ?? { scope, label: scope, description: '' },
      }),
    ).state;

  it('maps every field the screen shows', () => {
    const state = stateOf(JSON.parse(JSON.stringify(response)) as ConsentInfo);

    expect(state).toMatchObject({
      appName: 'Claude Connector 2',
      clientHost: 'claude-login.example.com',
      redirectHost: 'localhost',
      redirectLoopback: true,
      prominentHost: 'client',
      resources: response.resources,
      warnings: response.warnings,
    });
    expect(state.verified).toBeUndefined();
    expect(state.scopes.map(({ scope, label, granted }) => [scope, label, granted])).toEqual([
      ['mcp', 'mcp', true],
      ['offline_access', 'Offline access', true],
    ]);
  });

  it('shows a request of a Passflow app as before', () => {
    const state = stateOf({
      ...response,
      first_party: true,
      client_kind: 'registered',
      client_host: undefined,
      redirect_host: undefined,
      verified: false,
      resources: [],
      warnings: [],
    });

    for (const key of ['clientHost', 'redirectHost', 'prominentHost', 'verified', 'resources', 'warnings'] as const) {
      expect(state[key], key).toBeUndefined();
    }
  });
});
