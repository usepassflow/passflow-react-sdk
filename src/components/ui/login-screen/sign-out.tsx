import type { FC } from 'react';
import { Button } from '../button';
import { LoginActionStack, LoginAlert, LoginCard, LoginSecondaryAction } from './shared';
import type { LoginSignOutState } from './types';

/**
 * Confirming a sign-out, built like the sign-in step: the card ends with the error line and holds the primary
 * action, and Cancel is the link under it. Who is signed in is the screen's subtitle.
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
    <LoginCard>
      <LoginAlert message={error} />
      <LoginActionStack>
        <Button size='big' variant='primary' type='button' loading={busy} data-testid={confirmTestId} onClick={onConfirm}>
          {busy ? busyLabel : confirmLabel}
        </Button>
      </LoginActionStack>
    </LoginCard>
    <LoginSecondaryAction action={{ label: cancelLabel, onClick: onCancel }} disabled={busy} testId={cancelTestId} />
  </div>
);
