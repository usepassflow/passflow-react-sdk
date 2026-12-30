import type { FC } from 'react';
import { VisuallyHidden } from '../visually-hidden';
import { LoginActionStack, LoginAlert, LoginConnectionButtons, LoginProviderStack } from './shared';
import type { LoginSsoState } from './types';

/** SSO as the only way in: one button for each connection. A single one looks like the form's "Sign In" button. */
export const LoginSso: FC<LoginSsoState> = ({ connections, pendingId, error, testId, onStart }) => (
  <div className='passflow-form' data-testid={testId} aria-busy={Boolean(pendingId)}>
    <VisuallyHidden live>{pendingId ? 'Signing in…' : ''}</VisuallyHidden>
    {/* No card here, so the error goes into the buttons' column to be no wider than they are. */}
    <LoginActionStack>
      <LoginAlert message={error} />
      <LoginProviderStack>
        <LoginConnectionButtons
          connections={connections}
          variant={connections.length === 1 ? 'primary' : 'provider'}
          pendingId={pendingId}
          onStart={onStart}
        />
      </LoginProviderStack>
    </LoginActionStack>
  </div>
);
