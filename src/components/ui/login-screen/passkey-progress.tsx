import type { FC } from 'react';
import { LoginActionStack, LoginAlert, LoginPasskeyButton } from './shared';
import type { LoginPasskeyProgressState } from './types';

export const LoginPasskeyProgress: FC<LoginPasskeyProgressState> = ({
  working,
  message,
  actionLabel = 'Continue with a passkey',
  error,
  recoverable = false,
  retryLabel = 'Try again',
  testId,
  onAction,
  onRetry,
}) => (
  <div className='passflow-form' data-testid={testId}>
    <div className='passflow-form-container passflow-login-screen-centered'>
      <div className='passflow-login-screen-status' role='status'>
        {working ? <div className='passflow-login-screen-spinner' aria-hidden='true' /> : null}
        <p className='passflow-login-screen-text'>{message}</p>
      </div>
      <LoginAlert message={error} />
    </div>
    {!working && onAction ? (
      <LoginActionStack>
        <LoginPasskeyButton label={actionLabel} onClick={onAction} />
      </LoginActionStack>
    ) : !working && error && recoverable && onRetry ? (
      <LoginActionStack>
        <LoginPasskeyButton label={retryLabel} onClick={onRetry} />
      </LoginActionStack>
    ) : null}
  </div>
);
