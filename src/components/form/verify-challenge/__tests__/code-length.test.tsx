import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import {
  appId,
  authTokens,
  installLandingEnvironment,
  type Network,
} from '@/components/provider/__tests__/support/federated-harness';
import { PassflowProvider } from '@/components/provider/passflow-provider';
import { VerifyChallengeOTP } from '../verify-challenge-otp';

let network: Network;
afterEach(() => network.restore());

it('without its optional props, the field has the focus and the sixth digit sends the code', async () => {
  network = installLandingEnvironment({
    pathname: '/verify-challenge-otp',
    search: '?type=passwordless&challenge_id=code-row&challenge_type=otp&email=reader@example.com',
  });
  const path = '/auth/passwordless/complete';
  network.endpoints.set(path, { data: authTokens() });
  render(
    <PassflowProvider appId={appId} url='https://auth.example.com' signInRequired={false}>
      <VerifyChallengeOTP signUpPath='/signup' />
    </PassflowProvider>,
  );
  await network.releaseSettings();
  const field = await screen.findByRole('textbox', { name: /code/i });
  expect(field).toHaveFocus();
  const sent = () => network.requests.filter((request) => request.path === path).map(({ body }) => body.otp);
  fireEvent.change(field, { target: { value: '61390' } });
  expect(sent()).toEqual([]);
  fireEvent.change(field, { target: { value: '613907' } });
  await waitFor(() => expect(sent()).toEqual(['613907']));
});
