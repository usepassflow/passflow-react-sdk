import type { FC } from 'react';
import { Button } from '../button';
import { Icon } from '../icon';
import { Link } from '../link';
import { LoginActionStack, LoginAlert, LoginLinkRow, LoginProgress, LoginSuccess } from './shared';
import type { LoginStatusState } from './types';

export const LoginStatus: FC<LoginStatusState> = ({
  tone,
  infoIcon = 'mail',
  message,
  detail,
  error,
  recoverable = false,
  retryLabel = 'Try again',
  testId,
  onRetry,
  primaryAction,
  secondaryAction,
  link,
}) => {
  const busy = primaryAction?.busy ?? false;
  const canRetry = !primaryAction && tone === 'error' && recoverable && Boolean(onRetry);

  return (
    <div className='passflow-form' data-testid={testId} aria-busy={busy || undefined}>
      <div className='passflow-form-container passflow-login-screen-centered'>
        {tone === 'working' ? (
          <LoginProgress message={message} />
        ) : tone === 'success' ? (
          <LoginSuccess message={message} />
        ) : tone === 'info' ? (
          <div className='passflow-login-screen-info' role='status'>
            <Icon
              size='big'
              id={infoIcon === 'info' ? 'info-circle' : 'mail'}
              type='general'
              className='passflow-login-screen-info-icon'
              matchTextColor
              decorative
            />
            <p className='passflow-login-screen-text passflow-login-screen-centered-text'>{message}</p>
          </div>
        ) : (
          <LoginAlert message={message} detail={detail} />
        )}
        {detail && tone !== 'error' ? <p className='passflow-login-screen-hint'>{detail}</p> : null}
        <LoginAlert message={error} />
      </div>
      {primaryAction || canRetry || secondaryAction ? (
        <LoginActionStack>
          {primaryAction ? (
            <Button size='big' variant='primary' type='button' disabled={busy} onClick={primaryAction.onClick}>
              {primaryAction.label}
            </Button>
          ) : canRetry ? (
            <Button size='big' variant='primary' type='button' autoFocus onClick={onRetry}>
              {retryLabel}
            </Button>
          ) : null}
          {secondaryAction ? (
            <Button size='big' variant='clean' type='button' disabled={busy} onClick={secondaryAction.onClick}>
              {secondaryAction.label}
            </Button>
          ) : null}
        </LoginActionStack>
      ) : null}
      {link ? (
        <LoginLinkRow>
          {link.prompt}{' '}
          <Link to={link.to} search={link.search} className='passflow-link'>
            {link.label}
          </Link>
        </LoginLinkRow>
      ) : null}
    </div>
  );
};
