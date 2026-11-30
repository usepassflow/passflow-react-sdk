import type { FC } from 'react';
import { useId } from 'react';
import { Button } from '../button';
import { Icon } from '../icon';
import { LoginActionStack, LoginAlert, LoginTwoFactorAlternate, LoginTwoFactorSecondaryAction } from './shared';
import { LoginTwoFactorContext } from './two-factor-context';
import type { LoginTwoFactorPasskeyState } from './types';

/**
 * Asking for a passkey at sign-in. There is no field, so no card: the switch, the message and the button share one
 * column. The account is a line of the screen's heading. The browser prompt belongs to the caller's `onAction`.
 */
export const LoginTwoFactorPasskey: FC<LoginTwoFactorPasskeyState> = ({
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
    <div className='passflow-form passflow-login-screen-cardless' data-testid={testId} aria-busy={busy}>
      <LoginTwoFactorContext trustDevice={trustDevice} disabled={busy || locked} />
      <LoginAlert id={alertId} message={alert?.message} tone={alert?.tone} layout='banner' />
      {locked ? null : (
        <LoginActionStack>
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
        </LoginActionStack>
      )}
      {alternate && !locked ? <LoginTwoFactorAlternate {...alternate} disabled={busy} /> : null}
      {secondaryAction ? <LoginTwoFactorSecondaryAction action={secondaryAction} disabled={busy} /> : null}
    </div>
  );
};
