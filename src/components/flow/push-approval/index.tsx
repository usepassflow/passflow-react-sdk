import type { FC } from 'react';
import { LoginScreen, type LoginScreenState } from '@/components/ui';
import { withHydration } from '@/hocs/with-hydration';
import { useAppSettings } from '@/hooks/use-app-settings';
import { type PushApprovalView, usePushApproval } from '@/hooks/use-push-approval';
import {
  pushApprovalApprovedMessage,
  pushApprovalCannotApproveMessage,
  pushApprovalDecidedMessage,
  pushApprovalDeniedMessage,
  pushApprovalExpiredMessage,
  pushApprovalInvalidMessage,
  pushApprovalLastTryMessage,
  pushApprovalLoadFailedMessage,
  pushApprovalRateLimitedMessage,
} from '@/push/messages/approval';
import { logoAlt } from '@/utils/logo-alt';
import { useUrlParams } from '@/utils/url-params';

export type PushApprovalFlowProps = {
  /** Defaults to the `challenge_id` of the page's query. */
  challengeId?: string;
};

const formatTime = (iso: string): string => {
  const time = new Date(iso);
  return Number.isNaN(time.getTime()) ? iso : time.toLocaleString();
};

const screenStateOf = (
  view: PushApprovalView,
  actions: Pick<ReturnType<typeof usePushApproval>, 'setNumber' | 'approve' | 'deny' | 'reload'>,
): LoginScreenState => {
  switch (view.kind) {
    case 'loading':
      return { kind: 'push-approval', loading: true };
    case 'form': {
      const { info } = view;
      return {
        kind: 'push-approval',
        appName: info.appName,
        browser: info.browser,
        os: info.os,
        location: info.location,
        ip: info.ip,
        requestedAt: formatTime(info.requestedAt),
        number: view.number,
        error: view.error,
        busy: view.busy,
        testId: 'push-approval',
        onNumberChange: actions.setNumber,
        onApprove: actions.approve,
        onDeny: actions.deny,
      };
    }
    case 'answered':
      return view.state === 'approved'
        ? { kind: 'status', tone: 'success', message: pushApprovalApprovedMessage, testId: 'push-approval-approved' }
        : { kind: 'status', tone: 'success', message: pushApprovalDeniedMessage, testId: 'push-approval-denied' };
    case 'decided':
      return { kind: 'status', tone: 'info', message: pushApprovalDecidedMessage(view.state), testId: 'push-approval-decided' };
    case 'expired':
      return { kind: 'status', tone: 'error', message: pushApprovalExpiredMessage, testId: 'push-approval-expired' };
    case 'last-try':
      return { kind: 'status', tone: 'error', message: pushApprovalLastTryMessage, testId: 'push-approval-expired' };
    case 'cannot-approve':
      return { kind: 'status', tone: 'disabled', message: pushApprovalCannotApproveMessage, testId: 'push-approval-cannot' };
    case 'rate-limited':
      return {
        kind: 'status',
        tone: 'error',
        message: pushApprovalRateLimitedMessage,
        recoverable: true,
        onRetry: actions.reload,
        testId: 'push-approval-failed',
      };
    case 'failed':
      return {
        kind: 'status',
        tone: 'error',
        message: pushApprovalLoadFailedMessage,
        recoverable: true,
        onRetry: actions.reload,
        testId: 'push-approval-failed',
      };
    case 'invalid':
      return { kind: 'status', tone: 'error', message: pushApprovalInvalidMessage, testId: 'push-approval-invalid' };
  }
};

/**
 * The page a sign-in approval notification opens. It must run on the origin where `PushEnrolment` turned approvals on,
 * inside a `PassflowProvider` with `deviceKey` and the same `keyStoragePrefix`: the browser proves itself with the device
 * key enrolled there. Needs no signed-in session. Inside `PassflowFlow` it is served at `/push-approval`.
 */
const PushApprovalFlowScreen: FC<PushApprovalFlowProps> = ({ challengeId }) => {
  const { get } = useUrlParams();
  const { view, ...actions } = usePushApproval(challengeId ?? get('challenge_id'));
  const { currentStyles, loginAppTheme } = useAppSettings();

  return (
    <LoginScreen
      chrome={{
        title: view.kind === 'loading' || view.kind === 'form' ? 'Approve sign-in' : 'Sign-in request',
        customCss: currentStyles?.custom_css,
        customLogo: currentStyles?.logo_url,
        customLogoAlt: logoAlt(loginAppTheme?.application_name),
        removeBranding: loginAppTheme?.remove_passflow_logo,
      }}
      state={screenStateOf(view, actions)}
    />
  );
};

export const PushApprovalFlow = withHydration(PushApprovalFlowScreen);
