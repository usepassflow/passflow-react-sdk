import { phone } from 'phone';
import type { FC, FormEvent } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { cn, emailRegex } from '@/utils';
import { Button } from '../button';
import { FieldPhone } from '../fields/field-phone';
import { FieldText } from '../fields/field-text';
import { LoginActionStack, LoginAlert, LoginCard, LoginPasskeyButton, LoginSecondaryAction, LoginSuccess } from './shared';
import type {
  LoginAccountRecoveryAdvice,
  LoginAccountRecoveryField,
  LoginAccountRecoveryOption,
  LoginAccountRecoveryOwnLogin,
  LoginAccountRecoveryProvider,
  LoginAccountRecoveryState,
  LoginAccountRecoveryView,
} from './types';
import './login-screen.css';

type StepProps<Step extends LoginAccountRecoveryView['step']> = Omit<LoginAccountRecoveryState, 'kind' | 'view'> & {
  view: Extract<LoginAccountRecoveryView, { step: Step }>;
};

const FIELDS: Record<LoginAccountRecoveryField, { label: string; switchLabel: string; autoComplete: string }> = {
  email: { label: 'Email', switchLabel: 'Use an email address', autoComplete: 'email' },
  phone: { label: 'Phone number', switchLabel: 'Use a phone number', autoComplete: 'tel' },
  username: { label: 'Username', switchLabel: 'Use a username', autoComplete: 'username' },
  email_or_username: {
    label: 'Email or username',
    switchLabel: 'Use an email or username',
    autoComplete: 'username',
  },
};

const OPTIONS: Record<LoginAccountRecoveryOption, { label: string; description?: string }> = {
  email_code: { label: 'Email me a code' },
  recovery_code: { label: 'Use a recovery code', description: 'One of the codes you saved' },
  admin_request: { label: 'Ask an administrator', description: 'We tell them that you need help' },
  admin_token: { label: 'I have a token from an administrator' },
};

/** What is wrong with the typed value, or the value to send. */
const checkIdentity = (field: LoginAccountRecoveryField, typed: string): { problem: string } | { value: string } => {
  const value = typed.trim();
  if (!value) return { problem: `${FIELDS[field].label} is required` };
  if (field === 'email' && !emailRegex.test(value)) return { problem: 'Invalid email' };
  if (field !== 'phone') return { value };
  const { phoneNumber } = phone(value);
  return phoneNumber ? { value: phoneNumber } : { problem: 'Invalid phone number' };
};

const AdviceList: FC<{ advice: LoginAccountRecoveryAdvice }> = ({ advice }) => (
  <ul className='passflow-login-screen-recovery-advice'>
    {advice.passkey ? <li>Lost a passkey: log in and remove it in your profile.</li> : null}
    {advice.password ? <li>Lost a password: use Forgot password.</li> : null}
    {advice.provider ? <li>A Google or other provider login you no longer trust: ask us to remove it.</li> : null}
  </ul>
);

const CodesGoOn = () => <p>Codes and links to your verified email or phone go on working where the app offers them.</p>;

/** The words of the first step. The set-up step opens the same ones, under its own line about the codes. */
const FirstWords: FC<{ advice: LoginAccountRecoveryAdvice; id?: string; saysCodesGoOn?: boolean }> = ({
  advice,
  id,
  saysCodesGoOn = false,
}) => (
  <div id={id} className='passflow-login-screen-recovery-text'>
    <p>
      Use this only if you can't log in in any way. Your old passkeys, security keys and password, and logins with Google or
      another provider, will stop working.
    </p>
    {saysCodesGoOn ? <CodesGoOn /> : null}
    <p>Can you still log in another way? Then don't do this.</p>
    {advice.passkey || advice.password || advice.provider ? <AdviceList advice={advice} /> : null}
  </div>
);

/** A step opens on its text, so it is read before the buttons under it. */
const useFocusOnOpen = () => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return ref;
};

