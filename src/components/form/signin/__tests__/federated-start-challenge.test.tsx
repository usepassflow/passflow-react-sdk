import { createHash } from 'node:crypto';
import { ANTI_BOT_HEADER_KEY } from '@passflow/core';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { PassflowFlow } from '@/components/flow/passflow';
import { installLandingEnvironment, type Network } from '@/components/provider/__tests__/support/federated-harness';
import { PassflowProvider } from '@/components/provider/passflow-provider';

// A social button on a bot_friendly app, through a real core and the real provider, with every HTTP call answered
// here. With `attack_protection.challenge` core POSTs the start, so a forced check can be solved and resent.

const appId = 'social-start-app';
const providerUrl = 'https://accounts.google.example/o/oauth2/auth?state=social';
const startPath = '/auth/federated/start/google';
const antiBotCopy = 'We could not confirm you are human. Try again.';
const startFailedCopy = "We couldn't start the sign-in. Try again.";
const refusedCopy = 'Sign-ins from this network are paused. Contact the app owner.';

const salt = 'forced-salt';
const builtinChallenge = {
  algorithm: 'SHA-256',
  app: appId,
  exp: 4102444800,
  max: 8,
  salt,
  challenge: createHash('sha256').update(`${salt}:3`).digest('hex'),
  signature: 'server-signature',
};

const refusal = (id: string, message = 'Anti-bot check required') => ({
  status: 403,
  data: {
    error: { id, message, status: 403, location: startPath, time: '2026-12-05T00:00:00Z' },
    anti_bot: { provider: 'builtin' },
  },
});

let network: Network | undefined;
afterEach(() => {
  network?.restore();
  network = undefined;
});

const renderSignIn = async (attackProtection?: Record<string, unknown>, pathname = '/web/signin') => {
  const http = installLandingEnvironment({ pathname, search: `?appid=${appId}` });
  network = http;
  http.endpoints.set('/auth/anti-bot/challenge', { data: builtinChallenge });
  render(
    <PassflowProvider appId={appId} url='https://auth.example.com' navigate={() => {}} signInRequired={false}>
      <PassflowFlow pathPrefix='/web' location={{ pathname, search: `?appid=${appId}` }} navigate={() => {}} />
    </PassflowProvider>,
  );
  await http.releaseSettings({
    ...http.settingsData,
    id: appId,
    bot_mode: 'bot_friendly',
    ...(attackProtection ? { attack_protection: attackProtection } : {}),
    auth_strategies: [
      { type: 'internal', strategy: { identity: 'email', challenge: 'password', transport: 'none' } },
      { type: 'fim', strategy: { fim_type: 'google' } },
    ],
  });
  return http;
};

const clickGoogle = async () => {
  await userEvent.click(await screen.findByRole('button', { name: /google/i }));
};

const starts = (http: Network) => http.requests.filter((request) => request.path === startPath);

describe('a social sign-in start on a bot_friendly app', () => {
  it('without attack_protection.challenge navigates to the GET start and POSTs nothing', async () => {
    const http = await renderSignIn();

    await clickGoogle();

    await waitFor(() => expect(http.forwards).toHaveLength(1));
    const destination = new URL(http.forwards[0]!);
    expect(destination.origin + destination.pathname).toBe(`https://auth.example.com${startPath}`);
    expect(starts(http)).toEqual([]);
  });

  it('with attack_protection.challenge POSTs the start, solves a forced built-in check, resends once and navigates', async () => {
    const http = await renderSignIn({ challenge: true });
    let calls = 0;
    http.endpoints.set(startPath, () => {
      calls += 1;
      return calls === 1 ? refusal('error.api.anti_bot.required') : { data: { auth_url: providerUrl } };
    });

    await clickGoogle();

    await waitFor(() => expect(http.forwards).toEqual([providerUrl]));
    const posts = starts(http);
    expect(posts.map((request) => request.method)).toEqual(['post', 'post']);
    expect(posts[0]!.headers?.[ANTI_BOT_HEADER_KEY.toLowerCase()]).toBeUndefined();
    expect(posts[1]!.headers?.[ANTI_BOT_HEADER_KEY.toLowerCase()]).toBeTruthy();
    expect(http.requests.some((request) => request.path === '/auth/anti-bot/challenge')).toBe(true);
    expect(screen.queryByText(antiBotCopy)).toBeNull();
  });

  it('shows the anti-bot message on the form when the resent start is refused again', async () => {
    const http = await renderSignIn({ challenge: true });
    let calls = 0;
    http.endpoints.set(startPath, () => {
      calls += 1;
      return refusal(calls === 1 ? 'error.api.anti_bot.required' : 'error.api.anti_bot.failed');
    });

    await clickGoogle();

    expect(await screen.findByText(antiBotCopy)).toBeTruthy();
    expect(starts(http)).toHaveLength(2);
    expect(http.forwards).toEqual([]);
    expect(screen.getByRole('button', { name: /google/i })).toBeEnabled();
  });

  it("shows the server's message when attack protection refuses the sign-in", async () => {
    const http = await renderSignIn({ challenge: true });
    http.endpoints.set(startPath, {
      status: 403,
      data: { error: { id: 'error.api.sign_in.refused', message: refusedCopy, status: 403, location: startPath, time: '' } },
    });

    await clickGoogle();

    expect(await screen.findByText(refusedCopy)).toBeTruthy();
    expect(http.forwards).toEqual([]);
  });

  it("shows the fixed copy for any other failed start, never the server's text", async () => {
    const http = await renderSignIn({ challenge: true });
    http.endpoints.set(startPath, {
      status: 400,
      data: { error: { id: 'error.federated.provider.unknown', message: 'raw', status: 400, location: startPath, time: '' } },
    });

    await clickGoogle();

    expect(await screen.findByText(startFailedCopy)).toBeTruthy();
    expect(screen.queryByText('raw')).toBeNull();
  });
});

describe('a social sign-up start on a bot_friendly app', () => {
  it('shows the anti-bot message on the form when the resent start is refused again', async () => {
    const http = await renderSignIn({ challenge: true }, '/web/signup');
    let calls = 0;
    http.endpoints.set(startPath, () => {
      calls += 1;
      return refusal(calls === 1 ? 'error.api.anti_bot.required' : 'error.api.anti_bot.failed');
    });

    await clickGoogle();

    expect(await screen.findByText(antiBotCopy)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign Up' })).toBeTruthy();
    expect(starts(http)).toHaveLength(2);
    expect(http.forwards).toEqual([]);
  });
});
