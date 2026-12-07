import type { Page, Request } from '@playwright/test';
import { type Answer, mockRoute } from './push-runtime.helpers';

/** The Passflow server's list of the factors a signed-in user can present for a step-up. */
export const methodsPath = '/v2/user/2fa/methods';

type Method = 'totp' | 'recovery_codes' | 'passkey' | 'email_otp' | 'sms_otp' | 'push_fcm' | 'push_webpush';
type Reach = '1' | '2' | '3' | '';

export const registeredMethod = (method: Method, reachesAcrMax: Reach = '2') => ({
  method,
  reaches_acr_max: reachesAcrMax,
  requires_prepare: method === 'email_otp' || method === 'sms_otp',
  code_sent_to_hint: '',
  recommended: false,
});

/** The server's answer to `GET /v2/user/2fa/methods?purpose=upgrade`. */
export const registeredMethods = (...methods: ReturnType<typeof registeredMethod>[]): Answer => ({
  json: { registered_methods: methods, total_count: methods.length },
});

/** A user who holds an authenticator app and recovery codes, both reaching level 2. */
export const heldTotp = registeredMethods(registeredMethod('totp'), registeredMethod('recovery_codes'));

/** Answers the step-up's factor read; returns the requests it saw. */
export const stubRegisteredMethods = (page: Page, answer: Answer = heldTotp): Promise<Request[]> =>
  mockRoute(page, methodsPath, 'GET', () => answer);
