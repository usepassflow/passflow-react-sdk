import type { FC, FormEvent } from 'react';
import { useState } from 'react';
import { cn } from '@/utils';
import { Button } from '../button';
import { FieldText } from '../fields/field-text';
import { LoginActionStack, LoginAlert, LoginProviderButton, useFocusAfterBusy } from './shared';
import type { LoginScreenAction, LoginSsoEmailState, LoginSsoPickerState, LoginSsoState } from './types';

const INPUT_ID = 'sso-email';
const EMAIL_ERROR_ID = 'sso-email-error';

const SecondaryAction: FC<{ action?: LoginScreenAction; busy: boolean }> = ({ action, busy }) =>
  action ? (
    <Button size='big' variant='clean' type='button' disabled={busy} onClick={action.onClick}>
      {action.label}
    </Button>
  ) : null;

/**
 * The SSO email step. The field takes focus when the step opens and gets it back when a lookup ends. The browser
 * checks the address as it does for the sign-in form's own email field; the server's answer shows under the field.
 */
const LoginSsoEmail: FC<LoginSsoEmailState> = ({
  label,
  submitLabel,
  busy = false,
  error,
  secondaryAction,
  testId,
  onSubmit,
}) => {
  const [email, setEmail] = useState('');
  const inputRef = useFocusAfterBusy(busy);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = email.trim();
    if (!busy && trimmed) onSubmit(trimmed);
  };

  return (
    <form className='passflow-form' data-testid={testId} aria-busy={busy} onSubmit={handleSubmit}>
      <div className='passflow-form-container'>
        <div className='passflow-form-field'>
          <div className='passflow-form-field__header'>
            <label htmlFor={INPUT_ID} className={cn('passflow-field-label', { 'passflow-field-label--error': Boolean(error) })}>
              {label}
            </label>
          </div>
          <FieldText
            ref={inputRef}
            id={INPUT_ID}
            name='email'
            type='email'
            autoComplete='email'
            value={email}
            disabled={busy}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? EMAIL_ERROR_ID : undefined}
            isError={Boolean(error)}
            autoFocus
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>
        <LoginAlert id={EMAIL_ERROR_ID} message={error} />
      </div>
      <LoginActionStack>
        <Button size='big' variant='primary' type='submit' loading={busy} disabled={!busy && email.trim().length === 0}>
          {submitLabel}
        </Button>
        <SecondaryAction action={secondaryAction} busy={busy} />
      </LoginActionStack>
    </form>
  );
};

/** The SSO picker: the connections in the order given, each a button that starts it. */
const LoginSsoPicker: FC<LoginSsoPickerState> = ({
  label,
  connections,
  busy = false,
  error,
  secondaryAction,
  testId,
  onSelect,
}) => (
  <div className='passflow-form' data-testid={testId} aria-busy={busy}>
    <div className='passflow-form-container'>
      <ul className='passflow-login-screen-provider-stack' aria-label={label}>
        {connections.map(({ id, name }) => (
          <li key={id}>
            <LoginProviderButton label={name} disabled={busy} onClick={() => onSelect(id)} />
          </li>
        ))}
      </ul>
      <LoginAlert message={error} />
    </div>
    {secondaryAction ? (
      <LoginActionStack>
        <SecondaryAction action={secondaryAction} busy={busy} />
      </LoginActionStack>
    ) : null}
  </div>
);

export const LoginSso: FC<LoginSsoState> = (state) =>
  state.step === 'email' ? <LoginSsoEmail {...state} /> : <LoginSsoPicker {...state} />;
