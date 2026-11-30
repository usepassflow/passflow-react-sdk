import type { FC } from 'react';
import { Button } from '../button';
import { LoginActionStack, LoginAlert } from './shared';
import type { LoginTwoFactorMethodsState } from './types';

/**
 * The other second factors, in the order given. The row being switched to is `loading`, not natively disabled, so
 * keyboard focus stays on it.
 */
export const LoginTwoFactorMethods: FC<LoginTwoFactorMethodsState> = ({
  label,
  options,
  busyId,
  error,
  secondaryAction,
  autoFocus = false,
  testId,
  onSelect,
}) => {
  const busy = busyId !== undefined;

  return (
    <div className='passflow-form' data-testid={testId} aria-busy={busy}>
      <div className='passflow-form-container'>
        <ul className='passflow-login-screen-provider-stack' aria-label={label}>
          {options.map(({ id, label: optionLabel, description }, index) => (
            <li key={id}>
              <Button
                size='big'
                variant='option'
                type='button'
                loading={id === busyId}
                disabled={busy && id !== busyId}
                description={description}
                autoFocus={autoFocus && index === 0}
                data-testid={`two-factor-methods-option-${id}`}
                onClick={() => onSelect(id)}
              >
                {optionLabel}
              </Button>
            </li>
          ))}
        </ul>
        <LoginAlert message={error} />
      </div>
      {secondaryAction ? (
        <LoginActionStack>
          <Button size='big' variant='clean' type='button' disabled={busy} onClick={secondaryAction.onClick}>
            {secondaryAction.label}
          </Button>
        </LoginActionStack>
      ) : null}
    </div>
  );
};
