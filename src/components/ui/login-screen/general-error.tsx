import type { FC } from 'react';
import { LoginStatus } from './status';
import type { LoginGeneralErrorState } from './types';

/** An error that ends the flow, on the card of every other error. A message the title already says is left out. */
export const LoginGeneralError: FC<LoginGeneralErrorState & { title: string }> = ({
  title,
  message,
  actionLabel = 'Go back',
  testId,
  onAction,
  detail = onAction ? 'Go back to start again.' : undefined,
}) => {
  const ownMessage = message && message !== title ? message : undefined;

  return (
    <LoginStatus
      kind='status'
      tone='error'
      message={ownMessage ?? detail ?? 'Try again later.'}
      detail={ownMessage ? detail : undefined}
      primaryAction={onAction && { label: actionLabel, onClick: onAction }}
      testId={testId}
    />
  );
};
