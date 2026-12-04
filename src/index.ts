import '@/styles/index.css';
import '@/utils/get-app-version';

export * from '@passflow/core';
export * from './components/flow';
export * from './components/form';
export { LoginButton, type LoginButtonProps, type LoginButtonRenderProps } from './components/login-button';
export type { PassflowUpgradeOptions, UpgradeProviderProps } from './components/provider';
export { PassflowProvider, UpgradeProvider } from './components/provider';
export * from './components/ui';
export type { HandOff } from './context/passflow-context';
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
export { PASSFLOW_PUSH_SERVICE_WORKER } from './push';
export type { EmailCodeStep, EmailVerificationStep } from './types';
export { startHostedSignIn } from './utils/hosted-sign-in';
export { attachAuth, withAuth } from './utils/upgrade-auth';
