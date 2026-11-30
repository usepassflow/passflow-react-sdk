import type { FC } from 'react';
import { useId } from 'react';
import { Button } from '../button';
import { Icon } from '../icon';
import { Switch } from '../switch';
import { LoginAccountHint } from './account-hint';
import { LoginActionStack, LoginAlert, LoginTwoFactorAlternate } from './shared';
import type { LoginTwoFactorPasskeyState } from './types';

/** Asking for a passkey at sign-in. The browser prompt belongs to the caller's `onAction`. */
export const LoginTwoFactorPasskey: FC<LoginTwoFactorPasskeyState> = ({
  account,
  trustDevice,
  phase,
  locked = false,
  alert,
  actionLabel,
  busyLabel,
  alternate,
  secondaryAction,
  autoFocus = false,
  testId,
  onAction,
}) => {
  const alertId = useId();
  const busy = phase !== 'idle';

  return (
    <div className='passflow-form' data-testid={testId} aria-busy={busy}>
      {account || trustDevice || alert ? (
        <div className='passflow-form-container'>
          {account ? <LoginAccountHint prompt={account.prompt} hint={account.hint} /> : null}
          {trustDevice ? (
            <div className='passflow-form-field'>
              <Switch
                label={trustDevice.label}
                checked={trustDevice.checked}
                disabled={busy || locked}
                onChange={(event) => trustDevice.onChange(event.target.checked)}
              />
            </div>
          ) : null}
          <LoginAlert id={alertId} message={alert?.message} tone={alert?.tone} />
        </div>
      ) : null}
      {!locked || secondaryAction ? (
        <LoginActionStack>
          {locked ? null : (
            <Button
              size='big'
              variant='dark'
              type='button'
              className='passflow-button-passkey'
              withIcon
              loading={busy}
              autoFocus={autoFocus}
              aria-describedby={alert ? alertId : undefined}
              onClick={onAction}
            >
              {busy ? null : (
                <Icon id='key' size='small' type='general' className='passflow-button-passkey-icon' decorative matchTextColor />
              )}
              {busy ? busyLabel : actionLabel}
            </Button>
          )}
          {secondaryAction ? (
            <Button size='big' variant='clean' type='button' disabled={busy} onClick={secondaryAction.onClick}>
              {secondaryAction.label}
            </Button>
          ) : null}
        </LoginActionStack>
      ) : null}
      {alternate && !locked ? <LoginTwoFactorAlternate {...alternate} disabled={busy} /> : null}
    </div>
  );
};
