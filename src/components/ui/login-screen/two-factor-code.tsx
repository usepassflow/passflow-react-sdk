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

/** The longest authenticator code a server issues. */
const TOTP_MAX_DIGITS = 8;

/** What differs between the two codes typed as text. A recovery code is letters and digits of no fixed length. */
const TEXT_FIELDS = {
  recovery: {
    name: 'recovery_code',
    inputMode: undefined,
    autoComplete: 'off',
    autoCapitalize: 'characters',
    clean: (value: string) => value,
  },
  'totp-any-length': {
    name: 'code',
    inputMode: 'numeric',
    autoComplete: 'one-time-code',
    autoCapitalize: 'off',
    // Digits only, cut after the cleaning: a code pasted as "1234 5678" keeps all its digits.
    clean: (value: string) => value.replace(/\D/g, '').slice(0, TOTP_MAX_DIGITS),
  },
} as const;

type LoginTwoFactorCodeProps = LoginTwoFactorCodeState & {
  /** Id of the real `<input>`, for a page whose field has a known id. Default: a generated one. */
  fieldId?: string;
  /** `card` spans Verify across the card above it. Default `button`. */
  actionWidth?: 'button' | 'card';
};

/**
 * Asking for a second factor at sign-in: the trust switch above the card when the state has it, and code boxes or a
 * text field inside it. A code the server sent also gets a resend button with its countdown. The account is a line of
 * the screen's heading. The screen owns no code: a submit on the last digit belongs to the caller's `onCodeChange`.
 */
export const LoginTwoFactorCode: FC<LoginTwoFactorCodeProps> = ({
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
  fieldId,
  actionWidth,
  onCodeChange,
  onSubmit,
}) => {
  const generatedId = useId();
  const inputId = fieldId ?? generatedId;
  const noteId = `${inputId}-note`;
  const alertId = `${inputId}-alert`;
  const inputRef = useFocusAfterBusy(busy);
  const disabled = busy || locked;
  const waits = busy || Boolean(resend?.locksStep && resend.busy);
  const isError = alert?.tone === 'error';
  const describedBy = [note ? noteId : null, alert ? alertId : null].filter(Boolean).join(' ') || undefined;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (canSubmit && !disabled && !waits) onSubmit();
  };

  return (
    <form className='passflow-form' data-testid={testId} aria-busy={busy} onSubmit={handleSubmit}>
      {/* Above the code: the code can submit itself on its last digit. */}
      <LoginTwoFactorContext trustDevice={trustDevice} note={note} noteId={noteId} disabled={disabled} />
      <div className='passflow-form-container'>
        {factor.type === 'totp' || factor.type === 'sent' ? (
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
              name={TEXT_FIELDS[factor.type].name}
              inputMode={TEXT_FIELDS[factor.type].inputMode}
              autoCapitalize={TEXT_FIELDS[factor.type].autoCapitalize}
              autoComplete={TEXT_FIELDS[factor.type].autoComplete}
              autoCorrect='off'
              spellCheck={false}
              placeholder={factor.type === 'recovery' ? factor.placeholder : undefined}
              className='passflow-login-screen-code-input'
              value={code}
              disabled={disabled}
              autoFocus={autoFocus && !disabled}
              aria-invalid={isError}
              aria-describedby={describedBy}
              isError={isError}
              onChange={(event) => onCodeChange(TEXT_FIELDS[factor.type].clean(event.target.value))}
            />
          </div>
        )}
        <LoginAlert id={alertId} message={alert?.message} tone={alert?.tone} layout='banner' />
      </div>
      {locked ? null : (
        <LoginActionStack width={actionWidth}>
          <Button size='big' variant='primary' type='submit' disabled={waits || !canSubmit}>
            {busy ? busyLabel : submitLabel}
          </Button>
          {resend && factor.type === 'sent' ? (
            <EmailCodeResendButton key={resend.restartKey} {...resend} locked={busy} onResend={resend.onResend} />
          ) : null}
        </LoginActionStack>
      )}
      {alternate && !locked ? <LoginTwoFactorAlternate {...alternate} disabled={waits} /> : null}
      {secondaryAction ? <LoginSecondaryAction action={secondaryAction} disabled={waits} /> : null}
    </form>
  );
};
