import { expect, it, vi } from 'vitest';
import { openPage } from '@/components/provider/__tests__/support/server-screens';

it.each([
  ['redirect', 'otp=493817&app_id=app-1', 'challengeId'],
  ['link', 'type=passwordless&otp=493817&challenge_id=challenge-1&email=jack%40example.com', 'challengeType'],
])('names the missing field of an invalid %s in the console, and no value of the address', async (kind, query, field) => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const opened = openPage(`/code?${query}`, {
    props: () => ({ signInRequired: false }),
    children: (sdk) => <sdk.VerifyChallengeOTP signUpPath={null} />,
  });
  // On a route of the app with no error page around it.
  await expect(opened).rejects.toThrow('This verification link is invalid');
  const logged = log.mock.calls.filter(([text]) => text === `[passflow] invalid passwordless verification ${kind}`);
  expect(logged).not.toEqual([]);
  for (const [, ...rest] of logged) expect(rest).toEqual([[field]]);
});
