import type { FC } from 'react';
import { Button } from '../button';
import { LoginActionStack, LoginAlert } from './shared';
import type { LoginSignOutState } from './types';

export const LoginSignOut: FC<LoginSignOutState> = ({
  account,
  busy = false,
  error,
  confirmLabel = 'Sign out',
  busyLabel = 'Signing out…',
  cancelLabel = 'Cancel',
  testId,
  confirmTestId,
  cancelTestId,
  accountTestId,
  onConfirm,
  onCancel,
}) => (
  <div className='passflow-form' data-testid={testId} aria-busy={busy}>
    {account || error ? (
      <div className='passflow-form-container passflow-login-screen-centered'>
        {account ? (
          <p className='passflow-login-screen-text passflow-login-screen-centered-text'>
            Signed in as{' '}
            <strong className='passflow-login-screen-app-name' data-testid={accountTestId}>
              {account}
            </strong>
          </p>
        ) : null}
        <LoginAlert message={error} />
      </div>
    ) : null}
    <LoginActionStack>
      <Button size='big' variant='primary' type='button' loading={busy} data-testid={confirmTestId} onClick={onConfirm}>
        {busy ? busyLabel : confirmLabel}
      </Button>
      <Button size='big' variant='clean' type='button' disabled={busy} data-testid={cancelTestId} onClick={onCancel}>
        {cancelLabel}
      </Button>
    </LoginActionStack>
  </div>
);
