import type { FC } from 'react';
import { Button } from '../button';
import { Icon } from '../icon';
import { LoginActionStack, LoginAlert, LoginProgress, LoginScreenNotice } from './shared';
import type { LoginDeviceApprovalState } from './types';

export const LoginDeviceApproval: FC<LoginDeviceApprovalState> = ({
  code,
  resources,
  scopes,
  identity,
  busy = false,
  error,
  actionLabel = 'Approve this device',
  busyLabel = 'Approving…',
  testId,
  actionTestId,
  codeTestId,
  onApprove,
}) => (
  <div className='passflow-form' data-testid={testId} aria-busy={busy}>
    <LoginScreenNotice code={code} codeTestId={codeTestId} resources={resources} scopes={scopes} />
    <div className='passflow-form-container passflow-login-screen-centered'>
      <div className='passflow-login-screen-success' role='status' aria-live='polite'>
        <Icon size='small' id='check' type='general' className='icon-success' decorative />
        <p className='passflow-login-screen-text'>
          {identity ? (
            <>
              Signed in as <strong className='passflow-login-screen-app-name'>{identity}</strong>.
            </>
          ) : (
            'Signed in successfully.'
          )}
        </p>
      </div>
      <LoginAlert message={error} />
    </div>
    {busy ? <LoginProgress message={busyLabel} /> : null}
    <LoginActionStack width='card'>
      <Button
        size='big'
        variant='primary'
        type='button'
        autoFocus={!busy}
        data-testid={actionTestId}
        disabled={busy}
        onClick={onApprove}
      >
        {busy ? busyLabel : actionLabel}
      </Button>
    </LoginActionStack>
  </div>
);
