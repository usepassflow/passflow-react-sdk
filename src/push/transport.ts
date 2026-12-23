import { APP_ID_HEADER_KEY, DEVICE_ID_HEADER_KEY, type Passflow } from '@passflow/core';

/** A push route's answer. `status: 0` means the request never got an answer (network failure). */
export type PushHttpAnswer = { status: number; body: Record<string, unknown>; headers: Headers | null };

const parseBody = (text: string): Record<string, unknown> => {
  if (!text) return {};
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

const answerOf = async (send: () => Promise<Response>): Promise<PushHttpAnswer> => {
  try {
    const response = await send();
    const text = await response.text();
    return { status: response.status, body: parseBody(text), headers: response.headers };
  } catch {
    return { status: 0, body: {}, headers: null };
  }
};

/** Sends one JSON request to a Passflow push route with the device and app headers. Never throws. */
export const pushRequest = async (
  passflow: Passflow,
  method: 'POST' | 'PUT',
  path: string,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): Promise<PushHttpAnswer> =>
  answerOf(() =>
    fetch(`${passflow.url.replace(/\/$/, '')}${path}`, {
      method,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        [DEVICE_ID_HEADER_KEY]: passflow.getDeviceId(),
        ...(passflow.appId ? { [APP_ID_HEADER_KEY]: passflow.appId } : {}),
        ...extraHeaders,
      },
      body: JSON.stringify(body),
    }),
  );

/** Sends one request as the hosted session's person, for the session's app. Never throws. */
export const hostedPushRequest = async (
  passflow: Passflow,
  method: 'GET' | 'POST' | 'PUT',
  path: string,
  body?: unknown,
): Promise<PushHttpAnswer> =>
  answerOf(() => {
    if (!passflow.hostedSession) throw new Error('No hosted session.');
    return passflow.hostedSession.fetch(path, {
      method,
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
  });

/** `error.id` of a Passflow error body (`{ error: { id, message } }`), else undefined. */
export const pushErrorId = (answer: PushHttpAnswer): string | undefined => {
  const error = answer.body.error;
  if (!error || typeof error !== 'object') return undefined;
  const id = (error as Record<string, unknown>).id;
  return typeof id === 'string' ? id : undefined;
};
