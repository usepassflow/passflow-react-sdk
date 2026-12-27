import { PassflowFlow, SignIn } from '@passflow/react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { credentials, page } from './support/cookie-page';

const newAddress = 'https://app.example.com/new';
const oldAddress = 'https://app.example.com/old';

const screens = [
  { name: 'PassflowFlow', Screen: PassflowFlow },
  { name: 'SignIn', Screen: SignIn },
];
const names = [
  { given: 'redirectUrl', props: { redirectUrl: newAddress }, end: newAddress },
  { given: 'the deprecated successAuthRedirect', props: { successAuthRedirect: oldAddress }, end: oldAddress },
  { given: 'both names', props: { redirectUrl: newAddress, successAuthRedirect: oldAddress }, end: newAddress },
];

describe.each(screens)('where a sign-in on $name ends', ({ Screen }) => {
  it.each(names)('with $given', async ({ props, end }) => {
    const net = page();
    net.routes.set('/auth/redirect/check', ({ body }) => ({ data: body }));
    render(
      <net.Provider>
        <Screen {...props} />
      </net.Provider>,
    );

    await userEvent.type(await screen.findByLabelText(/email/i), credentials.email);
    await userEvent.type(screen.getByLabelText('Password'), credentials.password);
    await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));

    await waitFor(() => expect(net.navigations).toEqual([end]));
  });
});
