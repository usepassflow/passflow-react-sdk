import { forwardRef, useId } from 'react';
import { Button } from '../button';
import { FieldOtp } from '../fields/field-otp';
import { Icon } from '../icon';
import { LoginAlert } from './shared';

export type LoginSentCodeCardProps = {
  /** Where the code went. Pressing it leads back to change it. */
  address?: { kind: 'email' | 'phone'; value: string; onEdit: () => void };
  /** Number of digits in the code. */
  length: number;
  code: string;
  /** Marks the code invalid and shows this text under it. */
  error?: string;
  autoFocus?: boolean;
  onCodeChange: (code: string) => void;
};

/**
 * The card of a passwordless sign-in that waits for an emailed or texted code. It owns no code: a submit on the last
 * digit belongs to the caller's `onCodeChange`. Its ref is the code's `<input>`, so the caller can move the focus there.
 */
export const LoginSentCodeCard = forwardRef<HTMLInputElement, LoginSentCodeCardProps>(function LoginSentCodeCard(
  { address, length, code, error, autoFocus = false, onCodeChange },
  ref,
) {
  const inputId = useId();
  const errorId = `${inputId}-error`;

  return (
    <div className='passflow-verify-otp-container'>
      {address ? (
        <Button
          size='big'
          type='button'
          variant='outlined'
          className='passflow-verify-otp-button'
          withIcon
          onClick={address.onEdit}
        >
          <Icon id={address.kind === 'email' ? 'mail' : 'phone'} type='general' size='small' />
          {address.value}
          <Icon id='edit' type='general' size='small' className='passflow-verify-otp-button-icon' />
        </Button>
      ) : null}
      <div id='otp-wrapper' className='passflow-verify-otp-wrapper'>
        <FieldOtp
          ref={ref}
          id={inputId}
          name='otp'
          length={length}
          value={code}
          onChange={onCodeChange}
          state={error ? 'error' : 'default'}
          label='Verification code'
          describedBy={error ? errorId : undefined}
          autoFocus={autoFocus}
        />
        <LoginAlert id={errorId} message={error} layout='banner' />
      </div>
    </div>
  );
});
