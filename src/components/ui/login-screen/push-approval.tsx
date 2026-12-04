import type { FC, FormEvent } from 'react';
import { Button } from '../button';
import { FieldOtp } from '../fields/field-otp';
import { LoginRequestDetails } from './request-details';
import { LoginActionStack, LoginAlert, LoginProgress, useFocusAfterBusy } from './shared';
import type { LoginPushApprovalFormState, LoginPushApprovalState } from './types';

const NUMBER_LENGTH = 6;
const NUMBER_INPUT_ID = 'passflow-push-approval-number';
const ERROR_ID = 'passflow-push-approval-error';

/**
 * Approving a push sign-in request on the browser that received it. The request details come first; approving takes
 * the number the sign-in screen shows, refusing takes nothing. While an answer is in flight everything is locked.
 */
const LoginPushApprovalForm: FC<LoginPushApprovalFormState> = ({
  appName,
  browser,
  os,
  location,
  ip,
  requestedAt,
  number,
  error,
  busy = false,
  testId,
  onNumberChange,
  onApprove,
  onDeny,
}) => {
  const inputRef = useFocusAfterBusy(busy);
  const complete = number.length === NUMBER_LENGTH;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!busy && complete) onApprove();
  };

  const details = [
    { label: 'Application', value: appName },
    { label: 'Browser', value: browser },
    { label: 'Operating system', value: os },
    { label: 'Location', value: location },
    { label: 'IP address', value: ip },
    { label: 'Time', value: requestedAt },
  ];

  return (
    <form className='passflow-form' data-testid={testId} aria-busy={busy} onSubmit={handleSubmit}>
      <div className='passflow-form-container passflow-login-screen-centered'>
        <LoginRequestDetails rows={details} />
        <p className='passflow-login-screen-text passflow-login-screen-centered-text'>
          If you're signing in, enter the number shown on the sign-in screen, then approve. If you aren't, choose This wasn't
          me.
        </p>
        <FieldOtp
          ref={inputRef}
          id={NUMBER_INPUT_ID}
          name='number'
          length={NUMBER_LENGTH}
          value={number}
          onChange={onNumberChange}
          charset='numeric'
          state={busy ? 'disabled' : error ? 'error' : 'default'}
          label='Number from the sign-in screen'
          describedBy={error ? ERROR_ID : undefined}
          autoFocus
        />
        <LoginAlert id={ERROR_ID} message={error} />
      </div>
      {busy ? <LoginProgress message='Sending your answer…' /> : null}
      <LoginActionStack>
        <Button size='big' variant='primary' type='submit' disabled={busy || !complete}>
          Approve
        </Button>
        <Button size='big' variant='warning' type='button' disabled={busy} onClick={onDeny}>
          This wasn't me
        </Button>
      </LoginActionStack>
    </form>
  );
};

export const LoginPushApproval: FC<LoginPushApprovalState> = (state) =>
  state.loading ? (
    <div className='passflow-form'>
      <div className='passflow-form-container passflow-login-screen-centered'>
        <LoginProgress message='Loading the sign-in request…' />
      </div>
    </div>
  ) : (
    <LoginPushApprovalForm {...state} />
  );
