import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { allInApp, openPage } from './support/server-screens';

it('a server without account recovery answers 404 in plain text, and the token step says what that means', async () => {
  const { network } = await openPage('/recovery#recovery_token=ABCD&user_id=u1', {
    screens: allInApp,
    before: ({ endpoints }) => endpoints.set('/auth/recovery/verify', { status: 404, data: '404 page not found' }),
  });
  await userEvent.click(await screen.findByRole('button', { name: 'Continue' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('This service does not offer this way to recover an account.');
  network.restore();
});
