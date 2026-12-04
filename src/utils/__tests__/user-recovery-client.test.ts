import { describe, expect, it, vi } from 'vitest';
import {
  createUserRecoveryClient,
  USER_RECOVERY_AUDIT_LOG_MISSING_ERROR_ID,
  USER_RECOVERY_RATE_LIMITED_ERROR_ID,
  USER_RECOVERY_STEP_UP_REQUIRED_ERROR_ID,
  UserRecoveryError,
} from '@/utils/user-recovery-client';

const ORIGIN = 'https://auth.example.com';

type Sent = { url: string; method: string; headers: Headers; body: string | null };

/** Reads what the client handed to fetch, whether it passed (url, init) or a Request. */
const sent = async (fetchMock: ReturnType<typeof vi.fn>, call = 0): Promise<Sent> => {
  const [input, init] = fetchMock.mock.calls[call] as [RequestInfo | URL, RequestInit | undefined];
  if (input instanceof Request) {
    const text = await input.clone().text();
    return { url: input.url, method: input.method, headers: input.headers, body: text === '' ? null : text };
  }
  const body = init?.body;
  return {
    url: String(input),
    method: (init?.method ?? 'GET').toUpperCase(),
    headers: new Headers(init?.headers),
    body: body === undefined || body === null ? null : String(body),
  };
};

