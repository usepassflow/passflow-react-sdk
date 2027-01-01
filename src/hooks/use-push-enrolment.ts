import { type Passflow, type TwoFactorTrustedDevice, UpgradeSessionChangedError } from '@passflow/core';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { UPGRADE_UNSATISFIABLE_DETAIL } from '@/components/ui/upgrade-dialog/state-mapping';
import { AuthContext } from '@/context/auth-context';
import {
  enrolPush,
  type PushEnrolResult,
  type PushRefusal,
  readTrustedDevices,
  readVapidKey,
  turnOffDevicePush,
} from '@/push/api-enrolment';
import { getDeviceProofSigner } from '@/push/core-bridge';
import { pushEnrolmentErrors } from '@/push/messages/enrolment';
import { serverErrorStatusFrom, setupErrorMessage, setupErrorMessageFrom } from '@/utils/auth-error';
import { checkPerson, personChangedMessage } from '@/utils/same-person';
import { hasCookieSessionEnded } from '@/utils/session-ended';
import { isUpgradeFailure } from '@/utils/upgrade-failure';
import { usePassflow } from './use-passflow';
import { useShownTo } from './use-shown-to';
import { useUpgrade } from './use-upgrade';

/**
 * Where sign-in approvals in this browser stand. `error` says whether trying again can help. The `error` of `enrolled`
 * and `device-limit` says why turning approvals off failed.
 */
export type PushEnrolmentStatus =
  | { kind: 'checking' }
  | { kind: 'unsupported' }
  | { kind: 'unavailable' }
  /**
   * `replacesOtherApp`: approvals are off for this person, and the browser's subscription was made through another app.
   * Turning on replaces it, which stops approvals for anyone else who uses this browser.
   */
  | { kind: 'idle'; replacesOtherApp?: boolean }
  | { kind: 'working' }
  | { kind: 'permission-denied' }
  | { kind: 'step-up' }
  | { kind: 'enrolled'; turningOff?: boolean; error?: string }
  /** `browsers` are the user's devices with approvals on; empty when they could not be read. */
  | { kind: 'device-limit'; browsers: readonly TwoFactorTrustedDevice[]; turningOff?: string; error?: string }
  | { kind: 'error'; message: string; canRetry: boolean };

export type UsePushEnrolmentReturn = {
  status: PushEnrolmentStatus;
  /** Asks for notification permission, subscribes this browser and registers it with Passflow. */
  turnOn: () => void;
  /**
   * Turns this person's sign-in approvals off: in this browser without `deviceId`, from `enrolled`; in the given browser
   * from `device-limit`, after which this browser can be turned on. The browser keeps its push subscription, which
   * another person may use.
   */
  turnOff: (deviceId?: string) => void;
};

const isPushSupported = (): boolean =>
  typeof window !== 'undefined' &&
  typeof navigator !== 'undefined' &&
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window;

const base64UrlToBytes = (value: string): Uint8Array<ArrayBuffer> => {
  const base64 = value
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(value.length / 4) * 4, '=');
  const text = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(text.length));
  for (let index = 0; index < text.length; index++) bytes[index] = text.charCodeAt(index);
  return bytes;
};

/** Whether `subscription` was made with this app's key; undefined when the browser does not tell the key. */
const isOwnSubscription = (subscription: PushSubscription, key: string): boolean | undefined => {
  const madeWith = subscription.options?.applicationServerKey;
  if (!madeWith) return undefined;
  const theirs = new Uint8Array(madeWith);
  const ours = base64UrlToBytes(key);
  return theirs.length === ours.length && theirs.every((byte, index) => byte === ours[index]);
};

/** The user's devices with approvals on, or none when the list can't be read. */
const pushBrowsers = async (passflow: ReturnType<typeof usePassflow>): Promise<TwoFactorTrustedDevice[]> => {
  try {
    return (await passflow.getTrustedDevices()).filter((device) => device.push_approval);
  } catch {
    return [];
  }
};

