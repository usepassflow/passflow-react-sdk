// A consumer of the packed @passflow/react, type-checked (never run) in every leg.
// Canaries: each `ExpectFalse<IsAny<…>>` and each `@ts-expect-error` below fails the leg if an
// import silently resolves to `any`, so a leg cannot pass vacuously.
// No router is installed in any leg: the package must not need one.
import {
  AccountRecovery,
  AccountRecoveryForm,
  type AccountRecoveryFormProps,
  type AccountRecoveryPhase,
  type BankLockFailure,
  BankLockKeysPage,
  type BankLockKeysScreenInput,
  type BankLockKeysViewState,
  BankLockRequestPage,
  type BankLockRequestScreenInput,
  type BankLockRequestViewState,
  type BankLockViewLink,
  bankLockKeysScreen,
  bankLockKeysTitle,
  bankLockRequestScreen,
  bankLockRequestScreenTitle,
  FieldOtp,
  type FieldOtpProps,
  formatBankLockTime,
  InvitationJoin,
  LoginButton,
  type LoginButtonProps,
  type LoginButtonRenderProps,
  LoginButtonView,
  type LogOutOptions,
  type LogOutResult,
  type PassflowButtonProps,
  PassflowEvent,
  PassflowFlow,
  type PassflowFlowLocation,
  type PassflowFlowNavigate,
  type PassflowProps,
  PassflowProvider,
  type PassflowScreenProps,
  type PassflowScreens,
  passflowScreens,
  type PassflowTextFieldProps,
  type PassflowTheme,
  type PassflowUser,
  ResetPassword,
  SignIn,
  SignUp,
  TenantMembers,
  TenantMembersPage,
  type TenantMembersProps,
  type TenantMembersViewState,
  type Tokens,
  TwoFactorSetupFlow,
  TwoFactorSetupMagicLinkFlow,
  TwoFactorVerifyFlow,
  type UseAccountRecoveryResult,
  type UseBankLockRequestResult,
  useAccountRecovery,
  useAuth,
  useLogout,
  useMembership,
  type UserMembership,
  usePassflowStore,
  useResetPassword,
  type UseTenantMembersResult,
  useTenantMembers,
  useUser,
  VerifyChallengeOTP,
} from '@passflow/react';
import { forwardRef, type ReactElement } from 'react';

type IsAny<T> = 0 extends 1 & T ? true : false;
type ExpectFalse<T extends false> = T;

export type Canaries = [
  ExpectFalse<IsAny<typeof PassflowProvider>>,
  ExpectFalse<IsAny<typeof PassflowFlow>>,
  ExpectFalse<IsAny<typeof TwoFactorSetupMagicLinkFlow>>,
  ExpectFalse<IsAny<typeof TwoFactorSetupFlow>>,
  ExpectFalse<IsAny<typeof TwoFactorVerifyFlow>>,
  ExpectFalse<IsAny<typeof usePassflowStore>>,
  ExpectFalse<IsAny<ReturnType<typeof usePassflowStore>>>,
  ExpectFalse<IsAny<typeof useAuth>>,
  ExpectFalse<IsAny<ReturnType<typeof useAuth>>>,
  ExpectFalse<IsAny<typeof useMembership>>,
  ExpectFalse<IsAny<UserMembership>>,
  ExpectFalse<IsAny<ReturnType<typeof useMembership>>>,
  ExpectFalse<IsAny<typeof useUser>>,
  ExpectFalse<IsAny<PassflowUser>>,
  ExpectFalse<IsAny<typeof FieldOtp>>,
  ExpectFalse<IsAny<FieldOtpProps>>,
  ExpectFalse<IsAny<PassflowProps>>,
  ExpectFalse<IsAny<PassflowTheme>>,
  ExpectFalse<IsAny<PassflowFlowLocation>>,
  ExpectFalse<IsAny<PassflowFlowNavigate>>,
  ExpectFalse<IsAny<LogOutOptions>>,
  ExpectFalse<IsAny<typeof useLogout>>,
  ExpectFalse<IsAny<typeof LoginButton>>,
  ExpectFalse<IsAny<LoginButtonProps>>,
  ExpectFalse<IsAny<LoginButtonRenderProps>>,
  ExpectFalse<IsAny<LoginButtonRenderProps['busy']>>,
  ExpectFalse<IsAny<typeof LoginButtonView>>,
  ExpectFalse<IsAny<typeof BankLockRequestPage>>,
  ExpectFalse<IsAny<typeof BankLockKeysPage>>,
  ExpectFalse<IsAny<BankLockRequestViewState>>,
  ExpectFalse<IsAny<BankLockViewLink>>,
  ExpectFalse<IsAny<typeof bankLockKeysScreen>>,
  ExpectFalse<IsAny<typeof bankLockRequestScreen>>,
  ExpectFalse<IsAny<BankLockKeysScreenInput>>,
  ExpectFalse<IsAny<BankLockRequestScreenInput>>,
  ExpectFalse<IsAny<BankLockFailure>>,
  ExpectFalse<IsAny<UseBankLockRequestResult>>,
  ExpectFalse<IsAny<UseBankLockRequestResult['phase']>>,
  ExpectFalse<IsAny<typeof TenantMembersPage>>,
  ExpectFalse<IsAny<TenantMembersProps>>,
  ExpectFalse<IsAny<TenantMembersViewState>>,
  ExpectFalse<IsAny<UseTenantMembersResult['phase']>>,
  ExpectFalse<IsAny<typeof AccountRecovery>>,
  ExpectFalse<IsAny<typeof AccountRecoveryForm>>,
  ExpectFalse<IsAny<AccountRecoveryFormProps>>,
  ExpectFalse<IsAny<typeof useAccountRecovery>>,
  ExpectFalse<IsAny<UseAccountRecoveryResult>>,
  ExpectFalse<IsAny<AccountRecoveryPhase>>,
];

