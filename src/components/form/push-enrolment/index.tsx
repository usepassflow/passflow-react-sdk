import type { FC } from 'react';
import { PushEnrolmentView, type PushEnrolmentViewState } from '@/components/ui';
import { type PushEnrolmentStatus, usePushEnrolment } from '@/hooks/use-push-enrolment';

export type PushEnrolmentProps = {
  /**
   * Where the push service worker is served, with the approval page's path in the `approval` query, for example
   * `'/passflow-push-sw.js?approval=/web/push-approval'`. Registered when the user turns approvals on.
   */
  serviceWorkerUrl: string;
  /**
   * The scope the service worker registers with, for example `'/passflow-push/'`. Optional: without it the browser's
   * default applies, the folder the worker is served from, which for `/passflow-push-sw.js` is the root `/`. A root
   * worker replaces any other worker the app registered at the root, such as a PWA's; give the push worker its own
   * scope to keep both.
   */
  serviceWorkerScope?: string;
  testId?: string;
};

const viewStateOf = (status: PushEnrolmentStatus, turnOn: () => void): PushEnrolmentViewState => {
  switch (status.kind) {
    case 'idle':
      return { kind: 'idle', onTurnOn: turnOn };
    case 'permission-denied':
      return { kind: 'permission-denied', onRetry: turnOn };
    case 'enrolled':
      return { kind: 'enrolled', onTurnOnAgain: turnOn };
    case 'step-up':
      return { kind: 'step-up', onConfirm: turnOn };
    case 'error':
      return { kind: 'error', message: status.message, onRetry: status.canRetry ? turnOn : undefined };
    default:
      return status;
  }
};

/**
 * Lets a signed-in user turn on sign-in approvals in this browser: later sign-ins can be approved here by typing the
 * number the sign-in screen shows.
 *
 * Needs:
 * - a signed-in user;
 * - a `PassflowProvider` with `deviceKey` on. Core enrols the browser's device key after the user's second factor, and
 *   approvals are signed with that key, so the approval page must run on this origin with the same `keyStoragePrefix`;
 * - push approvals configured for the app (its settings carry a VAPID key), else the card says they are off;
 * - an `UpgradeProvider` (`PassflowProvider upgrade`) for the step-up prompt when the server wants a fresh second factor;
 * - the service worker served at `serviceWorkerUrl`: copy `@passflow/react/passflow-push-sw.js` into the public folder,
 *   or serve `PASSFLOW_PUSH_SERVICE_WORKER` from a route. It registers with `serviceWorkerScope`, or by default with
 *   the folder the worker is served from. See "Sign-in approvals (push)" in the README.
 */
export const PushEnrolment: FC<PushEnrolmentProps> = ({ serviceWorkerUrl, serviceWorkerScope, testId }) => {
  const { status, turnOn } = usePushEnrolment(serviceWorkerUrl, serviceWorkerScope);
  return <PushEnrolmentView state={viewStateOf(status, turnOn)} testId={testId} />;
};