/** Turns approvals off on the server; a device the server no longer knows has none. */
const removePush = async (passflow: ReturnType<typeof usePassflow>, deviceId: string): Promise<boolean> => {
  try {
    await turnOffDevicePush(passflow, deviceId);
    return true;
  } catch (error) {
    if (isUpgradeFailure(error)) throw error;
    return serverErrorStatusFrom(error) === 404;
  }
};

/**
 * With a hosted session: why nothing may be sent now, or undefined when the session is still `shownTo`'s. A session that
 * ended has no text, because the page goes to sign-in.
 */
const refusalOf = async (passflow: Passflow, shownTo: string | undefined): Promise<PushRefusal | undefined> => {
  if (!passflow.hostedSession) return undefined;
  const person = await checkPerson(passflow.hostedSession, shownTo);
  if (person === 'same') return undefined;
  return person === 'changed' ? { error: personChangedMessage } : {};
};

/** Settles once `registration` has an active worker; rejects when its new worker becomes redundant instead. */
const untilActive = (registration: ServiceWorkerRegistration): Promise<void> => {
  const worker = registration.installing ?? registration.waiting;
  if (registration.active || !worker) return Promise.resolve();
  return new Promise((resolve, reject) => {
    worker.addEventListener('statechange', () => {
      if (worker.state === 'activated') resolve();
      else if (worker.state === 'redundant') reject(new Error('The service worker did not activate.'));
    });
  });
};

const statusOf = (result: Exclude<PushEnrolResult, { kind: 'step-up' | 'device-limit' }>): PushEnrolmentStatus => {
  switch (result.kind) {
    case 'enrolled':
      return { kind: 'enrolled' };
    case 'refused':
      return result.error ? { kind: 'error', message: result.error, canRetry: false } : { kind: 'idle' };
    case 'not-enabled':
      return { kind: 'unavailable' };
    case 'cannot-enrol':
      return { kind: 'error', message: pushEnrolmentErrors.cannotEnrol, canRetry: false };
    case 'setup':
      return { kind: 'error', message: setupErrorMessage, canRetry: false };
    case 'email-required':
      return { kind: 'error', message: pushEnrolmentErrors.emailRequired, canRetry: true };
    case 'rate-limited':
      return { kind: 'error', message: pushEnrolmentErrors.rateLimited, canRetry: true };
    case 'subscription-invalid':
    case 'session-expired':
    case 'failed':
      return { kind: 'error', message: pushEnrolmentErrors.failed, canRetry: true };
  }
};

/**
 * Turns on sign-in approvals in this browser: notification permission, a push subscription through the service worker
 * at `serviceWorkerUrl`, then `PUT /user/device/push` with a device proof. When the server wants a fresh second factor it
 * opens the step-up prompt and tries once more. The worker registers with `serviceWorkerScope`, or with the browser's
 * default scope (the worker's folder) when it is not given.
 */