const json = (status: number, payload: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json', ...headers } });

const errorAnswer = (status: number, id: string, message: string, headers: Record<string, string> = {}) =>
  json(status, { error: { id, message, status } }, headers);

const resetLinkAnswer = {
  link: 'https://auth.example.com/2fa/recovery?token=live-secret-token',
  token_id: 'tok-123',
  expires_at: '2026-12-05T10:00:00Z',
  email_sent: true,
};
const clearAnswer = { email_sent: true };
const bypassAnswer = { code: 'K7Q2-9XWD-4M8P', expires_at: '2026-12-04T10:15:00Z', email_sent: false };

const setup = (answer: () => Response, options: { api?: 'admin' | 'management'; token?: string | undefined } = {}) => {
  const fetchMock = vi.fn(async () => answer());
  const client = createUserRecoveryClient({
    url: ORIGIN,
    getAccessToken: () => ('token' in options ? options.token : 'admin-token'),
    api: options.api,
    fetch: fetchMock as unknown as typeof fetch,
  });
  return { client, fetchMock };
};

const prefixes = [
  { api: undefined, label: 'admin (default)', base: `${ORIGIN}/admin/users` },
  { api: 'admin' as const, label: 'admin', base: `${ORIGIN}/admin/users` },
  { api: 'management' as const, label: 'management', base: `${ORIGIN}/management/user` },
];

describe('createUserRecoveryClient requests (REQ-UR-1)', () => {
  for (const { api, label, base } of prefixes) {
    describe(`${label} API`, () => {
      it('sendResetLink POSTs the app id to the reset-link route with the bearer token', async () => {
        const { client, fetchMock } = setup(() => json(200, resetLinkAnswer), { api });

        await client.sendResetLink('user/1 ä', 'app-1');

        expect(fetchMock).toHaveBeenCalledTimes(1);
        const request = await sent(fetchMock);
        expect(request.method).toBe('POST');
        expect(request.url).toBe(`${base}/${encodeURIComponent('user/1 ä')}/2fa/recovery/reset-link`);
        expect(request.headers.get('Authorization')).toBe('Bearer admin-token');
        expect(request.headers.get('Content-Type')).toMatch(/^application\/json/);
        expect(request.headers.get('Accept')).toMatch(/^application\/json/);
        expect(JSON.parse(request.body ?? 'null')).toEqual({ app_id: 'app-1' });
      });

      it('clearSecondFactors POSTs to the clear route with no body', async () => {
        const { client, fetchMock } = setup(() => json(200, clearAnswer), { api });

        await client.clearSecondFactors('user-1');

        const request = await sent(fetchMock);
        expect(request.method).toBe('POST');
        expect(request.url).toBe(`${base}/user-1/2fa/recovery/clear`);
        expect(request.headers.get('Authorization')).toBe('Bearer admin-token');
        expect(request.headers.get('Accept')).toMatch(/^application\/json/);
        expect(request.body).toBeNull();
      });

      it('issueBypassCode POSTs to the bypass-code route with no body', async () => {
        const { client, fetchMock } = setup(() => json(201, bypassAnswer), { api });

        await client.issueBypassCode('user-1');

        const request = await sent(fetchMock);
        expect(request.method).toBe('POST');
        expect(request.url).toBe(`${base}/user-1/2fa/recovery/bypass-code`);
        expect(request.headers.get('Authorization')).toBe('Bearer admin-token');
        expect(request.body).toBeNull();
      });
    });
  }

  it('sends no Authorization header when there is no token', async () => {
    const { client, fetchMock } = setup(() => json(200, clearAnswer), { token: undefined });

    await client.clearSecondFactors('user-1');

    expect((await sent(fetchMock)).headers.has('Authorization')).toBe(false);
  });

  it('waits for an async token', async () => {
    const fetchMock = vi.fn(async () => json(200, clearAnswer));
    const client = createUserRecoveryClient({
      url: ORIGIN,
      getAccessToken: async () => 'later-token',
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.clearSecondFactors('user-1');

    expect((await sent(fetchMock)).headers.get('Authorization')).toBe('Bearer later-token');
  });
});

describe('createUserRecoveryClient answers (REQ-UR-2)', () => {
  it('the reset link answer never carries the link or its token id', async () => {
    const { client } = setup(() => json(200, resetLinkAnswer));

    const result = await client.sendResetLink('user-1', 'app-1');

    expect(result).toEqual({ expires_at: '2026-12-05T10:00:00Z', email_sent: true });
    expect(JSON.stringify(result)).not.toContain('live-secret-token');
    expect(result).not.toHaveProperty('link');
    expect(result).not.toHaveProperty('token_id');
  });

  it('clear answers whether the email was sent', async () => {
    const { client } = setup(() => json(200, clearAnswer));
    expect(await client.clearSecondFactors('user-1')).toEqual({ email_sent: true });
  });

  it('bypass code answers the code, its expiry and the email flag', async () => {
    const { client } = setup(() => json(201, bypassAnswer));
    expect(await client.issueBypassCode('user-1')).toEqual(bypassAnswer);
  });
});

describe('createUserRecoveryClient errors (REQ-UR-3)', () => {
  const refusal = async (answer: () => Response) => {
    const { client } = setup(answer);
    const error = await client.clearSecondFactors('user-1').then(
      () => {
        throw new Error('expected a refusal');
      },
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(UserRecoveryError);
    expect(error).toBeInstanceOf(Error);
    return error as UserRecoveryError;
  };

  it('exports the server error ids', () => {
    expect(USER_RECOVERY_STEP_UP_REQUIRED_ERROR_ID).toBe('error.2fa.recovery.step_up_required');
    expect(USER_RECOVERY_RATE_LIMITED_ERROR_ID).toBe('error.2fa.recovery.rate_limited');
    expect(USER_RECOVERY_AUDIT_LOG_MISSING_ERROR_ID).toBe('error.2fa.recovery.audit_log_missing');
  });

  it('403 step-up required carries status, id and message', async () => {
    const error = await refusal(() =>
      errorAnswer(403, 'error.2fa.recovery.step_up_required', 'A recent second factor is required'),
    );
    expect(error.status).toBe(403);
    expect(error.id).toBe('error.2fa.recovery.step_up_required');
    expect(error.message).toBe('A recent second factor is required');
    expect(error.retryAfter).toBeUndefined();
  });

  it('429 carries the Retry-After seconds', async () => {
    const error = await refusal(() =>
      errorAnswer(429, 'error.2fa.recovery.rate_limited', 'Too many requests', { 'Retry-After': '120' }),
    );
    expect(error.status).toBe(429);
    expect(error.id).toBe('error.2fa.recovery.rate_limited');
    expect(error.retryAfter).toBe(120);
  });

  it('429 without Retry-After leaves retryAfter unset', async () => {
    const error = await refusal(() => errorAnswer(429, 'error.2fa.recovery.rate_limited', 'Too many requests'));
    expect(error.retryAfter).toBeUndefined();
  });

  it('501 recovery turned off', async () => {
    const error = await refusal(() => errorAnswer(501, 'error.2fa.recovery.audit_log_missing', 'Audit log missing'));
    expect(error.status).toBe(501);
    expect(error.id).toBe('error.2fa.recovery.audit_log_missing');
    expect(error.message).toBe('Audit log missing');
  });

  it('404 user not found', async () => {
    const error = await refusal(() => errorAnswer(404, 'error.user.not_found', 'User not found'));
    expect(error.status).toBe(404);
    expect(error.id).toBe('error.user.not_found');
    expect(error.message).toBe('User not found');
  });

  it('400 app invalid keeps the server message', async () => {
    const error = await refusal(() => errorAnswer(400, 'error.app.inactive', 'The app is inactive'));
    expect(error.status).toBe(400);
    expect(error.id).toBe('error.app.inactive');
    expect(error.message).toBe('The app is inactive');
  });

  it('500 with a non-JSON body still throws with the status', async () => {
    const error = await refusal(
      () => new Response('<html><body>Bad gateway</body></html>', { status: 500, headers: { 'Content-Type': 'text/html' } }),
    );
    expect(error.status).toBe(500);
    expect(error.id).toBeUndefined();
  });

  it('503 with no body still throws with the status', async () => {
    const error = await refusal(() => new Response(null, { status: 503 }));
    expect(error.status).toBe(503);
    expect(error.id).toBeUndefined();
  });

  it('a network failure propagates as-is', async () => {
    const network = new TypeError('Failed to fetch');
    const fetchMock = vi.fn(async () => {
      throw network;
    });
    const client = createUserRecoveryClient({
      url: ORIGIN,
      getAccessToken: () => 'admin-token',
      fetch: fetchMock as unknown as typeof fetch,
    });

    await expect(client.issueBypassCode('user-1')).rejects.toBe(network);
  });
});
