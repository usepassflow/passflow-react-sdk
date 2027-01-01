import { phone } from 'phone';
import type { FC, FormEvent, ReactNode } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Controller, useForm } from 'react-hook-form';
import type { DefaultMethod } from '@/types';
import { cn, emailRegex, passwordValidation } from '@/utils';
import { Button } from '../button';
import { FieldPassword } from '../fields/field-password';
import { FieldPhone } from '../fields/field-phone';
import { FieldText } from '../fields/field-text';
import { Link } from '../link';
import { ProvidersBox } from '../providers-box';
import { Switch } from '../switch';
import { VisuallyHidden } from '../visually-hidden';
import {
  LoginActionStack,
  LoginAlert,
  LoginCard,
  LoginConnectionButtons,
  LoginDivider,
  LoginLinkRow,
  LoginPasskeyButton,
  LoginProviderStack,
  LoginScreenNotice,
} from './shared';
import type { LoginCredentialsState, LoginCredentialsValues } from './types';

type CredentialsAction = 'password' | 'passwordless' | 'passkey' | 'security-key';

type LoginFormValues = {
  email_or_username: string;
  phone: string;
  password: string;
};

type IdentityFieldOptions = {
  label?: string;
  /** The message for an empty field; `false` lets it stay empty. */
  required: string | false;
  isEmail: boolean;
  /** Beside the label. */
  action?: ReactNode;
};

const initialValues: LoginFormValues = {
  email_or_username: '',
  phone: '',
  password: '',
};

const getDefaultMethod = (state: LoginCredentialsState): DefaultMethod | null => {
  if (state.initialMethod !== undefined && state.methods.identities.some((method) => method.id === state.initialMethod)) {
    return state.initialMethod;
  }
  return state.methods.identities[0]?.id ?? null;
};