const flowProps: PassflowProps = { pathPrefix: '/web', routerType: 'memory' };

// Full control: an app router hands over its location and navigate, together.
const location: PassflowFlowLocation = { pathname: '/auth/signin', search: '' };
const navigate: PassflowFlowNavigate = (to, { replace }) => void [to.pathname, to.search, replace];
export const controlledProps: PassflowProps = { location, navigate };

// @ts-expect-error location comes with navigate
export const locationOnly: PassflowProps = { location };

// @ts-expect-error routerType is a closed union
export const badFlowProps: PassflowProps = { routerType: 'electron' };

export const otpProps = {
  id: 'code',
  length: 6,
  value: '',
  onChange: (value: string) => void value,
  labelledBy: 'code-label',
  charset: 'numeric',
  state: 'error',
} satisfies FieldOtpProps;

export function App(): ReactElement {
  return (
    <PassflowProvider url='https://auth.example.com' appId='app' signInRequired={false}>
      <PassflowFlow />
      <PassflowFlow {...flowProps} />
      <PassflowFlow {...controlledProps} />
      <TwoFactorSetupMagicLinkFlow signInPath='/auth/signin' onSuccess={() => undefined} />
      <TwoFactorSetupMagicLinkFlow token='abc' />
      <TwoFactorSetupFlow signInPath='/auth/signin' twoFactorVerifyPath='/auth/two-factor-verify' />
      <TwoFactorVerifyFlow signInPath='/auth/signin' />
      <FieldOtp {...otpProps} />
      <FieldOtp id='code-2' length={6} value='' onChange={() => undefined} label='Verification code' />
      {/* @ts-expect-error length is a number */}
      <FieldOtp {...otpProps} length='6' />
      <LoginButton />
      <LoginButton
        signInLabel='Log in'
        signedInLabel={(user) => user.email ?? 'Account'}
        authRedirectOptions={{ redirectUrl: 'https://app.example.com/callback' }}
        postLogoutRedirectUri='https://app.example.com/'
        appearance='shadcn'
      />
      <LoginButton>
        <button type='button' className='app-button'>
          Account
        </button>
      </LoginButton>
      <LoginButton>{({ label }: LoginButtonRenderProps) => <button type='button'>{label}</button>}</LoginButton>
      <LoginButton>
        {({ busy, label }) => (
          <button type='button' disabled={busy}>
            {label}
          </button>
        )}
      </LoginButton>
      {/* @ts-expect-error appearance is a closed union */}
      <LoginButton appearance='material' />
      <LoginButton followSamlLogout={false} />
      <LoginButtonView state='signing-out' label='jane@example.com' onClick={() => undefined} />
      <BankLockRequestPage tenantId='tenant-1' requestId='request-1' />
      <BankLockRequestPage tenantId='tenant-1' requestId='request-1' keysHref='/security-keys' />
      {/* @ts-expect-error requestId is required */}
      <BankLockRequestPage tenantId='tenant-1' />
      <BankLockKeysPage />
      <BankLockKeysPage backHref='/locked-changes/request-1' />
      <AccountRecovery />
      <AccountRecoveryForm relyingPartyId='example.com' signInPath='/auth/signin' />
      <SignIn accountRecoveryPath={null} />
      {/* @ts-expect-error signInPath is a string */}
      <AccountRecoveryForm signInPath={null} />
      <TenantMembersPage tenantId='tenant-1' />
      <TenantMembers tenantId='tenant-1' title='Acme' invitationUrl='https://app.example.com/invitation' />
      <TenantMembers />
      {/* @ts-expect-error tenantId is a string */}
      <TenantMembers tenantId={1} />
    </PassflowProvider>
  );
}

