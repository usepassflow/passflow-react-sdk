import type { FC } from 'react';
import type { LoginTwoFactorCodeAccount } from './types';
import './login-screen.css';

/** Names the account a sign-in belongs to: the caller's `prompt`, then the hint the server masked. */
export const LoginAccountHint: FC<LoginTwoFactorCodeAccount> = ({ prompt, hint }) => (
  <p className='passflow-login-screen-hint'>
    {prompt} <strong className='passflow-login-screen-app-name'>{hint}</strong>
  </p>
);
