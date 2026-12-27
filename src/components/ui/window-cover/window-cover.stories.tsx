import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { Button } from '../button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../dialog';
import { LoginScreen, type LoginScreenProps } from '../login-screen';
import { WindowCover } from './index';

const signIn: LoginScreenProps = {
  chrome: { title: 'Sign In to your account', subtitle: 'To Passflow by Madappgang', variant: 'sign-in' },
  state: {
    kind: 'credentials',
    methods: {
      identities: [
        {
          id: 'phone',
          label: 'Phone number',
          selectLabel: 'Use phone',
          requiredMessage: 'Phone number is required',
          password: true,
        },
      ],
      passkey: false,
      providers: [],
    },
    passwordPolicy: null,
    forgotPassword: { to: '/forgot-password' },
    footer: { prompt: "Don't have an account?", label: 'Sign Up', to: '/signup' },
    onPassword: fn(),
    onPasswordless: fn(),
    onPasskey: fn(),
    onProvider: fn(),
    onReset: fn(),
  },
};

/** A login screen over the whole window, whatever width the app gives its root element. */
const meta = {
  title: 'Components/WindowCover',
  component: WindowCover,
  parameters: { controls: { disable: true } },
  render: ({ children }) => (
    <>
      <p>The app's own page, under the cover.</p>
      <WindowCover>{children}</WindowCover>
    </>
  ),
} satisfies Meta<typeof WindowCover>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SignInScreen: Story = { args: { children: <LoginScreen {...signIn} /> } };

/** A dialog the app or the SDK opens while the cover is up. */
export const UnderDialog: Story = {
  args: { children: <LoginScreen {...signIn} /> },
  render: ({ children }) => (
    <>
      <WindowCover>{children}</WindowCover>
      <Dialog defaultOpen>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Extra verification required</DialogTitle>
            <DialogDescription>Confirm it's you to continue.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button size='big' variant='primary' type='button' asChild={false}>
              Continue
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  ),
};
