import type { FC } from 'react';
import { LoginProgress, LoginSecondaryAction, LoginTwoFactorAlternate } from './shared';
import type { LoginTwoFactorPushState } from './types';

const formatCountdown = (seconds: number) => {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

/** `482190` as `482` and `190`: two groups are easier to read off one screen and type on another. */
const halvesOf = (number: string) => {
  const half = Math.ceil(number.length / 2);
  return [number.slice(0, half), number.slice(half)] as const;
};

/**
 * Waiting while the user approves the sign-in on another browser. There is no field, so no card: the number to type
 * there, how long the request lives, and the ways out share one column. The account is a line of the screen's heading.
 */
export const LoginTwoFactorPush: FC<LoginTwoFactorPushState> = ({
  number,
  secondsLeft,
  phase,
  alternate,
  secondaryAction,
  testId,
}) => {
  const verifying = phase === 'verifying';
  const [head, tail] = halvesOf(number);

  return (
    <div className='passflow-form passflow-login-screen-cardless' data-testid={testId} aria-busy={verifying}>
      <div className='passflow-login-screen-push'>
        <p className='passflow-login-screen-text passflow-login-screen-centered-text'>
          We sent a sign-in request to your other browser. Enter this number there to approve it.
        </p>
        <div
          className='passflow-login-screen-push-number'
          role='img'
          aria-label={`Number to enter: ${number.split('').join(' ')}`}
        >
          <span className='passflow-login-screen-push-number-group'>{head}</span>
          {tail ? <span className='passflow-login-screen-push-number-group'>{tail}</span> : null}
        </div>
        <div className='passflow-login-screen-push-countdown' role='timer' aria-live='off'>
          Expires in {formatCountdown(secondsLeft)}
        </div>
        <LoginProgress message={verifying ? 'Finishing sign-in…' : 'Waiting for your approval…'} />
      </div>
      {alternate ? <LoginTwoFactorAlternate {...alternate} disabled={verifying} /> : null}
      {secondaryAction ? <LoginSecondaryAction action={secondaryAction} disabled={verifying} /> : null}
    </div>
  );
};
