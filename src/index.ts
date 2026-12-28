import '@/styles/index.css';
import '@/utils/get-app-version';

export * from '@passflow/core';
export * from './components/flow';
export * from './components/form';
export { LoginButton, type LoginButtonProps, type LoginButtonRenderProps } from './components/login-button';
export { Passkey, type PasskeyProps } from './components/passkey';
export type { PassflowUpgradeOptions, UpgradeProviderProps } from './components/provider';
export { PassflowProvider, UpgradeProvider } from './components/provider';
export {
  type PassflowScreen,
  type PassflowScreenProps,
  type PassflowScreens,
  passflowScreens,
} from './components/provider/screens';
export * from './components/ui';
export type { HandOff } from './context/passflow-context';
export type { PassflowButtonProps, PassflowTextFieldProps, PassflowTheme } from './context/theme-context';
// Assurance upgrade (step-up): the context types and the free-function adapters.
export {
  INERT_UPGRADE_CONTEXT,
  UpgradeContext,
  type UpgradeContextValue,
  type UpgradeElevateOptions,
  type UpgradeErrorStatusKind,
  type UpgradeHookState,
  type UpgradePromptView,
  type UpgradeSettledState,
} from './context/upgrade-context';
export * from './hooks';
export { PASSFLOW_PUSH_SERVICE_WORKER, type PushApprovalInfo, type PushApprovalState } from './push';
export type { EmailCodeStep, EmailVerificationStep, TwoFactorEndedType, TwoFactorErrorType } from './types';
export { setupErrorMessage } from './utils/auth-error';
export { describeUserAgent } from './utils/describe-user-agent';
export { startHostedSignIn } from './utils/hosted-sign-in';
export { attachAuth, withAuth } from './utils/upgrade-auth';
export {
  createUserRecoveryClient,
  USER_RECOVERY_AUDIT_LOG_MISSING_ERROR_ID,
  USER_RECOVERY_RATE_LIMITED_ERROR_ID,
  USER_RECOVERY_STEP_UP_REQUIRED_ERROR_ID,
  type UserRecoveryBypassCode,
  type UserRecoveryCleared,
  type UserRecoveryClient,
  type UserRecoveryClientOptions,
  UserRecoveryError,
  type UserRecoveryResetLink,
} from './utils/user-recovery-client';
