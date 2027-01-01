import type { FC } from 'react';
import { AntiBotCheck } from '../anti-bot';
import { LoginAccountRecovery } from './account-recovery';
import { LoginCodeEntry } from './code-entry';
import { LoginConsent } from './consent';
import { LoginCredentials } from './credentials';
import { LoginDeviceApproval } from './device-approval';
import { LoginEmailCode } from './email-code';
import { LoginGeneralError } from './general-error';
import { LoginInvitation } from './invitation';
import { LoginNewPassword } from './new-password';
import { LoginPasskeyProgress } from './passkey-progress';
import { LoginPasswordlessApproval } from './passwordless-approval';
import { LoginPasswordlessWaiting } from './passwordless-waiting';
import { LoginPushApproval } from './push-approval';
import { LoginSecondFactor } from './second-factor';
import { LoginScreenShell } from './shell';
import { LoginSignOut } from './sign-out';
import { LoginSso } from './sso';
import { LoginStatus } from './status';
import { LoginTwoFactorCode } from './two-factor-code';
import { LoginTwoFactorMethods } from './two-factor-methods';
import { LoginTwoFactorPasskey } from './two-factor-passkey';
import { LoginTwoFactorPush } from './two-factor-push';
import { LoginTwoFactorRecoveryCodes } from './two-factor-recovery-codes';
import { LoginTwoFactorSetup } from './two-factor-setup';
import type { LoginScreenProps } from './types';

const generalErrorTitle = 'Something went wrong';

export const LoginScreen: FC<LoginScreenProps> = ({ chrome, state, antiBot }) => {
  const title = state.kind === 'general-error' ? chrome.title || generalErrorTitle : chrome.title;
  const content = (() => {
    switch (state.kind) {
      case 'account-recovery':
        return <LoginAccountRecovery {...state} />;
      case 'credentials':
        return <LoginCredentials {...state} />;
      case 'code-entry':
        return <LoginCodeEntry {...state} />;
      case 'email-code':
        return <LoginEmailCode {...state} />;
      case 'sso':
        return <LoginSso {...state} />;
      case 'passwordless-waiting':
        return <LoginPasswordlessWaiting {...state} />;
      case 'passwordless-approval':
        return <LoginPasswordlessApproval {...state} />;
      case 'push-approval':
        return <LoginPushApproval {...state} />;
      case 'new-password':
        return <LoginNewPassword {...state} />;
      case 'passkey-progress':
        return <LoginPasskeyProgress {...state} />;
      case 'device-approval':
        return <LoginDeviceApproval {...state} />;
      case 'second-factor':
        return <LoginSecondFactor {...state} />;
      case 'two-factor-code':
        return <LoginTwoFactorCode {...state} />;
      case 'two-factor-methods':
        return <LoginTwoFactorMethods {...state} />;
      case 'two-factor-passkey':
        return <LoginTwoFactorPasskey {...state} />;
      case 'two-factor-push':
        return <LoginTwoFactorPush {...state} />;
      case 'two-factor-setup':
        return <LoginTwoFactorSetup {...state} />;
      case 'two-factor-recovery-codes':
        return <LoginTwoFactorRecoveryCodes {...state} />;
      case 'invitation':
        return <LoginInvitation {...state} />;
      case 'sign-out':
        return <LoginSignOut {...state} />;
      case 'general-error':
        return <LoginGeneralError {...state} title={title || generalErrorTitle} />;
      case 'consent':
        return <LoginConsent {...state} />;
      case 'status':
        return <LoginStatus {...state} />;
    }
  })();
  // The state's own account comes first; without one, the line is what the chrome gives.
  const stateAccount =
    state.kind === 'two-factor-code' || state.kind === 'two-factor-passkey' || state.kind === 'two-factor-push'
      ? state.account
      : state.kind === 'second-factor' && state.identity
        ? { prompt: 'Signed in as', hint: state.identity }
        : undefined;
  const account = stateAccount ?? chrome.account;
  const isError = state.kind === 'general-error' || (state.kind === 'status' && state.tone === 'error');
  const className =
    state.kind === 'general-error'
      ? 'passflow-error-wrapper'
      : chrome.variant === 'sign-in'
        ? 'passflow-signin-wrapper'
        : chrome.variant === 'reset-password'
          ? 'passflow-reset-password-wrapper'
          : undefined;

  return (
    <LoginScreenShell
      iconId={isError ? 'logo-red' : 'logo'}
      title={title}
      titleTestId={chrome.titleTestId}
      subtitle={chrome.subtitle}
      account={account}
      className={className}
      customCss={chrome.customCss}
      customLogo={chrome.customLogo}
      customLogoAlt={chrome.customLogoAlt}
      removeBranding={chrome.removeBranding}
    >
      {content}
      {antiBot ? <AntiBotCheck {...antiBot} /> : null}
    </LoginScreenShell>
  );
};
