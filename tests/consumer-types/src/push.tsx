// The push and trusted-device hooks, imported from the package root as an app building its own UI would.
// Each `ExpectFalse<IsAny<…>>` fails the leg if a name is missing from the root or resolves to `any`.
import {
  type PushApprovalInfo,
  type PushApprovalState,
  type PushApprovalView,
  type PushEnrolmentStatus,
  type PushWaitState,
  type TrustedDevice,
  type TwoFactorChallengeResponse,
  type UsePushApprovalReturn,
  type UsePushEnrolmentReturn,
  type UsePushWaitReturn,
  usePushApproval,
  usePushEnrolment,
  usePushWait,
  type useTrustedDevices,
} from '@passflow/react';

type IsAny<T> = 0 extends 1 & T ? true : false;
type ExpectFalse<T extends false> = T;

export type PushCanaries = [
  ExpectFalse<IsAny<typeof usePushEnrolment>>,
  ExpectFalse<IsAny<UsePushEnrolmentReturn>>,
  ExpectFalse<IsAny<PushEnrolmentStatus>>,
  ExpectFalse<IsAny<typeof usePushApproval>>,
  ExpectFalse<IsAny<UsePushApprovalReturn>>,
  ExpectFalse<IsAny<PushApprovalView>>,
  ExpectFalse<IsAny<PushApprovalInfo>>,
  ExpectFalse<IsAny<PushApprovalState>>,
  ExpectFalse<IsAny<typeof usePushWait>>,
  ExpectFalse<IsAny<UsePushWaitReturn>>,
  ExpectFalse<IsAny<PushWaitState>>,
  ExpectFalse<IsAny<typeof useTrustedDevices>>,
  ExpectFalse<IsAny<TrustedDevice>>,
];

export function usePushCard(): string {
  const enrolment: UsePushEnrolmentReturn = usePushEnrolment('/passflow-push-sw.js');
  const status: PushEnrolmentStatus = enrolment.status;
  // @ts-expect-error the service worker URL is a string
  usePushEnrolment(1);
  if (status.kind === 'device-limit') {
    const browser: TrustedDevice | undefined = status.browsers[0];
    if (browser) enrolment.turnOff(browser.id);
  }
  if (status.kind === 'enrolled') enrolment.turnOff();
  if (status.kind === 'idle') enrolment.turnOn();
  return status.kind;
}

export function useApprovalPage(challengeId: string | null): PushApprovalState | undefined {
  const { view, setNumber, approve }: UsePushApprovalReturn = usePushApproval(challengeId);
  if (view.kind !== 'form') return undefined;
  const info: PushApprovalInfo = view.info;
  setNumber('123456');
  approve();
  return info.state;
}

export function usePushWaitNumber(challenge: TwoFactorChallengeResponse | null): string | undefined {
  const { state }: UsePushWaitReturn = usePushWait(challenge, () => undefined);
  const current: PushWaitState = state;
  return current.kind === 'waiting' ? current.number : undefined;
}
