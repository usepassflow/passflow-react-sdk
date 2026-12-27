import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';
import { LoginScreen } from './login-screen';
import type { LoginClaim, LoginConsentScope, LoginConsentState, LoginScreenProps } from './types';

/**
 * Who asks on the consent screen, where the user is sent, what the server warns
 * about, and what the user can switch off. Required scopes are plain lines;
 * every other scope is a switch, and all switches share one column on the
 * right, in the list and inside resource cards alike. The switches work: each
 * story holds its own selection. A scope's claims are listed under it while it
 * is on, and Allow locks with a hint once every scope is off.
 */
const meta = {
  title: 'Components/LoginScreen/Consent Client',
  component: LoginScreen,
  parameters: {
    layout: 'fullscreen',
    controls: { disable: true },
  },
  render: function Render(args) {
    const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
    if (args.state.kind !== 'consent') return <LoginScreen {...args} />;

    const flip = (item: LoginConsentScope): LoginConsentScope =>
      toggled.has(item.scope) ? { ...item, granted: !item.granted } : item;
    const state = args.state;
    const scopes = state.scopes.map(flip);
    const resources = state.resources?.map((resource) => ({ ...resource, scopes: resource.scopes?.map(flip) }));
    const rows = [...scopes, ...(resources ?? []).flatMap((resource) => resource.scopes ?? [])];
    return (
      <LoginScreen
        chrome={args.chrome}
        state={{
          ...state,
          scopes,
          resources,
          noScopeOn: rows.length > 0 && rows.every((item) => !item.required && !item.granted),
          onToggleScope: (scope) => {
            state.onToggleScope(scope);
            setToggled((previous) => {
              const next = new Set(previous);
              if (next.has(scope)) next.delete(scope);
              else next.add(scope);
              return next;
            });
          },
        }}
      />
    );
  },
} satisfies Meta<typeof LoginScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

const story = (client: Partial<LoginConsentState>, appName = 'Acme Notes'): LoginScreenProps => ({
  chrome: {
    title: `Allow ${appName} to access your account?`,
    subtitle: 'Choose what this service may use, then allow or deny.',
  },
  state: {
    kind: 'consent',
    appName,
    scopes: [{ scope: 'profile', label: 'View your profile', description: 'Your name and profile picture.', granted: true }],
    testId: 'consent-screen',
    allowTestId: 'consent-allow',
    denyTestId: 'consent-deny',
    appNameTestId: 'consent-app-name',
    onToggleScope: fn(),
    onAllow: fn(),
    onDeny: fn(),
    ...client,
  },
});

const warnings: LoginConsentState['warnings'] = [
  {
    code: 'phishing_domain',
    severity: 'critical',
    message: 'notes.acme-login.example is reported as a phishing site. Deny this request unless you are sure.',
  },
  {
    code: 'brand_lookalike',
    severity: 'high',
    message: 'This application uses the name of a well-known brand but its host does not belong to that brand.',
  },
  {
    code: 'localhost_redirect',
    severity: 'notice',
    message: 'This application runs on your computer. Continue only if you started it.',
  },
  {
    code: 'unverified_client',
    severity: 'info',
    message: 'This application is not verified. Check its host before you allow access.',
  },
];

/** What a current server lists below the resources for an MCP request. */
const mcpScopes: LoginConsentScope[] = [
  {
    scope: 'openid',
    label: 'Confirm who you are',
    description: "Lets the service know it's you",
    required: true,
    granted: true,
  },
  {
    scope: 'offline_access',
    label: 'Stay connected',
    description: "Keep access when you're not using it, until you remove it",
    required: true,
    granted: true,
  },
  { scope: 'email', label: 'See your email address', granted: true },
];

/** One resource with a required, an on and an off scope of its own. */
const notesResource: NonNullable<LoginConsentState['resources']>[number] = {
  uri: 'https://notes.example/mcp',
  name: 'Sample notes',
  scopes: [
    { scope: 'notes:read', label: 'Read your notes', required: true, granted: true },
    { scope: 'notes:write', label: 'Write and change your notes', granted: true },
    { scope: 'notes:share', label: 'Share your notes with other people', granted: false },
  ],
};