/** Remounted for each kind of login, so each opens empty. */
const IdentityField: FC<{
  id: string;
  field: LoginAccountRecoveryField;
  autoFocus: boolean;
  disabled: boolean;
  problem: string | null;
  onChange: (value: string) => void;
}> = ({ id, field, autoFocus, disabled, problem, onChange }) => {
  const { label, autoComplete } = FIELDS[field];
  const problemId = `${id}-problem`;
  const shared = {
    id,
    name: field,
    autoComplete,
    autoFocus,
    disabled,
    isError: Boolean(problem),
    'aria-invalid': Boolean(problem),
    'aria-describedby': problem ? problemId : undefined,
  };

  return (
    <div className='passflow-form-field'>
      <label htmlFor={id} className={cn('passflow-field-label', { 'passflow-field-label--error': Boolean(problem) })}>
        {label}
      </label>
      {field === 'phone' ? (
        <FieldPhone {...shared} ref={null} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <FieldText
          {...shared}
          type={field === 'email' ? 'email' : 'text'}
          autoCapitalize='none'
          spellCheck={false}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      <LoginAlert id={problemId} message={problem} />
    </div>
  );
};

const WhoStep: FC<StepProps<'who'>> = ({ view, busy = false, error, testId }) => {
  const { field, advice, otherFields = [], onField, onSubmit, onBackToLogin } = view;
  const fieldId = useId();
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [switched, setSwitched] = useState(false);

  const change = (value: string) => {
    setTyped(value);
    setProblem(null);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const checked = checkIdentity(field, typed);
    if ('value' in checked) {
      onSubmit(checked.value);
      return;
    }
    setProblem(checked.problem);
    event.currentTarget.querySelector('input')?.focus();
  };

  return (
    <form className='passflow-form' data-testid={testId} aria-busy={busy} noValidate onSubmit={submit}>
      <LoginCard>
        <FirstWords advice={advice} saysCodesGoOn />
        <IdentityField
          key={field}
          id={fieldId}
          field={field}
          autoFocus={switched}
          disabled={busy}
          problem={problem}
          onChange={change}
        />
        <LoginAlert message={error} layout='banner' />
      </LoginCard>
      <LoginActionStack>
        <Button size='big' variant='primary' type='submit' loading={busy}>
          Continue
        </Button>
        {onField
          ? otherFields.map((other) => (
              <Button
                key={other}
                size='small'
                variant='link'
                type='button'
                disabled={busy}
                onClick={() => {
                  change('');
                  setSwitched(true);
                  onField(other);
                }}
              >
                {FIELDS[other].switchLabel}
              </Button>
            ))
          : null}
      </LoginActionStack>
      <LoginSecondaryAction action={{ label: 'Back to login', onClick: onBackToLogin }} disabled={busy} />
    </form>
  );
};

const HowStep: FC<StepProps<'how'>> = ({ view, busy = false, error, testId }) => {
  const { options, busyOption, onSelect, onBack } = view;
  const locked = busy || busyOption !== undefined;

  return (
    <div className='passflow-form' data-testid={testId} aria-busy={locked}>
      <LoginAlert message={error} layout='banner' />
      <ul className='passflow-login-screen-recovery-options' aria-label='Ways to prove it is you'>
        {options.map((option, index) => (
          <li key={option}>
            <Button
              size='big'
              variant='option'
              type='button'
              description={OPTIONS[option].description}
              loading={option === busyOption}
              disabled={locked && option !== busyOption}
              autoFocus={index === 0}
              onClick={() => onSelect(option)}
            >
              {OPTIONS[option].label}
            </Button>
          </li>
        ))}
      </ul>
      <LoginSecondaryAction action={{ label: 'Back', onClick: onBack }} disabled={locked} />
    </div>
  );
};

const SetUpStep: FC<StepProps<'set-up'>> = ({ view, busy = false, error, testId }) => {
  const { methods, passkeyWorks, advice, minutes, onPasskey, onPassword, onCancel } = view;
  const textRef = useFocusOnOpen();
  const adviceId = useId();
  const passkeyHintId = useId();
  const [adviceOpen, setAdviceOpen] = useState(false);
  const hasPasskey = methods.includes('passkey');

  return (
    <div className='passflow-form' data-testid={testId} aria-busy={busy}>
      <LoginCard>
        <div ref={textRef} className='passflow-login-screen-recovery-text' role='note' tabIndex={-1}>
          <p>
            <strong>Your old logins stop working</strong> when you finish: your passkeys, security keys you log in with, your
            password, and logins with Google or another provider. You are logged out everywhere.
          </p>
          <CodesGoOn />
          <p>
            Can you still log in another way? Then stop here.{' '}
            <Button
              size='small'
              variant='link'
              type='button'
              aria-expanded={adviceOpen}
              aria-controls={adviceOpen ? adviceId : undefined}
              onClick={() => setAdviceOpen(!adviceOpen)}
            >
              What to do instead
            </Button>
          </p>
          {adviceOpen ? <FirstWords id={adviceId} advice={advice} /> : null}
        </div>
        <LoginAlert message={error} layout='banner' />
      </LoginCard>
      <LoginActionStack>
        {hasPasskey ? (
          <>
            <LoginPasskeyButton label='Create a passkey' loading={busy} aria-describedby={passkeyHintId} onClick={onPasskey} />
            <p id={passkeyHintId} className='passflow-login-screen-hint'>
              Your fingerprint, face or PIN logs you in.{' '}
              {passkeyWorks === 'this-page'
                ? 'This passkey works on this login page. Another login page of this app may not accept it.'
                : 'An app with its own login page may ask for its own passkey.'}
            </p>
          </>
        ) : null}
        {methods.includes('password') ? (
          <Button size='big' variant={hasPasskey ? 'outlined' : 'primary'} type='button' disabled={busy} onClick={onPassword}>
            Set a password
          </Button>
        ) : null}
      </LoginActionStack>
      <LoginSecondaryAction action={{ label: 'Cancel', onClick: onCancel }} disabled={busy} />
      <p className='passflow-login-screen-hint'>{`You have ${minutes === 1 ? '1 minute' : `${minutes} minutes`}.`}</p>
    </div>
  );
};

const OWN_LOGINS: Record<LoginAccountRecoveryOwnLogin, string> = {
  passkey: 'passkeys',
  security_key: 'security keys',
  password: 'password',
};

const providerLine = ({ name = 'provider' }: LoginAccountRecoveryProvider) =>
  `${/^[aeiou]/i.test(name) ? 'An' : 'A'} ${name} login with your verified email address can connect again in an app that allows it.`;

const codesLeftLine = (left: number) =>
  left === 1
    ? 'You have 1 recovery code left. Replace it after you log in. Whoever has the old one could use it.'
    : `You have ${left} recovery codes left. Replace them after you log in. Whoever has the old ones could use them.`;

const DoneStep: FC<StepProps<'done'>> = ({ view, error, testId }) => {
  const { setUp, removedLogins, removedProviders, codesLeft, needsAuthenticator, onLogIn } = view;
  const textRef = useFocusOnOpen();
  const added = setUp === 'passkey' ? 'You added a passkey.' : 'You set a password.';
  const removed = [
    ...removedLogins.map((login) => OWN_LOGINS[login]),
    ...removedProviders.map(({ name = 'another provider' }) => name),
  ].join(', ');

  return (
    <div className='passflow-form' data-testid={testId}>
      <LoginCard>
        <div ref={textRef} className='passflow-login-screen-recovery-text' role='note' tabIndex={-1}>
          <LoginSuccess
            message={`${added} ${removed && `These old logins stopped working: ${removed}. `}You were logged out everywhere.`}
          />
          <CodesGoOn />
          {[...new Set(removedProviders.map(providerLine))].map((line) => (
            <p key={line}>{line}</p>
          ))}
          <p>Does another app not accept your new login? Use Forgot password there, or ask its administrator.</p>
          {codesLeft ? <p>{codesLeftLine(codesLeft)}</p> : null}
          {needsAuthenticator ? <p>You have no recovery codes left. You need your authenticator app to log in.</p> : null}
        </div>
        <LoginAlert message={error} layout='banner' />
      </LoginCard>
      <LoginActionStack>
        <Button size='big' variant='primary' type='button' onClick={onLogIn}>
          Log in
        </Button>
      </LoginActionStack>
    </div>
  );
};

/** The steps that only an account recovery has. */
export const LoginAccountRecovery: FC<LoginAccountRecoveryState> = ({ view, ...rest }) => {
  switch (view.step) {
    case 'who':
      return <WhoStep {...rest} view={view} />;
    case 'how':
      return <HowStep {...rest} view={view} />;
    case 'set-up':
      return <SetUpStep {...rest} view={view} />;
    case 'done':
      return <DoneStep {...rest} view={view} />;
  }
};
