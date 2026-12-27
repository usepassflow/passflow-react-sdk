import type { FC } from 'react';
import { PushEnrolmentView, type PushEnrolmentViewState } from '@/components/ui';
import { withHydration } from '@/hocs/with-hydration';
import { type PushEnrolmentStatus, usePushEnrolment } from '@/hooks/use-push-enrolment';
import { pushEnrolmentMessages } from '@/push/messages/enrolment';
import { describeUserAgent } from '@/utils/describe-user-agent';
import { lastSeenLabel } from '@/utils/last-seen';
import { PageFrame, useSettingsSettled } from '../page-frame';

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

const viewStateOf = (
  status: PushEnrolmentStatus,
  turnOn: () => void,
  turnOff: (deviceId?: string) => void,
): PushEnrolmentViewState => {
  switch (status.kind) {
    case 'idle':
      return { kind: 'idle', onTurnOn: turnOn, replacesOtherApp: status.replacesOtherApp };
    case 'permission-denied':
      return { kind: 'permission-denied', onRetry: turnOn };
    case 'enrolled':
      return {
        kind: 'enrolled',
        onTurnOnAgain: turnOn,
        onTurnOff: () => turnOff(),
        turningOff: status.turningOff,
        error: status.error,
      };
    case 'device-limit':
      return {
        kind: 'device-limit',
        browsers: status.browsers.map((device) => ({
          id: device.id,
          ...describeUserAgent(device.user_agent),
          lastSeen: lastSeenLabel(device),
        })),
        onTurnOff: turnOff,
        turningOff: status.turningOff,
        error: status.error,
      };
    case 'step-up':
      return { kind: 'step-up', onConfirm: turnOn };
    case 'error':
      return { kind: 'error', message: status.message, onRetry: status.canRetry ? turnOn : undefined };
    default:
      return status;
  }
};

const Enrolment: FC<PushEnrolmentProps> = ({ serviceWorkerUrl, serviceWorkerScope, testId }) => {
  const { status, turnOn, turnOff } = usePushEnrolment(serviceWorkerUrl, serviceWorkerScope);
  return (
    <PageFrame title={pushEnrolmentMessages.heading}>
      <PushEnrolmentView state={viewStateOf(status, turnOn, turnOff)} testId={testId} framed />
    </PageFrame>
  );
};

const PushEnrolmentScreen: FC<PushEnrolmentProps> = (props) =>
  useSettingsSettled() ? (
    <Enrolment {...props} />
  ) : (
    <PageFrame title={pushEnrolmentMessages.heading}>
      <PushEnrolmentView state={{ kind: 'checking' }} testId={props.testId} framed />
    </PageFrame>
  );

/**
 * Lets a signed-in user turn sign-in approvals on or off in this browser: later sign-ins can be approved here by typing
 * the number the sign-in screen shows. When approvals are on in as many browsers as allowed, it lists them so the user
 * can turn them off in one.
 *
 * It draws the whole page. To show the card inside a page of your own, use `PushEnrolmentView` with `usePushEnrolment`.
 *
 * Needs:
 * - a signed-in user;
 * - a `PassflowProvider` with `deviceKey` on. Core enrols the browser's device key after the user's second factor, and
 *   approvals are signed with that key, so the approval page must run on this origin with the same `keyStoragePrefix`;
 * - push approvals configured for the app (its settings carry a VAPID key), else the card says they are off;
 * - when the server wants a fresh second factor, the provider's step-up dialog asks for it. In token-exchange mode
 *   without `backend` there is no dialog, and the card shows a "Confirm it's you" notice instead;
 * - the service worker served at `serviceWorkerUrl`: copy `@passflow/react/passflow-push-sw.js` into the public folder,
 *   or serve `PASSFLOW_PUSH_SERVICE_WORKER` from a route. It registers with `serviceWorkerScope`, or by default with
 *   the folder the worker is served from. See "Sign-in approvals (push)" in the README.
 */
export const PushEnrolment = withHydration(PushEnrolmentScreen);
