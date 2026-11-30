import type { FC } from 'react';
import { Button } from '../button';
import { LoginActionStack, LoginAlert, LoginCard, LoginSecondaryAction } from './shared';
import type { LoginSignOutState } from './types';

/**
 * Confirming a sign-out, laid out like the sign-in step: the primary action under where the card goes, and Cancel as
 * the link under it. There is no field, so the card is drawn only for an error, which is its one line. Who is signed
 * in is the screen's subtitle.
 */
export const LoginSignOut: FC<LoginSignOutState> = ({
  busy = false,
  error,
  confirmLabel = 'Sign out',
  busyLabel = 'Signing out…',
  cancelLabel = 'Cancel',
  testId,
  confirmTestId,
  cancelTestId,
  onConfirm,
  onCancel,
}) => (
  <div className='passflow-form' data-testid={testId} aria-busy={busy}>
    {error ? (
      <LoginCard>
        <LoginAlert message={error} />
      </LoginCard>
    ) : null}
    <LoginActionStack>
      <Button size='big' variant='primary' type='button' loading={busy} data-testid={confirmTestId} onClick={onConfirm}>
        {busy ? busyLabel : confirmLabel}
      </Button>
    </LoginActionStack>
    <LoginSecondaryAction action={{ label: cancelLabel, onClick: onCancel }} disabled={busy} testId={cancelTestId} />
  </div>
);