/** An MCP client on the user's own computer: the redirect goes to localhost. */
export const McpVerifiedLocalClient: Story = {
  args: story(
    {
      clientHost: 'claude.ai',
      redirectHost: 'localhost',
      redirectLoopback: true,
      verified: true,
      resources: [notesResource],
      scopes: mcpScopes,
    },
    'Claude Code',
  ),
};

/** An MCP client that runs on the web: the redirect goes back to its own site. */
export const McpVerifiedWebClient: Story = {
  args: story(
    {
      clientHost: 'chatgpt.com',
      redirectHost: 'chatgpt.com',
      verified: true,
      resources: [notesResource],
      scopes: mcpScopes,
    },
    'ChatGPT',
  ),
};

/** An unverified MCP client under every warning: its host is drawn as prominently as the title. */
export const McpUnverifiedWithWarnings: Story = {
  args: story({
    clientHost: 'notes.acme-login.example',
    redirectHost: 'localhost',
    redirectLoopback: true,
    prominentHost: 'client',
    warnings,
    resources: [notesResource],
    scopes: mcpScopes,
  }),
};

/**
 * A server that predates required scopes and resource scopes: every requested
 * scope is a switch in the list, with the server's older wording, and the
 * resource card shows only the resource.
 */
export const OldServer: Story = {
  args: story(
    {
      clientHost: 'claude.ai',
      redirectHost: 'localhost',
      redirectLoopback: true,
      verified: true,
      resources: [{ uri: 'https://notes.example/mcp', name: 'Sample notes' }],
      scopes: [
        { scope: 'openid', label: 'Sign in', description: 'Confirm your identity', granted: true },
        { scope: 'email', label: 'Email', description: 'View your email address', granted: true },
        { scope: 'offline_access', label: 'Offline access', description: 'Stay signed in', granted: true },
        { scope: 'mcp', label: 'mcp', granted: true },
      ],
    },
    'Claude Code',
  ),
};

const verifiedClient: Partial<LoginConsentState> = {
  clientHost: 'notes.acme.example',
  redirectHost: 'notes.acme.example',
  verified: true,
  resources: [
    { uri: 'https://mcp.acme.example/mcp', name: 'Acme MCP' },
    { uri: 'https://api.acme.example/a-resource-without-a-name/that-has-a-long-address' },
  ],
};

export const Verified: Story = {
  args: story(verifiedClient),
};

export const VerifiedLoopback: Story = {
  args: story({ ...verifiedClient, redirectHost: 'localhost', redirectLoopback: true, warnings: warnings.slice(2, 3) }),
};

/** The name is the client's own claim, so its host is drawn as prominently. */
export const Unverified: Story = {
  args: story({
    clientHost: 'notes.acme-login.example',
    redirectHost: 'localhost',
    redirectLoopback: true,
    prominentHost: 'client',
    warnings,
  }),
};

/** Still unverified, but its redirect address belongs to a known product: a grey line under the address says so. */
export const KnownClient: Story = {
  args: story({
    redirectHost: 'notes.acme.example',
    prominentHost: 'redirect',
    knownAs: 'Acme',
  }),
};

/** No address shows, so the line names the callback address itself. */
export const KnownClientWithoutAddress: Story = {
  args: story({ knownAs: 'Acme' }),
};

/** A client with no host of its own: the redirect host identifies it. */
export const UnverifiedDynamic: Story = {
  args: story({
    redirectHost: 'a-very-long-subdomain-that-has-to-wrap.notes.acme-login.example',
    prominentHost: 'redirect',
    resources: [{ uri: 'https://mcp.acme.example/a-resource-address-without-any-break-that-is-longer-than-the-screen' }],
    warnings: [...warnings.slice(3), { code: 'long_text', severity: 'notice', message: `Unbroken:${'x'.repeat(80)}` }],
  }),
};

const claim = (entry: string, label: string): LoginClaim => ({ entry, label });

