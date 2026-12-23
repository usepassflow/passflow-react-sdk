import { type Passflow, type TwoFactorTrustedDevice, UpgradeSessionChangedError } from '@passflow/core';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AuthContext } from '@/context/auth-context';
import { enrolPush, type PushEnrolResult, readVapidKey, turnOffDevicePush } from '@/push/api-enrolment';
import { getDeviceProofSigner } from '@/push/core-bridge';
import { pushEnrolmentErrors } from '@/push/messages/enrolment';
import { serverErrorStatusFrom } from '@/utils/auth-error';
import { checkPerson, personChangedMessage } from '@/utils/same-person';
import { usePassflow } from './use-passflow';
import { useUpgrade } from './use-upgrade';

/**
 * Where sign-in approvals in this browser stand. `error` says whether trying again can help. The `error` of `enrolled`
 * and `device-limit` says why turning approvals off failed.
 */
export type PushEnrolmentStatus =
  | { kind: 'checking' }
  | { kind: 'unsupported' }
  | { kind: 'unavailable' }
  | { kind: 'idle' }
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
   * Turns sign-in approvals off: in this browser without `deviceId`, from `enrolled`; in the given browser from
   * `device-limit`, after which this browser can be turned on.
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
    return serverErrorStatusFrom(error) === 404;
  }
};

/**
 * With a hosted session: why nothing may be sent now, or undefined when the session is still `shownTo`'s. A session that
 * ended has no text, because the page goes to sign-in.
 */
const refusalOf = async (passflow: Passflow, shownTo: string | undefined): Promise<{ error?: string } | undefined> => {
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
    case 'not-enabled':
      return { kind: 'unavailable' };
    case 'cannot-enrol':
      return { kind: 'error', message: pushEnrolmentErrors.cannotEnrol, canRetry: false };
    case 'email-required':
      return { kind: 'error', message: pushEnrolmentErrors.emailRequired, canRetry: true };
    case 'rate-limited':
      return { kind: 'error', message: pushEnrolmentErrors.rateLimited, canRetry: true };
    case 'subscription-invalid':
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

  // The hosted session's person this screen was first shown to.
  const shownTo = useRef<string | undefined>(undefined);
  useEffect(() => {
    const session = passflow.hostedSession?.state;
    if (session?.status === 'signed-in') shownTo.current ??= session.session.sub;
  });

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
        settle(subscription ? { kind: 'enrolled' } : { kind: 'idle' });
      } catch {
        settle({ kind: 'idle' });
      }
    };

    void check();
  }, [passflow, serviceWorkerUrl, serviceWorkerScope, isSessionLoading]);

  const turnOn = useCallback(() => {
    const run = async () => {
      const key = vapidKey.current;
      if (!key) return setStatus({ kind: 'unavailable' });
      setStatus({ kind: 'working' });

      const permission = await Notification.requestPermission();
      if (permission !== 'granted') return setStatus({ kind: 'permission-denied' });

      const refusal = await refusalOf(passflow, shownTo.current);
      if (refusal) {
        return setStatus(refusal.error ? { kind: 'error', message: refusal.error, canRetry: false } : { kind: 'idle' });
      }

      let subscription: PushSubscriptionJSON;
      try {
        const registration = await navigator.serviceWorker.register(
          serviceWorkerUrl,
          serviceWorkerScope === undefined ? undefined : { scope: serviceWorkerScope },
        );
        await untilActive(registration);
        const current = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlToBytes(key),
        });
        subscription = current.toJSON();
      } catch {
        return setStatus({ kind: 'error', message: pushEnrolmentErrors.subscribeFailed, canRetry: true });
      }

      const sign = getDeviceProofSigner(passflow);
      let result = await enrolPush(passflow, subscription, key, sign);
      if (result.kind === 'step-up') {
        const { acrValues, maxAge, challenge } = result;
        const settled = await elevate({ acrValues, maxAge, challenge }).catch((error: unknown) => error);
        if (settled instanceof UpgradeSessionChangedError) {
          return setStatus({ kind: 'error', message: personChangedMessage, canRetry: false });
        }
        if ((settled as { status?: string } | null)?.status !== 'success') return setStatus({ kind: 'step-up' });
        result = await enrolPush(passflow, subscription, key, sign);
        if (result.kind === 'step-up') return setStatus({ kind: 'step-up' });
      }
      if (result.kind === 'device-limit') return setStatus({ kind: 'device-limit', browsers: await pushBrowsers(passflow) });
      setStatus(statusOf(result));
    };

    void run().catch(() => setStatus({ kind: 'error', message: pushEnrolmentErrors.failed, canRetry: true }));
  }, [passflow, serviceWorkerUrl, serviceWorkerScope, elevate]);

  const turnOffHere = useCallback(async () => {
    setStatus({ kind: 'enrolled', turningOff: true });
    // Before the lookup, which can open a step-up, and again before the write.
    const isRefused = async () => {
      const refusal = await refusalOf(passflow, shownTo.current);
      if (refusal) setStatus({ kind: 'enrolled', ...refusal });
      return refusal !== undefined;
    };
    if (await isRefused()) return;
    const devices = await passflow.getTrustedDevices().catch(() => undefined);
    if (await isRefused()) return;
    if (!devices) return setStatus({ kind: 'enrolled', error: pushEnrolmentErrors.turnOffFailed });
    const current = devices.find((device) => device.current);
    if (current?.push_approval && !(await removePush(passflow, current.id))) {
      return setStatus({ kind: 'enrolled', error: pushEnrolmentErrors.turnOffFailed });
    }
    try {
      const registration = await navigator.serviceWorker.getRegistration(serviceWorkerScope ?? serviceWorkerUrl);
      await (await registration?.pushManager.getSubscription())?.unsubscribe();
    } catch {
      // The server no longer sends here; a subscription left behind only shows this browser as on until it is replaced.
    }
    setStatus({ kind: 'idle' });
  }, [passflow, serviceWorkerUrl, serviceWorkerScope]);

  const turnOffThere = useCallback(
    async (deviceId: string, browsers: readonly TwoFactorTrustedDevice[]) => {
      setStatus({ kind: 'device-limit', browsers, turningOff: deviceId });
      const refusal = await refusalOf(passflow, shownTo.current);
      if (refusal) return setStatus({ kind: 'device-limit', browsers, ...refusal });
      if (await removePush(passflow, deviceId)) return setStatus({ kind: 'idle' });
      setStatus({ kind: 'device-limit', browsers, error: pushEnrolmentErrors.turnOffFailed });
    },
    [passflow],
  );

  const turnOff = useCallback(
    (deviceId?: string) => {
      const fail = (next: PushEnrolmentStatus) => () => setStatus(next);
      if (deviceId === undefined) {
        void turnOffHere().catch(fail({ kind: 'enrolled', error: pushEnrolmentErrors.turnOffFailed }));
        return;
      }
      if (status.kind !== 'device-limit') return;
      const { browsers } = status;
      void turnOffThere(deviceId, browsers).catch(
        fail({ kind: 'device-limit', browsers, error: pushEnrolmentErrors.turnOffFailed }),
      );
    },
    [status, turnOffHere, turnOffThere],
  );

  return { status, turnOn, turnOff };
};
