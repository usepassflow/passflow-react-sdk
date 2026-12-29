import type { FC, PropsWithChildren } from 'react';
import { useEffect, useRef } from 'react';
import { cn } from '@/utils';
import { Button } from '../button';
import { Icon } from '../icon';
import { LoginScopeChoices } from './scope-choices';
import type {
  LoginConsentResource,
  LoginScreenAction,
  LoginScreenNotice as LoginScreenNoticeProps,
  LoginSsoConnection,
  LoginTwoFactorCodeAlternate,
} from './types';
import './login-screen.css';

/**
 * `error` is the default; `info` is a neutral note that is not announced as an alert. An `inline` error is a line of
 * text; a `banner` error is a box of its own. `align` is for a card whose content starts at the left edge.
 *
 * `standing` keeps the empty status of an `info` alert in the page. Some screen readers announce only a text that
 * arrives in a status they already know.
 *
 * `detail` is a second line of an error, read out with it.
 */
export const LoginAlert: FC<{
  message?: string | null;
  id?: string;
  tone?: 'error' | 'info';
  layout?: 'inline' | 'banner';
  align?: 'center' | 'start';
  standing?: boolean;
  detail?: string;
  testId?: string;
}> = ({ message, id, tone = 'error', layout = 'inline', align = 'center', standing = false, detail, testId }) => {
  if (!message && !(standing && tone === 'info')) return null;

  if (tone === 'info') {
    return (
      <div
        id={id}
        className={cn('passflow-login-screen-note', { 'passflow-login-screen-note--start': align === 'start' })}
        role='status'
        data-testid={testId}
      >
        {message}
      </div>
    );
  }

  const error = (
    <div
      id={id}
      className={cn('passflow-form-error', {
        'passflow-form-error--banner': layout === 'banner',
        'passflow-form-error--start': align === 'start',
      })}
      role={detail ? undefined : 'alert'}
      data-testid={testId}
    >
      <Icon size='small' id='warning' type='general' className='icon-warning' decorative matchTextColor={layout === 'banner'} />
      <span className='passflow-form-error-text'>{message}</span>
    </div>
  );
  if (!detail) return error;

  return (
    <div className='passflow-login-screen-alert' role='alert'>
      {error}
      <p className='passflow-login-screen-hint'>{detail}</p>
    </div>
  );
};

/** For a code input locked while a request is in flight: gives focus back when the request ends. */
export const useFocusAfterBusy = (busy: boolean) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const wasBusy = useRef(busy);

  useEffect(() => {
    if (wasBusy.current && !busy) inputRef.current?.focus();
    wasBusy.current = busy;
  }, [busy]);

  return inputRef;
};

export const LoginDivider: FC<{ label: string }> = ({ label }) => (
  <div className='passflow-form-divider' aria-hidden='true'>
    <div className='passflow-form-divider__line-left' />
    <span className='passflow-form-divider__text'>{label}</span>
    <div className='passflow-form-divider__line-right' />
  </div>
);

/** `button` keeps the actions to a button's width; `card` spans the card above them, and a big button fills it. */
export const LoginActionStack: FC<PropsWithChildren<{ width?: 'button' | 'card' }>> = ({ width = 'button', children }) => (
  <div className={cn('passflow-login-screen-actions', { 'passflow-login-screen-actions--card': width === 'card' })}>
    {children}
  </div>
);

/**
 * The surface a step puts its fields on. A form error is its last line, and the primary action goes under it.
 * `centered` is for a card of messages.
 */
export const LoginCard: FC<PropsWithChildren<{ centered?: boolean }>> = ({ centered = false, children }) => (
  <div className={cn('passflow-form-container', { 'passflow-login-screen-centered': centered })}>{children}</div>
);

/** One centred line under a step's actions: a sentence, a link, or both. `tight` pulls it up to the buttons. */
export const LoginLinkRow: FC<PropsWithChildren<{ tight?: boolean }>> = ({ tight = false, children }) => (
  <div className={cn('passflow-form-actions', { 'passflow-form-actions--top-space': tight })}>
    <p className='passflow-dont-have-account'>{children}</p>
  </div>
);

/**
 * The link to another second factor, after its sentence. Where the link opens a list in place, `expanded` says whether
 * the list is open.
 */
export const LoginTwoFactorAlternate: FC<
  LoginTwoFactorCodeAlternate & { disabled: boolean; expanded?: boolean; testId?: string }
> = ({ prompt, label, disabled, expanded, testId, onClick }) => (
  <LoginLinkRow>
    {prompt}{' '}
    <Button
      size='small'
      variant='link'
      type='button'
      disabled={disabled}
      aria-expanded={expanded}
      data-testid={testId}
      onClick={onClick}
    >
      {label}
    </Button>
  </LoginLinkRow>
);

/** The quiet way out under a step's primary action: a link on its own line. */
export const LoginSecondaryAction: FC<{ action: LoginScreenAction; disabled?: boolean; testId?: string }> = ({
  action,
  disabled = false,
  testId,
}) => (
  <LoginLinkRow>
    <Button size='small' variant='link' type='button' disabled={disabled} data-testid={testId} onClick={action.onClick}>
      {action.label}
    </Button>
  </LoginLinkRow>
);

