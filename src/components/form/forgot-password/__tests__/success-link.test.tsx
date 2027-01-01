import { expect, it, vi } from 'vitest';
import { openPage } from '@/components/provider/__tests__/support/server-screens';

it('names the missing fields of an invalid link in the console, and no value of the address', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const opened = openPage('/forgot-password/success?redirect_url=https%3A%2F%2Fapp.example.com%2Fvalue-1', {
    props: () => ({ signInRequired: false }),
    children: (sdk) => <sdk.ForgotPasswordSuccess />,
  });
  // On a route of the app with no error page around it.
  await expect(opened).rejects.toThrow('This verification link is invalid');
  const logged = () => log.mock.calls.filter(([text]) => text === '[passflow] invalid password-reset confirmation link');
  expect(logged()).not.toEqual([]);
  for (const [, ...rest] of logged()) expect(rest.flat().sort()).toEqual(['identity', 'identityValue']);
});
