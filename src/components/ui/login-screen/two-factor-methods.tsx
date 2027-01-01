import type { FC } from 'react';
import { Button } from '../button';
import { LoginActionStack, LoginAlert, LoginSecondaryAction } from './shared';
import type { LoginTwoFactorMethodsState } from './types';

/**
 * The other second factors, in the order given: a stack of the outlined buttons the sign-in form uses for its other
 * ways in. The button being switched to is `loading`, not natively disabled, so keyboard focus stays on it.
 */
export const LoginTwoFactorMethods: FC<LoginTwoFactorMethodsState> = ({
  label,
  options,
  busyId,
  error,
  note,
  secondaryAction,
  autoFocus = false,
  testId,
  onSelect,
}) => {
  const busy = busyId !== undefined;

  return (
    <div className='passflow-form passflow-login-screen-cardless' data-testid={testId} aria-busy={busy}>
      <LoginAlert message={error} layout='banner' />
      <LoginActionStack>
        <ul className='passflow-login-screen-method-list' aria-label={label}>
          {options.map(({ id, label: optionLabel }, index) => (
            <li key={id}>
              <Button
                size='big'
                variant='secondary'
                type='button'
                loading={id === busyId}
                disabled={busy && id !== busyId}
                autoFocus={autoFocus && index === 0}
                data-testid={`two-factor-methods-option-${id}`}
                onClick={() => onSelect(id)}
              >
                {optionLabel}
              </Button>
            </li>
          ))}
        </ul>
      </LoginActionStack>
      {note ? <p className='passflow-login-screen-hint'>{note}</p> : null}
      {secondaryAction ? <LoginSecondaryAction action={secondaryAction} disabled={busy} /> : null}
    </div>
  );
};
