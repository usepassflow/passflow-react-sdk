import type { FC, FormEvent } from 'react';
import { useId } from 'react';
import { cn } from '@/utils';
import { Button } from '../button';
import { FieldOtp } from '../fields/field-otp';
import { FieldText } from '../fields/field-text';
import { EmailCodeResendButton } from './email-code';
import { LoginActionStack, LoginAlert, LoginSecondaryAction, LoginTwoFactorAlternate, useFocusAfterBusy } from './shared';
import { LoginTwoFactorContext } from './two-factor-context';
import type { LoginTwoFactorCodeState } from './types';

/**
 * Asking for a second factor at sign-in: the trust switch above the card when the state has it, and code boxes or a
 * recovery code field inside it. A code the server sent also gets a resend button with its countdown. The account is
 * a line of the screen's heading. The screen owns no code: a submit on the last digit belongs to the caller's
 * `onCodeChange`.
 */
export const LoginTwoFactorCode: FC<LoginTwoFactorCodeState> = ({
  factor,
  label,
  code,
  trustDevice,
  note,
  busy = false,
  canSubmit,
  locked = false,
  alert,
  submitLabel,
  busyLabel,
  alternate,
  resend,
  secondaryAction,
  autoFocus = false,
  testId,
  onCodeChange,
  onSubmit,
}) => {
  const inputId = useId();
  const noteId = `${inputId}-note`;
  const alertId = `${inputId}-alert`;
  const inputRef = useFocusAfterBusy(busy);
  const disabled = busy || locked;
  const isError = alert?.tone === 'error';
  const describedBy = [note ? noteId : null, alert ? alertId : null].filter(Boolean).join(' ') || undefined;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (canSubmit && !disabled) onSubmit();
  };

  return (
    <form className='passflow-form' data-testid={testId} aria-busy={busy} onSubmit={handleSubmit}>
      {/* Above the code: the code can submit itself on its last digit. */}
      <LoginTwoFactorContext trustDevice={trustDevice} note={note} noteId={noteId} disabled={disabled} />
      <div className='passflow-form-container'>
        {factor.type !== 'recovery' ? (
          <div className='passflow-verify-otp-wrapper'>
            <FieldOtp
              ref={inputRef}
              id={inputId}
              name='code'
              length={factor.digits}
              value={code}
              onChange={onCodeChange}
              state={disabled ? 'disabled' : isError ? 'error' : 'default'}
              label={label}
              describedBy={describedBy}
              autoFocus={autoFocus && !disabled}
            />
          </div>
        ) : (
          <div className='passflow-form-field'>
            <label htmlFor={inputId} className={cn('passflow-field-label', isError && 'passflow-field-label--error')}>
              {label}
            </label>
            <FieldText
              ref={inputRef}
              id={inputId}
              name='recovery_code'
              autoCapitalize='characters'
              autoComplete='off'
              autoCorrect='off'
              spellCheck={false}
              placeholder={factor.placeholder}
              className='passflow-login-screen-code-input'
              value={code}
              disabled={disabled}
              autoFocus={autoFocus && !disabled}
              aria-invalid={isError}
              aria-describedby={describedBy}
              isError={isError}
              onChange={(event) => onCodeChange(event.target.value)}
            />
          </div>
        )}
        <LoginAlert id={alertId} message={alert?.message} tone={alert?.tone} layout='banner' />
      </div>
      {locked ? null : (
        <LoginActionStack>
          <Button size='big' variant='primary' type='submit' disabled={busy || !canSubmit}>
            {busy ? busyLabel : submitLabel}
          </Button>
          {resend && factor.type === 'sent' ? (
            <EmailCodeResendButton key={resend.restartKey} {...resend} locked={busy} onResend={resend.onResend} />
          ) : null}
        </LoginActionStack>
      )}
      {alternate && !locked ? <LoginTwoFactorAlternate {...alternate} disabled={busy} /> : null}
      {secondaryAction ? <LoginSecondaryAction action={secondaryAction} disabled={busy} /> : null}
    </form>
  );
};
