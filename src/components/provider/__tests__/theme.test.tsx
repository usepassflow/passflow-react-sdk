import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ComponentProps, forwardRef, StrictMode } from 'react';
import { afterEach, expect, it } from 'vitest';
import { FieldText } from '@/components/ui';
import type { PassflowButtonProps, PassflowTextFieldProps } from '@/context/theme-context';
import { PassflowProvider } from '../passflow-provider';
import { passflowScreens } from '../screens';
import { appId, installLandingEnvironment, type Network } from './support/federated-harness';

// The `theme` prop: colours and the radius on the page, and the two parts an app can replace.

let network: Network;
const show = (props: Partial<ComponentProps<typeof PassflowProvider>>, pathname = '/signin') => {
  network = installLandingEnvironment({ pathname, search: '' });
  const view = (more: typeof props) => (
    <StrictMode>
      <PassflowProvider appId={appId} url='https://auth.example.com' screens={passflowScreens} {...props} {...more}>
        <p>The app</p>
      </PassflowProvider>
    </StrictMode>
  );
  const { rerender } = render(view({}));
  return (more: typeof props) => rerender(view(more));
};
const variable = (name: string) => document.documentElement.style.getPropertyValue(`--passflow-${name}`);

afterEach(() => {
  cleanup();
  network.restore();
  document.documentElement.removeAttribute('style');
});

it("wins over the admin panel, colour by colour, and gives way to the admin panel's own when it goes", async () => {
  const update = show({ theme: { colors: { primary: '#5b21b6' }, radius: '12px' } });
  expect(variable('primary-color')).toBe('#5b21b6');
  await network.releaseSettings();
  await screen.findByRole('button', { name: 'Sign In' });
  expect(variable('primary-color')).toBe('#5b21b6');
  expect(variable('radius')).toBe('12px');
  expect(variable('background-color')).toBe('#FFFFFF');

  update({ theme: { colors: { background: '#fafafa' } } });
  expect(variable('primary-color')).toBe('#0C59DD');
  expect(variable('background-color')).toBe('#fafafa');
  expect(variable('radius')).toBe('');

  update({ theme: undefined });
  expect(variable('background-color')).toBe('#FFFFFF');
});

it('applies when the settings cannot be read', async () => {
  show({ theme: { colors: { primary: '#5b21b6' } } });
  await network.releaseSettings({}, 500);
  expect(variable('primary-color')).toBe('#5b21b6');
});

it('applies to a page of the app with no screen', () => {
  show({ theme: { radius: '12px' }, signInRequired: false, screens: undefined }, '/notes');
  expect(screen.getByText('The app')).toBeInTheDocument();
  expect(variable('radius')).toBe('12px');
});

it('takes back what it wrote when the provider goes', () => {
  show({ theme: { colors: { primary: '#5b21b6' }, radius: '12px' }, signInRequired: false, screens: undefined }, '/notes');
  cleanup();
  expect(variable('primary-color')).toBe('');
  expect(variable('radius')).toBe('');
});

it('with only components leaves the variables the app set itself', async () => {
  document.documentElement.style.setProperty('--passflow-radius', '10px');
  document.documentElement.style.setProperty('--passflow-primary-color', 'teal');
  show({ theme: { components: { Button: OwnButton } }, signInRequired: false, screens: undefined }, '/notes');
  expect(variable('primary-color')).toBe('teal');
  expect(variable('radius')).toBe('10px');
  cleanup();
  show({ theme: { components: { Button: OwnButton } } });
  await network.releaseSettings();
  await screen.findByRole('button', { name: 'Sign In' });
  expect(variable('radius')).toBe('10px');
});

it('takes a text field built from ours', async () => {
  const Wrapped = forwardRef<HTMLInputElement, Omit<PassflowTextFieldProps, 'ref'>>(({ invalid, ...props }, ref) => (
    <FieldText ref={ref} isError={invalid} data-own='wrapped' {...props} />
  ));
  show({ theme: { components: { TextField: Wrapped } } });
  await network.releaseSettings();
  const email = await screen.findByRole('textbox', { name: 'Email' });
  expect(email).toHaveAttribute('data-own', 'wrapped');
  expect(email).toHaveClass('passflow-field-input');
});

it('leaves the page alone without the prop', () => {
  show({ signInRequired: false, screens: undefined }, '/notes');
  expect(document.documentElement.getAttribute('style')).toBeNull();
});

const OwnButton = ({ variant, loading, disabled, children, ...props }: PassflowButtonProps) => (
  <button data-own={variant} disabled={disabled || loading} {...props}>
    {children}
  </button>
);
const OwnField = forwardRef<HTMLInputElement, Omit<PassflowTextFieldProps, 'ref'>>(({ invalid, ...props }, ref) => (
  <input ref={ref} data-own={invalid ? 'invalid' : 'valid'} {...props} />
));

it('draws the sign-in with the parts of the app, which still sends it', async () => {
  show({ theme: { components: { Button: OwnButton, TextField: OwnField } } });
  await network.releaseSettings();
  const submit = await screen.findByRole('button', { name: 'Sign In' });
  expect(submit).toHaveAttribute('data-own', 'primary');
  const email = screen.getByRole('textbox', { name: 'Email' });
  await userEvent.type(email, 'nobody');
  await userEvent.tab();
  expect(email).toHaveAttribute('data-own', 'invalid');
  await userEvent.type(email, '@example.com');
  expect(email).toHaveAttribute('data-own', 'valid');
  // Not replaceable: the password field and its icon button.
  expect(screen.getByLabelText('Password')).not.toHaveAttribute('data-own');
  expect(screen.getByRole('button', { name: 'Show password' })).not.toHaveAttribute('data-own');

  network.endpoints.set('/auth/login', { data: {}, status: 401 });
  await userEvent.type(screen.getByLabelText('Password'), 'Str0ngPassword!724{Enter}');
  expect(network.requests.find(({ path }) => path === '/auth/login')?.body).toMatchObject({ email: 'nobody@example.com' });
});