export const usePushEnrolment = (serviceWorkerUrl: string, serviceWorkerScope?: string): UsePushEnrolmentReturn => {
  const passflow = usePassflow();
  const { elevate } = useUpgrade();
  const [status, setStatus] = useState<PushEnrolmentStatus>({ kind: 'checking' });
  const vapidKey = useRef<string | undefined>(undefined);
  const isSessionLoading = useContext(AuthContext)?.isSessionLoading;
  const shownTo = useShownTo();

  // Once per mount and per worker: the settings read counts against the rate limit.
  const checked = useRef<{ passflow: unknown; serviceWorkerUrl: string; serviceWorkerScope?: string } | null>(null);
  useEffect(() => {
    // The key is read for the session's app.
    if (isSessionLoading) return;
    if (
      checked.current?.passflow === passflow &&
      checked.current.serviceWorkerUrl === serviceWorkerUrl &&
      checked.current.serviceWorkerScope === serviceWorkerScope
    )
      return;
    const run = { passflow, serviceWorkerUrl, serviceWorkerScope };
    checked.current = run;
    const settle = (next: PushEnrolmentStatus) => {
      if (checked.current === run) setStatus(next);
    };

    const check = async () => {
      if (!isPushSupported()) return settle({ kind: 'unsupported' });
      const key = await readVapidKey(passflow);
      if (checked.current !== run) return;
      vapidKey.current = key;
      if (!key) return settle({ kind: 'unavailable' });
      if (Notification.permission === 'denied') return settle({ kind: 'permission-denied' });
      try {
        const registration = await navigator.serviceWorker.getRegistration(serviceWorkerScope ?? serviceWorkerUrl);
        const subscription = await registration?.pushManager.getSubscription();
        if (!subscription) return settle({ kind: 'idle' });
        // The subscription may be another person's: the server's list says whose approvals are on. Made through another
        // app, it still serves every app of the person.
        const devices = await readTrustedDevices(passflow);
        const isOn = !devices || devices.some((device) => device.current && device.push_approval);
        if (isOn) return settle({ kind: 'enrolled' });
        settle(isOwnSubscription(subscription, key) === false ? { kind: 'idle', replacesOtherApp: true } : { kind: 'idle' });
      } catch {
        settle({ kind: 'idle' });
      }
    };

    void check();
  }, [passflow, serviceWorkerUrl, serviceWorkerScope, isSessionLoading]);

  const replacesOtherApp = status.kind === 'idle' && status.replacesOtherApp;
  // This card removed another app's subscription, and none of its own is registered yet.
  const hasReplaced = useRef(false);
  const turnOn = useCallback(() => {
    let made: PushSubscription | undefined;
    const run = async (): Promise<PushEnrolmentStatus> => {
      const key = vapidKey.current;
      if (!key) return { kind: 'unavailable' };
      if (hasCookieSessionEnded(passflow)) return statusOf({ kind: 'failed' });
      setStatus({ kind: 'working' });

      const permission = await Notification.requestPermission();
      if (permission !== 'granted') return { kind: 'permission-denied' };

      const check = () => refusalOf(passflow, shownTo.current);
      const refusal = await check();
      if (refusal) return statusOf({ kind: 'refused', ...refusal });

      let subscription: PushSubscriptionJSON;
      try {
        const registration = await navigator.serviceWorker.register(
          serviceWorkerUrl,
          serviceWorkerScope === undefined ? undefined : { scope: serviceWorkerScope },
        );
        await untilActive(registration);
        const held = replacesOtherApp ? await registration.pushManager.getSubscription() : null;
        if (held && !isOwnSubscription(held, key) && (await held.unsubscribe())) hasReplaced.current = true;
        made = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlToBytes(key),
        });
        subscription = made.toJSON();
      } catch (error) {
        // The browser holds a subscription made with another key: say what turning on replaces before the next click.
        if ((error as { name?: unknown } | null)?.name === 'InvalidStateError') {
          return { kind: 'idle', replacesOtherApp: true };
        }
        return { kind: 'error', message: pushEnrolmentErrors.subscribeFailed, canRetry: true };
      }

      const sign = getDeviceProofSigner(passflow);
      const enrol = () => enrolPush(passflow, subscription, key, sign, check);
      let result = await enrol();
      if (result.kind === 'session-expired') {
        // Not before the first try: without a refresh cookie, a refresh ends a session that still works.
        try {
          await passflow.refreshToken();
        } catch (error) {
          const setupMessage = setupErrorMessageFrom(error);
          return { kind: 'error', message: setupMessage ?? pushEnrolmentErrors.failed, canRetry: setupMessage === null };
        }
        result = await enrol();
      }
      if (result.kind === 'step-up') {
        const { acrValues, maxAge, challenge } = result;
        const settled = await elevate({ acrValues, maxAge, challenge }).catch((error: unknown) => error);
        if (settled instanceof UpgradeSessionChangedError) {
          return { kind: 'error', message: personChangedMessage, canRetry: false };
        }
        const outcome = settled as { status?: string; kind?: string } | null;
        // Nothing on this account can answer, so asking again would only show the same dialog.
        if (passflow.hostedSession && outcome?.status === 'error' && outcome.kind === 'unsatisfiable') {
          return { kind: 'error', message: UPGRADE_UNSATISFIABLE_DETAIL, canRetry: false };
        }
        // In an ended session `enrol` sends nothing and fails.
        if (outcome?.status !== 'success' && !hasCookieSessionEnded(passflow)) return { kind: 'step-up' };
        result = await enrol();
        if (result.kind === 'step-up') return { kind: 'step-up' };
      }
      if (result.kind === 'device-limit') return { kind: 'device-limit', browsers: await pushBrowsers(passflow) };
      return statusOf(result);
    };

    const finish = async () => {
      const next = await run().catch(
        (): PushEnrolmentStatus => ({ kind: 'error', message: pushEnrolmentErrors.failed, canRetry: true }),
      );
      if (next.kind === 'enrolled') hasReplaced.current = false;
      // The server does not know it, and the one it replaced is gone.
      else if (hasReplaced.current) await made?.unsubscribe().catch(() => false);
      setStatus(next);
    };
    void finish();
  }, [passflow, serviceWorkerUrl, serviceWorkerScope, elevate, shownTo, replacesOtherApp]);

  const turnOffHere = useCallback(async () => {
    setStatus({ kind: 'enrolled', turningOff: true });
    // Before the lookup, which can open a step-up, and again before the write.
    const isRefused = async () => {
      const refusal = await refusalOf(passflow, shownTo.current);
      if (refusal) setStatus({ kind: 'enrolled', ...refusal });
      return refusal !== undefined;
    };
    if (await isRefused()) return;
    let failure: unknown;
    const devices = await passflow.getTrustedDevices().catch((error: unknown) => {
      failure = error;
    });
    if (await isRefused()) return;
    if (!devices) throw failure;
    const current = devices.find((device) => device.current);
    if (current?.push_approval && !(await removePush(passflow, current.id))) {
      return setStatus({ kind: 'enrolled', error: pushEnrolmentErrors.turnOffFailed });
    }
    setStatus({ kind: 'idle' });
  }, [passflow, shownTo]);

  const turnOffThere = useCallback(
    async (deviceId: string, browsers: readonly TwoFactorTrustedDevice[]) => {
      setStatus({ kind: 'device-limit', browsers, turningOff: deviceId });
      const refusal = await refusalOf(passflow, shownTo.current);
      if (refusal) return setStatus({ kind: 'device-limit', browsers, ...refusal });
      if (await removePush(passflow, deviceId)) return setStatus({ kind: 'idle' });
      setStatus({ kind: 'device-limit', browsers, error: pushEnrolmentErrors.turnOffFailed });
    },
    [passflow, shownTo],
  );

  const turnOff = useCallback(
    (deviceId?: string) => {
      const fail = (next: Extract<PushEnrolmentStatus, { kind: 'enrolled' | 'device-limit' }>) => (error: unknown) =>
        setStatus(
          isUpgradeFailure(error, passflow.hostedSession !== undefined)
            ? next
            : { ...next, error: pushEnrolmentErrors.turnOffFailed },
        );
      if (deviceId === undefined) {
        void turnOffHere().catch(fail({ kind: 'enrolled' }));
        return;
      }
      if (status.kind !== 'device-limit') return;
      const { browsers } = status;
      void turnOffThere(deviceId, browsers).catch(fail({ kind: 'device-limit', browsers }));
    },
    [passflow, status, turnOffHere, turnOffThere],
  );

  return { status, turnOn, turnOff };
};
