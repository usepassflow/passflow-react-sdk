import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';
import { LoginScreen } from './login-screen';
import type {
  LoginClaim,
  LoginConsentResource,
  LoginConsentScope,
  LoginCredentialsState,
  LoginDeviceApprovalState,
  LoginScopeChoicesProps,
  LoginScreenProps,
} from './types';

/**
 * What approving a device sign-in grants, shown before the approval. Required scopes are plain lines; every other scope
 * is a switch with its claims listed under it while it is on. The switches work: each story holds its own selection,
 * and the approving buttons lock with a hint once every scope is off.
 */
const meta = {
  title: 'Components/LoginScreen/Device Access',
  component: LoginScreen,
  parameters: {
    layout: 'fullscreen',
    controls: { disable: true },
  },
  render: function Render(args) {
    const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
    const { state } = args;
    const choices =
      state.kind === 'credentials' ? state.notice?.choices : state.kind === 'device-approval' ? state.choices : undefined;
    if (!choices) return <LoginScreen {...args} />;

    const scopes = choices.scopes.map((item) => (toggled.has(item.scope) ? { ...item, granted: !item.granted } : item));
    const live: LoginScopeChoicesProps = {
      ...choices,
      scopes,
      noScopeOn: scopes.length > 0 && scopes.every((item) => !item.required && !item.granted),
      onToggleScope: (scope) => {
        choices.onToggleScope(scope);
        setToggled((previous) => {
          const next = new Set(previous);
          if (next.has(scope)) next.delete(scope);
          else next.add(scope);
          return next;
        });
      },
    };
    if (state.kind === 'credentials' && state.notice) {
      return <LoginScreen chrome={args.chrome} state={{ ...state, notice: { ...state.notice, choices: live } }} />;
    }
    if (state.kind === 'device-approval') return <LoginScreen chrome={args.chrome} state={{ ...state, choices: live }} />;
    return <LoginScreen {...args} />;
  },
} satisfies Meta<typeof LoginScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

const resources: LoginConsentResource[] = [{ uri: 'http://localhost:8090/mcp', name: 'Sample' }];

const claim = (entry: string, label: string): LoginClaim => ({ entry, label });

const openid: LoginConsentScope = {
  scope: 'openid',
  label: 'Confirm who you are',
  description: "Lets the service know it's you",
  required: true,
  granted: true,
};

const stayConnected: LoginConsentScope = {
  scope: 'offline_access',
  label: 'Stay connected',
  description: "Keep access when you're not using it, until you remove it",
  granted: true,
};

const scopes: LoginConsentScope[] = [
  openid,
  {
    scope: 'email',
    label: 'See your email address',
    granted: true,
    claims: [claim('claim:email', 'email'), claim('claim:email_verified', 'email_verified')],
  },
  stayConnected,
  { scope: 'mcp', label: 'mcp', granted: true },
];

const choices = (overrides: Partial<LoginScopeChoicesProps> = {}): LoginScopeChoicesProps => ({
  scopes,
  onToggleScope: fn(),
  ...overrides,
});

const allOff = scopes.filter((item) => item.scope !== 'openid').map((item) => ({ ...item, granted: false }));

const chrome = {
  title: 'Approve sign-in to Passflow CLI',
  titleTestId: 'device-consent-app-name',
  subtitle: 'Continue only if this code matches your terminal.',
  variant: 'sign-in' as const,
};

const oneTap = (scopeChoices: LoginScopeChoicesProps): LoginScreenProps => {
  const state: LoginCredentialsState = {
    kind: 'credentials',
    methods: {
      identities: [
        {
          id: 'email_or_username',
          label: 'Email',
          selectLabel: 'Use email',
          requiredMessage: 'Email is required',
          format: 'email',
          password: true,
        },
      ],
      passkey: true,
      providers: [],
    },
    passwordPolicy: null,
    actionWidth: 'card',
    notice: { code: 'WDJB-MJHT', resources, choices: scopeChoices },
    primaryLabel: 'Approve',
    passkeyLabel: 'Approve with a Passkey',
    onPassword: fn(),
    onPasskey: fn(),
  };
  return { chrome, state };
};

const approval = (
  scopeChoices: LoginScopeChoicesProps,
  overrides: Partial<LoginScreenProps['chrome']> = {},
  stateOverrides: Partial<Omit<LoginDeviceApprovalState, 'kind'>> = {},
): LoginScreenProps => ({
  chrome: { ...chrome, subtitle: 'Approve only if this code matches your terminal.', variant: undefined, ...overrides },
  state: {
    kind: 'device-approval',
    code: 'WDJB-MJHT',
    identity: 'jack@example.com',
    resources,
    choices: scopeChoices,
    testId: 'device-approval',
    actionTestId: 'device-confirm',
    onApprove: fn(),
    ...stateOverrides,
  },
});

/** Consent mode before sign-in: openid is a plain line, email shows its claims, offline_access and mcp switch. */
export const OneTapApproval: Story = {
  args: oneTap(choices()),
};

/**
 * Full login, signed in, with scopes and their claims listed. Focus opens on the signed-in line, never on
 * Approve, so the scopes can be read before it.
 */
export const SignedInApproval: Story = {
  args: approval(
    choices(),
    {},
    {
      resources: [
        ...resources,
        {
          uri: 'https://mcp.acme.example/workspaces/acmeinternalknowledgebaseproductionsydneyprimaryregion0f3a9c71d2e84b56/mcp',
          name: 'Acme Docs MCP',
        },
      ],
    },
  ),
};

/**
 * The sign-in answer disclosed claims the preview did not show, so the shortcut stopped for an explicit Approve. The
 * server made email required, so it is a plain line now. Focus opens on the "Not approved yet" line.
 */
export const UnseenClaimsReview: Story = {
  args: approval(
    choices({
      scopes: [
        openid,
        {
          scope: 'email',
          label: 'See your email address',
          required: true,
          granted: true,
          claims: [claim('claim:email', 'email'), claim('claim:email_verified', 'email_verified')],
        },
        stayConnected,
      ],
      receives: [claim('claim:customer_plan', 'Your subscription plan')],
    }),
    { title: 'Approve sign-in to Passflow CLI', subtitle: 'Review what Passflow CLI will receive, then approve.' },
    { testId: 'device-consent-review', stopped: true },
  ),
};

/** Approve was pressed: the switches and the button are locked while the request runs. */
export const ApprovingWithChoices: Story = {
  args: approval(choices({ disabled: true }), {}, { busy: true }),
};

/** The app asks for no scope rows, only claims: the label and rows are left out and "This service will receive" shows. */
export const ClaimsOnlyNoScopes: Story = {
  args: approval(
    choices({
      scopes: [],
      receives: [claim('claim:customer_plan', 'Your subscription plan'), claim('claim:department', 'department')],
    }),
  ),
};

/** Every switch is off: Approve is disabled and described by the hint. Turn a scope on to unlock it. */
export const NoScopeOn: Story = {
  args: approval(choices({ scopes: allOff, noScopeOn: true })),
};

/**
 * Consent mode before sign-in with every switch off: Approve and Approve with a Passkey are disabled and described by
 * the hint, while the fields stay usable.
 */
export const OneTapNoScopeOn: Story = {
  args: oneTap(choices({ scopes: allOff, noScopeOn: true })),
};

/** A Passflow app: switches and no claim section. Focus opens on the signed-in line. */
export const PassflowAppNoClaims: Story = {
  args: approval(
    choices({
      scopes: scopes.map(({ claims: _claims, ...item }) => item),
    }),
  ),
};