const OwnSignUp = ({ signInPath, forgotPasswordPath }: PassflowScreenProps) => (
  <a href={signInPath}>{forgotPasswordPath === null ? 'Sign in' : 'Sign in or reset'}</a>
);

const WrappedSignUp = (props: PassflowScreenProps) => <SignUp {...props} />;
export const wrappedScreens = { ...passflowScreens, signUp: { component: WrappedSignUp } } satisfies PassflowScreens;

export const noRecovery: PassflowScreens = { accountRecovery: 'disabled' };
export const recoveryLink = ({ accountRecoveryPath }: PassflowScreenProps): string => {
  // @ts-expect-error the path is null when the flow is disabled or has no page
  const notNull: string = accountRecoveryPath;
  void notNull;
  return accountRecoveryPath ?? '/help';
};

// The steps of a recovery page of the app's own, and the end of a password reset that signs nobody in.
export function useRecoveryStep(): string {
  const { phase, cancel } = useAccountRecovery({ link: { token: 'token' } });
  const { isPasswordChanged } = useResetPassword();
  // @ts-expect-error isPasswordChanged is a boolean
  const notAString: string = isPasswordChanged;
  void notAString;
  if (phase.kind === 'ended' && phase.finishUnknown) cancel();
  // @ts-expect-error kind is a closed union
  if (phase.kind === 'signed-in') return '';
  return phase.kind;
}

const OwnButton = ({ variant, loading, disabled, ...props }: PassflowButtonProps) => (
  <button data-variant={variant} disabled={disabled || loading} {...props} />
);
const OwnTextField = forwardRef<HTMLInputElement, Omit<PassflowTextFieldProps, 'ref'>>(({ invalid, ...props }, ref) => (
  <input ref={ref} data-invalid={invalid} {...props} />
));
const theme: PassflowTheme = {
  colors: { primary: '#5b21b6' },
  radius: '12px',
  components: { Button: OwnButton, TextField: OwnTextField },
};
// @ts-expect-error the colours are a closed list
export const badTheme: PassflowTheme = { colors: { accent: '#5b21b6' } };

// The provider that asks for the sign-in, with every prop of it.
export const gatedApp = (
  <PassflowProvider
    url='https://auth.example.com'
    appId='app'
    screens={{ ...passflowScreens, signUp: { component: OwnSignUp, route: '/join' }, forgotPassword: 'redirect', invitation: 'disabled' }}
    pathPrefix='/app'
    redirectUrl='/app/'
    relyingPartyId='example.com'
    theme={theme}
  >
    <p>The app</p>
  </PassflowProvider>
);

// @ts-expect-error signInPage is gone: `screens` says where the sign-in is
export const badSignInPage = <PassflowProvider url='https://auth.example.com' appId='app' signInPage='hosted' children={null} />;

const noSignIn: PassflowScreens = {
  // @ts-expect-error a signed-out user must have a sign-in
  signIn: 'disabled',
};
const hostedApproval: PassflowScreens = {
  // @ts-expect-error push approvals have no hosted page
  pushApproval: 'redirect',
};
export const badScreens = [noSignIn, hostedApproval];

// @ts-expect-error signInRequired is a boolean
export const badProvider = <PassflowProvider url='https://auth.example.com' appId='app' signInRequired='no' children={null} />;

// Where a sign-in ends: `redirectUrl`, and its deprecated old name.
export function Destinations(): ReactElement {
  const otp = { numInputs: 6, shouldAutoFocus: true, signUpPath: '/signup' };
  return (
    <>
      <PassflowFlow redirectUrl='/app' />
      <PassflowFlow successAuthRedirect='/app' />
      <PassflowFlow {...controlledProps} redirectUrl='/app' successAuthRedirect='/old' />
      <SignIn redirectUrl='/app' />
      <SignIn successAuthRedirect='/app' />
      <SignUp redirectUrl='/app' />
      <SignUp successAuthRedirect='/app' />
      <InvitationJoin redirectUrl='/app' />
      <InvitationJoin successAuthRedirect='/app' />
      <ResetPassword redirectUrl='/app' />
      <ResetPassword successAuthRedirect='/app' />
      <VerifyChallengeOTP {...otp} redirectUrl='/app' />
      <VerifyChallengeOTP {...otp} successAuthRedirect='/app' />
      <TwoFactorVerifyFlow redirectUrl='/app' />
      <TwoFactorVerifyFlow successAuthRedirect='/app' />
      <TwoFactorSetupFlow redirectUrl='/app' />
      <TwoFactorSetupFlow successAuthRedirect='/app' />
      {/* @ts-expect-error redirectUrl is a string */}
      <SignIn redirectUrl={1} />
    </>
  );
}

