import type { FC } from 'react';
import { VisuallyHidden } from '../visually-hidden';
import { LoginAlert, LoginConnectionButtons, LoginProviderStack } from './shared';
import type { LoginSsoState } from './types';

/** SSO as the only way in: one button for each connection, placed like the social buttons of the sign-in form. */
export const LoginSso: FC<LoginSsoState> = ({ connections, pendingId, error, testId, onStart }) => (
  <div className='passflow-form' data-testid={testId} aria-busy={Boolean(pendingId)}>
    <VisuallyHidden live>{pendingId ? 'Signing in…' : ''}</VisuallyHidden>
    <LoginAlert message={error} />
    <div className='passflow-form-providers'>
      <LoginProviderStack>
        <LoginConnectionButtons connections={connections} pendingId={pendingId} onStart={onStart} />
      </LoginProviderStack>
    </div>
  </div>
);