/**
 * The server's claims example: `name` under profile, `email` and `email_verified` under email, and the Notes API card
 * with notes:read. "This service will receive" lists the API's access-list `email` and a custom claim shown by its
 * description. Switch email off and its claims go; the access-list `email` stays.
 */
export const ClaimsUnderScopes: Story = {
  args: story(
    {
      redirectHost: 'notes.example',
      resources: [
        {
          uri: 'https://api.notes.example',
          name: 'Notes API',
          scopes: [{ scope: 'notes:read', label: 'Read notes', granted: true }],
        },
      ],
      scopes: [
        mcpScopes[0],
        mcpScopes[1],
        {
          scope: 'profile',
          label: 'See your name and profile picture',
          granted: true,
          claims: [claim('claim:name', 'name')],
        },
        {
          scope: 'email',
          label: 'See your email address',
          granted: true,
          claims: [claim('claim:email', 'email'), claim('claim:email_verified', 'email_verified')],
        },
      ],
      receives: [
        claim('resource:https://api.notes.example claim:email', 'email'),
        claim('claim:customer_plan', 'Your subscription plan'),
      ],
    },
    'Notes',
  ),
};

/**
 * One entry in two places: the app's own access list holds `email`, so it is listed under "This service will receive" and
 * under the email switch. `tenants` sits under two resource-card scopes, and a custom claim with no description is
 * shown by its name.
 */
export const ClaimsSameEntryTwice: Story = {
  args: story(
    {
      redirectHost: 'notes.example',
      resources: [
        {
          uri: 'https://api.notes.example',
          name: 'Notes API',
          scopes: [
            { scope: 'notes:read', label: 'Read notes', granted: true, claims: [claim('claim:tenants', 'tenants')] },
            { scope: 'notes:write', label: 'Write notes', granted: true, claims: [claim('claim:tenants', 'tenants')] },
          ],
        },
      ],
      scopes: [
        mcpScopes[0],
        { scope: 'email', label: 'See your email address', granted: true, claims: [claim('claim:email', 'email')] },
      ],
      receives: [claim('claim:email', 'email'), claim('claim:department', 'department')],
    },
    'Notes',
  ),
};

/**
 * An access list's `tenants` claim, worded by the tenant scopes that are on. The text is fixed here; the TenantClaims
 * story of the consent flow rewords it as the switches change.
 */
export const TenantsReceived: Story = {
  args: story(
    {
      redirectHost: 'notes.example',
      scopes: [
        mcpScopes[0],
        { scope: 'tenant:acme', label: 'tenant:acme', granted: true },
        { scope: 'tenant:globex', label: 'tenant:globex', granted: true },
      ],
      receives: [claim('claim:tenants', 'Only these tenants: acme, globex')],
    },
    'Notes',
  ),
};

/**
 * No scope rows at all, only claims: "This service will receive" lists a claim of a granted scope that has no row (`mcp`)
 * beside the others, and the "not requesting access" hint does not show. A long description and an unbroken name wrap.
 */
export const ClaimsOnly: Story = {
  args: story(
    {
      redirectHost: 'notes.example',
      scopes: [],
      receives: [
        claim('claim:mcp_session', 'mcp_session'),
        claim('claim:customer_plan', 'Your subscription plan'),
        claim(
          'claim:long_description',
          'The plan, seats, billing region and renewal date of the subscription your organisation holds with this application, so it can show the features you have paid for and warn you before they lapse',
        ),
        claim('claim:unbroken', `claim_${'x'.repeat(80)}`),
      ],
    },
    'Notes',
  ),
};

/** Optional scopes only, every one switched off: Allow is disabled and the hint says why. */
export const NoScopeOn: Story = {
  args: story(
    {
      redirectHost: 'notes.example',
      scopes: [
        { scope: 'profile', label: 'See your name and profile picture', granted: false, claims: [claim('claim:name', 'name')] },
        { scope: 'email', label: 'See your email address', granted: false, claims: [claim('claim:email', 'email')] },
      ],
      noScopeOn: true,
    },
    'Notes',
  ),
};
