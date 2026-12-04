import { useCallback, useEffect, useRef, useState } from 'react';
import { enrolPush, type PushEnrolResult, readVapidKey } from '@/push/api-enrolment';
import { getDeviceProofSigner } from '@/push/core-bridge';
import { pushEnrolmentErrors } from '@/push/messages/enrolment';
import { usePassflow } from './use-passflow';
import { useUpgrade } from './use-upgrade';

/** Where turning on sign-in approvals in this browser stands. `error` says whether trying again can help. */
export type PushEnrolmentStatus =
  | { kind: 'checking' }
  | { kind: 'unsupported' }
  | { kind: 'unavailable' }
  | { kind: 'idle' }
  | { kind: 'working' }
  | { kind: 'permission-denied' }
  | { kind: 'step-up' }
  | { kind: 'enrolled' }
  | { kind: 'device-limit' }
  | { kind: 'error'; message: string; canRetry: boolean };

export type UsePushEnrolmentReturn = {
  status: PushEnrolmentStatus;
  /** Asks for notification permission, subscribes this browser and registers it with Passflow. */
  turnOn: () => void;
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

const statusOf = (result: Exclude<PushEnrolResult, { kind: 'step-up' }>): PushEnrolmentStatus => {
  switch (result.kind) {
    case 'enrolled':
      return { kind: 'enrolled' };
    case 'device-limit':
      return { kind: 'device-limit' };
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

  // Once per mount and per worker: the settings read counts against the rate limit.
  const checked = useRef<{ passflow: unknown; serviceWorkerUrl: string; serviceWorkerScope?: string } | null>(null);
  useEffect(() => {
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
  }, [passflow, serviceWorkerUrl, serviceWorkerScope]);

  const turnOn = useCallback(() => {
    const run = async () => {
      const key = vapidKey.current;
      if (!key) return setStatus({ kind: 'unavailable' });
      setStatus({ kind: 'working' });

      const permission = await Notification.requestPermission();
      if (permission !== 'granted') return setStatus({ kind: 'permission-denied' });

      let subscription: PushSubscriptionJSON;
      try {
        const registration = await navigator.serviceWorker.register(
          serviceWorkerUrl,
          serviceWorkerScope === undefined ? undefined : { scope: serviceWorkerScope },
        );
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
        const settled = await elevate({ acrValues: result.acrValues, maxAge: result.maxAge }).catch(() => null);
        if (settled?.status !== 'success') return setStatus({ kind: 'step-up' });
        result = await enrolPush(passflow, subscription, key, sign);
        if (result.kind === 'step-up') return setStatus({ kind: 'step-up' });
      }
      setStatus(statusOf(result));
    };

    void run().catch(() => setStatus({ kind: 'error', message: pushEnrolmentErrors.failed, canRetry: true }));
  }, [passflow, serviceWorkerUrl, serviceWorkerScope, elevate]);

  return { status, turnOn };
};