/**
 * The big passkey button: a key that takes the label's colour in every theme, then the label. While `loading`, the
 * spinner takes the key's place.
 */
export const LoginPasskeyButton: FC<{
  label: string;
  loading?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  'aria-describedby'?: string;
  onClick: () => void;
}> = ({ label, loading = false, disabled = false, autoFocus = false, 'aria-describedby': describedBy, onClick }) => (
  <Button
    size='big'
    variant='dark'
    type='button'
    className='passflow-button-passkey'
    withIcon
    loading={loading}
    disabled={disabled}
    autoFocus={autoFocus}
    aria-describedby={describedBy}
    onClick={onClick}
  >
    {loading ? null : (
      <Icon id='key' size='small' type='general' className='passflow-button-passkey-icon' decorative matchTextColor />
    )}
    {label}
  </Button>
);

/**
 * A full-width button that carries text and no icon, for an SSO connection: in the social-button styling, or `primary`
 * where it is the one way in. The text shows as written, and one too long for the button ends in an ellipsis.
 */
export const LoginProviderButton: FC<{
  label: string;
  variant?: 'provider' | 'primary';
  loading?: boolean;
  disabled?: boolean;
  onClick: () => void;
}> = ({ label, variant = 'provider', loading = false, disabled = false, onClick }) => (
  <Button size='big' variant={variant} type='button' loading={loading} disabled={disabled} onClick={onClick}>
    <span className={cn('passflow-login-screen-provider-label', { 'passflow-provider-text': variant === 'provider' })}>
      {label}
    </span>
  </Button>
);

/** Provider buttons one under another, spaced like the buttons inside the providers box. */
export const LoginProviderStack: FC<PropsWithChildren> = ({ children }) => (
  <div className='passflow-login-screen-provider-stack'>{children}</div>
);

/**
 * One button for each SSO connection, in the order given. `pendingId` is the one being started: it locks them all.
 * `nameOnly` is for buttons under a line that already says "continue with".
 */
export const LoginConnectionButtons: FC<{
  connections: LoginSsoConnection[];
  variant?: 'provider' | 'primary';
  nameOnly?: boolean;
  pendingId?: string;
  disabled?: boolean;
  onStart: (id: string) => void;
}> = ({ connections, variant, nameOnly = false, pendingId, disabled = false, onStart }) =>
  connections.map(({ id, name }) => (
    <LoginProviderButton
      key={id}
      label={nameOnly ? name : `Continue with ${name}`}
      variant={variant}
      loading={id === pendingId}
      disabled={disabled || (Boolean(pendingId) && id !== pendingId)}
      onClick={() => onStart(id)}
    />
  ));

/** A finished step: the check and its line, announced as a status. */
export const LoginSuccess: FC<{ message: string }> = ({ message }) => (
  <div className='passflow-login-screen-success' role='status'>
    <Icon size='small' id='check' type='general' className='icon-success' decorative />
    <span className='passflow-login-screen-success-text'>{message}</span>
  </div>
);

export const LoginProgress: FC<{ message: string }> = ({ message }) => (
  <div className='passflow-login-screen-status' role='status' aria-live='polite'>
    <div className='passflow-login-screen-spinner passflow-login-screen-spinner--small' aria-hidden='true' />
    <p className='passflow-login-screen-text passflow-login-screen-centered-text'>{message}</p>
  </div>
);

/** The resources an approval gives access to: each name with its address. */
export const LoginResources: FC<{ resources: LoginConsentResource[] }> = ({ resources }) => (
  <div className='passflow-consent-resources' data-testid='access-resources'>
    <p id='passflow-consent-resources-label' className='passflow-login-screen-text'>
      It will connect to
    </p>
    <ul className='passflow-consent-scopes' aria-labelledby='passflow-consent-resources-label'>
      {resources.map(({ uri, name }) => (
        <li key={uri} className='passflow-consent-scope'>
          {name ? <p className='passflow-login-screen-text'>{name}</p> : null}
          <p className='passflow-consent-scope-description passflow-consent-resource-uri'>{uri}</p>
        </li>
      ))}
    </ul>
  </div>
);

export const LoginScreenNotice: FC<LoginScreenNoticeProps> = ({
  code,
  appName,
  message,
  codeTestId,
  appNameTestId,
  resources,
  choices,
}) => (
  <div className='passflow-login-screen-notice' role='note'>
    {code ? (
      <div className='passflow-login-screen-code' data-testid={codeTestId}>
        {code}
      </div>
    ) : null}
    {appName ? (
      <p className='passflow-login-screen-text passflow-login-screen-centered-text'>
        <span className='passflow-login-screen-app-name' data-testid={appNameTestId}>
          {appName}
        </span>{' '}
        {message}
      </p>
    ) : null}
    {resources?.length ? <LoginResources resources={resources} /> : null}
    {choices ? <LoginScopeChoices {...choices} /> : null}
  </div>
);
