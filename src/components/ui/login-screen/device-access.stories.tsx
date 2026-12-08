import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { LoginScreen } from './login-screen';
import type { LoginAccessScope, LoginConsentResource } from './types';

/** What approving a device sign-in grants, shown before the approval. */
const meta = {
  title: 'Components/LoginScreen/Device Access',
  component: LoginScreen,
  parameters: {
    layout: 'fullscreen',
    controls: { disable: true },
  },
} satisfies Meta<typeof LoginScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

const resources: LoginConsentResource[] = [{ uri: 'http://localhost:8090/mcp', name: 'Sample' }];

const scopes: LoginAccessScope[] = [
  { scope: 'openid', label: 'Sign in', description: 'Confirm your identity' },
  { scope: 'mcp', label: 'mcp' },
  { scope: 'offline_access', label: 'Offline access', description: 'Stay signed in' },
];

export const OneTapApproval: Story = {
  args: {
    chrome: {
      title: 'Approve sign-in to Passflow CLI',
      titleTestId: 'device-consent-app-name',
      subtitle: 'Continue only if this code matches your terminal.',
      variant: 'sign-in',
    },
    state: {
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
      notice: {
        code: 'WDJB-MJHT',
        resources,
        scopes,
      },
      primaryLabel: 'Approve',
      passkeyLabel: 'Approve with a Passkey',
      onPassword: fn(),
      onPasskey: fn(),
    },
  },
};

export const SignedInApproval: Story = {
  args: {
    chrome: {
      title: 'Approve sign-in to Passflow CLI',
      titleTestId: 'device-consent-app-name',
      subtitle: 'Approve only if this code matches your terminal.',
    },
    state: {
      kind: 'device-approval',
      code: 'WDJB-MJHT',
      identity: 'jack@example.com',
      resources: [
        ...resources,
        {
          uri: 'https://mcp.acme.example/workspaces/acmeinternalknowledgebaseproductionsydneyprimaryregion0f3a9c71d2e84b56/mcp',
          name: 'Acme Docs MCP',
        },
      ],
      scopes,
      onApprove: fn(),
    },
  },
};