// logout returns the sign-out promise, so a consumer can await it or chain .catch(). It answers core's result:
// samlLogoutUrl when the session came from a SAML connection with SP-initiated logout.
export function useSignOut(): () => Promise<LogOutResult> {
  const { logout } = useAuth();
  return logout;
}

// Both sign-out calls take where the hosted login sends the browser after a hosted sign-in.
export function useSignOutTo(): () => Promise<void> {
  const { logout } = useAuth();
  const { fetch } = useLogout();
  const options: LogOutOptions = { postLogoutRedirectUri: 'https://app.example.com/signed-out' };
  // @ts-expect-error postLogoutRedirectUri is a string
  void logout({ postLogoutRedirectUri: 1 });
  void logout({ followSamlLogout: true }).then((result) => result.samlLogoutUrl?.length);
  return async () => {
    await logout(options);
    await fetch(options);
  };
}

export function useAccessToken(): string | undefined {
  const tokens: Tokens | undefined = usePassflowStore([PassflowEvent.SignIn, PassflowEvent.SignOut]);
  return tokens?.access_token;
}

export function useIsSignedIn(): boolean {
  const auth = useAuth();
  // @ts-expect-error isAuthenticated is a function
  const notAFunction: boolean = auth.isAuthenticated;
  void notAFunction;
  return auth.isAuthenticated();
}

export function useSignedInFlag(): boolean {
  return useAuth().isSignedIn;
}

// A function child's busy flag is a boolean, never a string.
export const renderBusy = ({ busy }: LoginButtonRenderProps): boolean => {
  // @ts-expect-error busy is a boolean
  const notAString: string = busy;
  void notAString;
  return busy;
};

export function useSignedInEmail(): string | undefined {
  const user: PassflowUser = useUser();
  // @ts-expect-error email is a string or absent, never a number
  const notANumber: number = user.email;
  void notANumber;
  return user.email;
}

// The request view's state is a closed union keyed by `kind`.
export const bankLockLoading: BankLockRequestViewState = { kind: 'loading', message: 'Loading…' };

// @ts-expect-error kind is a closed union
export const bankLockBadState: BankLockRequestViewState = { kind: 'approved', message: 'Loading…' };

// The request hook's phase kind is a string union, never a number.
export const bankLockPhaseKind = (result: UseBankLockRequestResult): string => {
  // @ts-expect-error kind is a string
  const notANumber: number = result.phase.kind;
  void notANumber;
  return result.phase.kind;
};

// Each action of the members hook answers through its phase.
export const useMembersPhase = (tenantId: string): UseTenantMembersResult['phase']['kind'] => {
  const { phase, invite } = useTenantMembers(tenantId);
  // @ts-expect-error the email is a string, empty for a link
  void invite(undefined);
  return phase.kind;
};

// The SDK's own mapping from a hook to its view, for a view inside an app's own page.
export const bankLockKeysState = (input: BankLockKeysScreenInput): BankLockKeysViewState => bankLockKeysScreen(input);
// Each step of adding a key is a state of its own; the list carries no form and no result.
export const bankLockKeysText = (state: BankLockKeysViewState): string | null => {
  if (state.kind === 'name') return state.error ?? state.name;
  if (state.kind === 'added') return state.message;
  if (state.kind === 'keys') {
    // @ts-expect-error the list has no note
    void state.note;
    // @ts-expect-error the name comes from the `name` state
    state.onAdd('Desk key');
  }
  return null;
};
export const bankLockRequestState = (input: BankLockRequestScreenInput): BankLockRequestViewState =>
  bankLockRequestScreen(input);
export const bankLockTexts: string[] = [
  bankLockKeysTitle,
  bankLockRequestScreenTitle(null),
  formatBankLockTime('2026-12-06T10:00:00Z'),
];
export const bankLockErrorId = (failure: BankLockFailure): string | null => {
  // @ts-expect-error only the error kind carries the server's id
  void failure.id;
  return failure.kind === 'error' ? failure.id : null;
};

// REQ-4: exercise the root declaration as a package consumer.
export function useTenantNames(): string[] {
  const membership: UserMembership | undefined = useMembership();
  return membership?.tenants.map(({ tenant, roles }) => {
    // @ts-expect-error Roles are a list, not a single role name.
    const singleRole: string = roles;
    void singleRole;
    return tenant.name;
  }) ?? [];
}