export const LoginCredentials: FC<LoginCredentialsState> = (state) => {
  const { methods } = state;
  const computedDefaultMethod = getDefaultMethod(state);
  const [defaultMethod, setDefaultMethod] = useState<DefaultMethod | null>(computedDefaultMethod);
  const [passkeyOnly, setPasskeyOnly] = useState(Boolean(state.forcePasskey));
  // A press found an invalid identity, so its message shows without waiting for a blur, until the next edit. Kept apart
  // from the form's own errors: an address that only the passkey refuses must not disable the password button.
  const [identityRefused, setIdentityRefused] = useState(false);
  const [pressedAction, setPressedAction] = useState<CredentialsAction | null>(null);
  const previousComputedMethod = useRef(computedDefaultMethod);
  const previousForcePasskey = useRef(Boolean(state.forcePasskey));
  const {
    control,
    getValues,
    reset,
    setFocus,
    trigger,
    watch,
    formState: { errors, isDirty, isValid, isSubmitted, touchedFields },
    handleSubmit,
  } = useForm<LoginFormValues>({
    defaultValues: initialValues,
    mode: 'onChange',
  });

  useEffect(() => {
    if (previousComputedMethod.current === computedDefaultMethod) return;
    previousComputedMethod.current = computedDefaultMethod;
    setDefaultMethod(computedDefaultMethod);
    setIdentityRefused(false);
    reset(initialValues);
  }, [computedDefaultMethod, reset]);

  // A refused emailed code brings this form back with the error, and the step that held the focus is gone. An error that
  // comes to an open form leaves the focus where it is.
  const formAlertId = useId();
  const wayOnRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    wayOnRef.current?.querySelector<HTMLElement>('a, button')?.focus();
  }, []);

  // A mouse press takes the focus out of the field before the button is released. The message of the field waits for
  // the release: shown earlier, it moves the button away from under the pointer, and the browser sends no click.
  // A press that became a drag of a link ends with dragend, without a mouseup.
  const mousePressed = useRef(false);
  const waitingAction = useRef<(() => void) | null>(null);
  useEffect(() => {
    const trackPress = (event: MouseEvent) => {
      mousePressed.current = event.type === 'mousedown' && event.button === 0;
      if (mousePressed.current) return;
      waitingAction.current?.();
      waitingAction.current = null;
    };
    document.addEventListener('mousedown', trackPress, true);
    document.addEventListener('mouseup', trackPress, true);
    document.addEventListener('dragend', trackPress, true);
    return () => {
      document.removeEventListener('mousedown', trackPress, true);
      document.removeEventListener('mouseup', trackPress, true);
      document.removeEventListener('dragend', trackPress, true);
    };
  }, []);
  const afterPress = (action: () => void) => {
    if (mousePressed.current) waitingAction.current = action;
    else action();
  };

  // A press only names the request it starts. Once that request ends, a later one this form did not start (an agent
  // tool) shows the spinner on the first action.
  useEffect(() => {
    if (!state.busy) setPressedAction(null);
  }, [state.busy]);

  useEffect(() => {
    const nextForcePasskey = Boolean(state.forcePasskey);
    if (previousForcePasskey.current === nextForcePasskey) return;
    previousForcePasskey.current = nextForcePasskey;
    setPasskeyOnly(nextForcePasskey);
  }, [state.forcePasskey]);

  const currentIdentity = methods.identities.find((method) => method.id === defaultMethod);
  const hasPassword = Boolean(currentIdentity?.password);
  const hasPasswordless = Boolean(currentIdentity?.passwordlessLabel);
  const hasPasskey = methods.passkey;
  const hasIdentity = Boolean(currentIdentity);
  const showCredentialFields = !passkeyOnly && hasIdentity;
  const showStandalonePasskey = hasPasskey && (passkeyOnly || !hasIdentity);
  const showPasskeyEmail = showStandalonePasskey && Boolean(state.passkeyEmail);
  const hasCredentialActions = hasPassword || hasPasswordless || hasPasskey;
  const controlsDisabled = Boolean(state.busy || state.disabled || state.pendingProvider || state.pendingConnectionId);
  // With every scope switched off, only the approving actions lock; the fields and the rest stay usable.
  const noScopeHintId = useId();
  const noScopeOn = Boolean(state.notice?.choices?.noScopeOn);
  const noScopeDescribedBy = noScopeOn ? noScopeHintId : undefined;
  const inFlight = Boolean(state.busy || state.pendingProvider || state.pendingConnectionId);
  // While busy, the button that started the request shows the spinner. A request started without a press here (an
  // agent tool, or a screen that opened busy) shows it on the form's first action.
  const primaryAction: CredentialsAction =
    showCredentialFields && hasPassword ? 'password' : showCredentialFields && hasPasswordless ? 'passwordless' : 'passkey';
  const loadingAction = state.busy ? (pressedAction ?? primaryAction) : null;
  const passkeyLoading = loadingAction === 'passkey';
  const errorScope = state.error?.scope;
  const hasIdentityError = errorScope === 'identity' || errorScope === 'credentials';
  const hasPasswordError = errorScope === 'password' || errorScope === 'credentials';
  const isNewPassword = state.credentialPurpose === 'sign-up';
  // The identity is checked on every keystroke so the submit button can enable, but a half-typed address is not an
  // error yet: its message waits until the user leaves the field, submits or presses a button that needs it.
  const refusedIdentityError = identityRefused ? { message: 'Invalid email' } : undefined;
  const identityError =
    touchedFields.email_or_username || isSubmitted || identityRefused
      ? (errors.email_or_username ?? refusedIdentityError)
      : undefined;

  const refusedIdentityId = errorScope === 'identity' ? formAlertId : undefined;

  const validatePassword = (value: string) => {
    if (!isNewPassword) return true;

    try {
      passwordValidation(state.passwordPolicy).validateSync(value);
      return true;
    } catch (error) {
      const validationError = error as { errors?: string[] };
      return validationError.errors?.join(', ') ?? 'Password does not meet the requirements';
    }
  };

  const toCredentials = (values: LoginFormValues): LoginCredentialsValues => ({
    method: defaultMethod,
    emailOrUsername: values.email_or_username.trim(),
    phone: values.phone,
    password: values.password,
  });

  /** The errors about the value typed before go away with it. */
  const handleIdentityEdit = () => {
    setIdentityRefused(false);
    if (state.error?.signInInstead || errorScope === 'identity' || state.companyLogin) state.onReset?.();
  };

  const handleReset = () => {
    setIdentityRefused(false);
    reset(initialValues);
    state.onReset?.();
  };

  const handleMethodChange = (method: DefaultMethod) => {
    setDefaultMethod(method);
    handleReset();
  };

  const handlePasskeyExperienceChange = (checked: boolean) => {
    setPasskeyOnly(checked);
    handleReset();
  };

  const emailAlone =
    Boolean(state.onEmail) &&
    hasPassword &&
    defaultMethod === 'email_or_username' &&
    emailRegex.test(watch('email_or_username').trim()) &&
    !watch('password');

  // The missing password still gets its message: it is all the form says when there is no company login.
  const submitCredentials = handleSubmit(
    (values) => {
      if (hasPassword) {
        setPressedAction('password');
        state.onPassword?.(toCredentials(values));
        return;
      }
      if (hasPasswordless) {
        setPressedAction('passwordless');
        state.onPasswordless?.(toCredentials(values));
      }
    },
    () => {
      if (!emailAlone) return;
      setPressedAction('password');
      state.onEmail?.(toCredentials(getValues()));
    },
  );

  const identityField = defaultMethod === 'phone' ? 'phone' : 'email_or_username';

  const isIdentityValid = async (field: 'phone' | 'email_or_username' = identityField) => {
    const isValidIdentity = await trigger(field);
    setIdentityRefused(!isValidIdentity);
    return isValidIdentity;
  };

  const submitPasswordless = async () => {
    if (!defaultMethod || !state.onPasswordless) return;
    // It takes an email or a phone number, never a username.
    if (defaultMethod === 'email_or_username' && !emailRegex.test(toCredentials(getValues()).emailOrUsername)) {
      setIdentityRefused(true);
      return;
    }
    if (!(await isIdentityValid())) return;
    setPressedAction('passwordless');
    state.onPasswordless(toCredentials(getValues()));
  };
  const submitSecurityKey = async () => {
    if (!defaultMethod || !state.onSecurityKey) return;
    if (!(await isIdentityValid())) return;
    setPressedAction('security-key');
    state.onSecurityKey(toCredentials(getValues()));
  };
  // Sign-up sends a typed address with the passkey, so it is checked first. Without `passkeyEmail` an empty field is
  // allowed, and so is a username, which never holds an "@".
  const startPasskey = async () => {
    const values = toCredentials(getValues());
    const email = values.emailOrUsername;
    if (showPasskeyEmail) {
      if (!(await isIdentityValid('email_or_username'))) return;
    } else {
      const isEmail = currentIdentity?.format === 'email' || email.includes('@');
      if (isNewPassword && email && isEmail && !emailRegex.test(email)) {
        setIdentityRefused(true);
        return;
      }
      // This form cannot ask for an email address, and the passkey view can.
      if (state.passkeyEmail && currentIdentity?.format !== 'email' && !emailRegex.test(email)) {
        // The pressed button goes away with this form, so the focus moves to the field that opens in its place.
        flushSync(() => handlePasskeyExperienceChange(true));
        setFocus('email_or_username');
        return;
      }
      if (state.passkeyEmail === 'required' && !(await isIdentityValid())) return;
    }
    setPressedAction('passkey');
    state.onPasskey?.(values);
  };
  // Enter in the passkey view's email field starts the passkey: that view has no password to submit. Like the button, it
  // is locked while no scope is on.
  const submitPasskeyView = (event: FormEvent) => {
    event.preventDefault();
    if (!noScopeOn) void startPasskey();
  };
  const submitCurrentMethod = showPasskeyEmail ? submitPasskeyView : submitCredentials;
  const passkeyAction = state.onPasskey ? (
    <>
      <LoginPasskeyButton
        label={state.passkeyLabel ?? 'Sign In with a Passkey'}
        loading={passkeyLoading}
        disabled={(controlsDisabled || noScopeOn) && !passkeyLoading}
        aria-describedby={noScopeDescribedBy}
        onClick={() => void startPasskey()}
      />
      {passkeyLoading && state.onCancel ? (
        <Button size='small' variant='link' type='button' onClick={state.onCancel}>
          Cancel
        </Button>
      ) : null}
    </>
  ) : null;
  const providersBox =
    methods.providers.length > 0 && state.onProvider ? (
      <ProvidersBox
        providers={methods.providers}
        onClick={state.onProvider}
        disabled={controlsDisabled}
        pending={state.pendingProvider}
      />
    ) : null;
  const connectionButtons =
    state.connections?.length && state.onConnection ? (
      <LoginConnectionButtons
        connections={state.connections}
        nameOnly={hasCredentialActions}
        pendingId={state.pendingConnectionId}
        disabled={controlsDisabled && !state.pendingConnectionId}
        onStart={state.onConnection}
      />
    ) : null;
  const selectedIdentityValue = defaultMethod === 'phone' ? watch('phone') : watch('email_or_username');
  const alternateIdentity = methods.identities.find((method) => method.id !== defaultMethod);
  // Always under the last button that signs in: with providers only, that is under the providers.
  const footer = (
    <>
      {state.footer ? (
        <LoginLinkRow tight={hasCredentialActions}>
          {state.footer.prompt}{' '}
          <Link to={state.footer.to} search={state.footer.search} className='passflow-link' disabled={controlsDisabled}>
            {state.footer.label}
          </Link>
        </LoginLinkRow>
      ) : null}
      {state.recovery ? (
        <LoginLinkRow tight>
          <Link to={state.recovery.to} search={state.recovery.search} className='passflow-link' disabled={controlsDisabled}>
            I have trouble signing in
          </Link>
        </LoginLinkRow>
      ) : null}
    </>
  );

  const errorAlert =
    state.error?.startAgain && state.onStartAgain ? (
      <div className='passflow-login-screen-alert-row'>
        <LoginAlert message={state.error.message} />
        <Button size='small' variant='link' type='button' disabled={controlsDisabled} onClick={state.onStartAgain}>
          Start again
        </Button>
      </div>
    ) : state.error?.signInInstead && state.footer ? (
      <div ref={wayOnRef} className='passflow-login-screen-alert-row'>
        <LoginAlert id={formAlertId} message={state.error.message} />
        <Link
          to={state.footer.to}
          search={state.footer.search}
          className='passflow-link'
          disabled={controlsDisabled}
          aria-describedby={formAlertId}
        >
          Sign in instead
        </Link>
      </div>
    ) : (
      <LoginAlert id={formAlertId} message={state.error?.message} />
    );
  const formAlert = (
    <>
      {errorAlert}
      {state.companyLogin ? (
        <>
          {state.error ? null : <LoginAlert tone='info' message={state.companyLogin.note} />}
          <div ref={wayOnRef} className='passflow-login-screen-provider-stack'>
            <LoginConnectionButtons
              connections={[{ id: state.companyLogin.connectionId, name: 'Log in through your company' }]}
              nameOnly
              pendingId={state.pendingConnectionId}
              disabled={controlsDisabled && !state.pendingConnectionId}
              onStart={state.companyLogin.onStart}
            />
          </div>
        </>
      ) : null}
    </>
  );
  const hasFormAlert = Boolean(state.error || state.companyLogin);

  const renderIdentityField = ({ label, required, isEmail, action }: IdentityFieldOptions) => (
    <div className='passflow-form-field'>
      <div className='passflow-form-field__header'>
        <label
          htmlFor='email_or_username'
          className={cn('passflow-field-label', {
            'passflow-field-label--error': hasIdentityError || Boolean(identityError),
          })}
        >
          {label}
        </label>
        {action}
      </div>
      <Controller
        name='email_or_username'
        control={control}
        rules={{
          required,
          pattern: isEmail ? { value: emailRegex, message: 'Invalid email' } : undefined,
        }}
        render={({ field }) => (
          <FieldText
            {...field}
            onChange={(event) => {
              field.onChange(event);
              handleIdentityEdit();
            }}
            onBlur={() => afterPress(field.onBlur)}
            id='email_or_username'
            type={isEmail ? 'email' : 'text'}
            autoComplete={isEmail ? 'email' : 'username'}
            aria-required={Boolean(required)}
            aria-invalid={errorScope === 'identity' || Boolean(identityError)}
            aria-describedby={identityError ? 'email_or_username-error' : refusedIdentityId}
            isError={hasIdentityError || Boolean(identityError)}
            disabled={controlsDisabled}
          />
        )}
      />
      {identityError?.message ? <LoginAlert id='email_or_username-error' message={identityError.message} /> : null}
    </div>
  );

  return (
    <>
      {state.notice ? (
        <LoginScreenNotice
          {...state.notice}
          choices={state.notice.choices ? { ...state.notice.choices, noScopeHintId } : undefined}
        />
      ) : null}
      {state.allowPasskeyToggle && hasPasskey && hasIdentity && (hasPassword || hasPasswordless) ? (
        <div className='passflow-form-switch'>
          <Switch
            label='Passwordless experience'
            checked={passkeyOnly}
            disabled={controlsDisabled}
            onChange={(event) => handlePasskeyExperienceChange(event.target.checked)}
          />
        </div>
      ) : null}
      <form className='passflow-form' data-testid={state.testId} aria-busy={inFlight} onSubmit={submitCurrentMethod}>
        <VisuallyHidden live>{inFlight ? (state.busyLabel ?? 'Signing in…') : ''}</VisuallyHidden>
        {showCredentialFields ? (
          <>
            <LoginCard>
              {defaultMethod === 'email_or_username'
                ? renderIdentityField({
                    label: currentIdentity?.label,
                    required: currentIdentity?.requiredMessage ?? 'Identity is required',
                    isEmail: currentIdentity?.format === 'email',
                    action: alternateIdentity ? (
                      <Button
                        size='small'
                        variant='clean'
                        type='button'
                        className='passflow-field-label-button'
                        disabled={controlsDisabled}
                        onClick={() => handleMethodChange(alternateIdentity.id)}
                      >
                        {alternateIdentity.selectLabel}
                      </Button>
                    ) : null,
                  })
                : null}

              {defaultMethod === 'phone' ? (
                <div className='passflow-form-field'>
                  <div className='passflow-form-field__header'>
                    <label
                      htmlFor='phone'
                      className={cn('passflow-field-label', {
                        'passflow-field-label--error': hasIdentityError || Boolean(errors.phone),
                      })}
                    >
                      Phone number
                    </label>
                    {alternateIdentity ? (
                      <Button
                        size='small'
                        variant='clean'
                        type='button'
                        className='passflow-field-label-button'
                        disabled={controlsDisabled}
                        onClick={() => handleMethodChange(alternateIdentity.id)}
                      >
                        {alternateIdentity.selectLabel}
                      </Button>
                    ) : null}
                  </div>
                  <Controller
                    name='phone'
                    control={control}
                    rules={{
                      required: 'Phone number is required',
                      validate: (value) => phone(value).isValid || 'Invalid phone number',
                    }}
                    render={({ field }) => (
                      <FieldPhone
                        id='phone'
                        name='phone'
                        onChange={(event) => {
                          field.onChange(event);
                          handleIdentityEdit();
                        }}
                        aria-describedby={errors.phone ? 'phone-error' : undefined}
                        isError={hasIdentityError || Boolean(errors.phone)}
                        disabled={controlsDisabled}
                        ref={null}
                      />
                    )}
                  />
                  {errors.phone?.message ? <LoginAlert id='phone-error' message={errors.phone.message} /> : null}
                </div>
              ) : null}

              {hasPassword ? (
                <div className='passflow-form-field'>
                  <div className='passflow-form-field__header'>
                    <label
                      htmlFor='password'
                      className={cn('passflow-field-label', {
                        'passflow-field-label--error': hasPasswordError || Boolean(errors.password),
                      })}
                    >
                      Password
                    </label>
                    {state.forgotPassword ? (
                      <Link
                        to={state.forgotPassword.to}
                        search={state.forgotPassword.getSearch?.(defaultMethod)}
                        className='passflow-field-label-button'
                        disabled={controlsDisabled}
                      >
                        Forgot Password?
                      </Link>
                    ) : null}
                  </div>
                  <Controller
                    name='password'
                    control={control}
                    rules={{ required: 'Password is required', validate: validatePassword }}
                    render={({ field }) => (
                      <FieldPassword
                        {...field}
                        id='password'
                        name='password'
                        aria-invalid={Boolean(errors.password)}
                        aria-describedby={errors.password && !isNewPassword ? 'password-error' : undefined}
                        isError={hasPasswordError || Boolean(errors.password)}
                        passwordPolicy={state.passwordPolicy}
                        withMessages={isNewPassword}
                        validationErrors={
                          isNewPassword && errors.password?.message ? errors.password.message.split(', ') : undefined
                        }
                        autoComplete={isNewPassword ? 'new-password' : 'current-password'}
                        disabled={controlsDisabled}
                      />
                    )}
                  />
                  {!isNewPassword && errors.password?.message ? (
                    <LoginAlert id='password-error' message={errors.password.message} />
                  ) : null}
                </div>
              ) : null}

              {formAlert}
            </LoginCard>

            <LoginActionStack width={state.actionWidth}>
              {hasPassword && state.onPassword ? (
                <Button
                  size='big'
                  variant='primary'
                  type='submit'
                  loading={loadingAction === 'password'}
                  disabled={
                    loadingAction !== 'password' && (controlsDisabled || noScopeOn || !(emailAlone || (isDirty && isValid)))
                  }
                  aria-describedby={noScopeDescribedBy}
                  className='passflow-button-signin'
                  data-testid={state.primaryTestId}
                >
                  {state.primaryLabel ?? 'Sign In'}
                </Button>
              ) : null}
              {hasPasswordless && state.onPasswordless ? (
                <Button
                  size='big'
                  variant={hasPassword ? 'outlined' : 'primary'}
                  type='button'
                  className={cn('passflow-button-passwordless', {
                    'passflow-button-passwordless--active': hasPassword,
                  })}
                  loading={loadingAction === 'passwordless'}
                  disabled={loadingAction !== 'passwordless' && (controlsDisabled || selectedIdentityValue.trim().length === 0)}
                  onClick={() => void submitPasswordless()}
                >
                  {state.passwordlessLabelPrefix ?? 'Sign In with'} {currentIdentity?.passwordlessLabel}
                </Button>
              ) : null}
              {hasPasskey ? passkeyAction : null}
              {state.onSecurityKey ? (
                <Button
                  size='big'
                  variant='outlined'
                  type='button'
                  loading={loadingAction === 'security-key'}
                  disabled={loadingAction !== 'security-key' && (controlsDisabled || selectedIdentityValue.trim().length === 0)}
                  onClick={() => void submitSecurityKey()}
                >
                  {state.securityKeyLabel ?? 'Sign In with a Security Key'}
                </Button>
              ) : null}
            </LoginActionStack>
          </>
        ) : null}

        {showStandalonePasskey ? (
          <>
            {hasFormAlert ? <LoginActionStack width={state.actionWidth}>{formAlert}</LoginActionStack> : null}
            {showPasskeyEmail ? (
              <LoginCard>
                {renderIdentityField({
                  label: 'Email',
                  required: state.passkeyEmail === 'required' && 'Email is required',
                  isEmail: true,
                })}
              </LoginCard>
            ) : null}
            {passkeyAction ? <LoginActionStack width={state.actionWidth}>{passkeyAction}</LoginActionStack> : null}
          </>
        ) : null}

        {hasCredentialActions ? footer : null}

        {!showCredentialFields && !showStandalonePasskey && hasFormAlert ? (
          <LoginActionStack>{formAlert}</LoginActionStack>
        ) : null}

        {providersBox || connectionButtons ? (
          <div className='passflow-form-providers'>
            {hasCredentialActions ? <LoginDivider label='Or continue with' /> : null}
            <LoginProviderStack>
              {providersBox}
              {connectionButtons}
            </LoginProviderStack>
          </div>
        ) : null}

        {hasCredentialActions ? null : footer}
      </form>
    </>
  );
};
