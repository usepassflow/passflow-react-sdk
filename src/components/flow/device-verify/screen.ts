import type { LoginMethodConfig, LoginScopeChoicesProps, LoginScreenProps } from '@/components/ui';
import type { DeviceVerifyInfo, UseDeviceVerifyProps } from '@/hooks/use-device-verify';
import type { AuthUiError, DeviceError } from '@/types';
import { deviceErrorOfType } from '@/utils';
import { claimsReceived, claimsUnderScope } from '@/utils/claim-disclosure';
import { readAccessScopes, readResource, usable } from '../access-lists';

/**
 * Whether the app's human check is a vendor widget (Turnstile, hCaptcha, reCAPTCHA). Its token exists only once the
 * widget has loaded, so a passkey cannot start on page load; the built-in check is solved on request.
 */
export const waitsForVendorCheck = (info: DeviceVerifyInfo): boolean =>
  info.bot_mode === 'human_only' && (info.anti_bot?.provider ?? 'builtin') !== 'builtin';

const getDeviceLoginMethods = (device: UseDeviceVerifyProps): LoginMethodConfig => ({
  identities: device.info?.methods.password
    ? [
        {
          id: 'email_or_username',
          label: 'Email',
          selectLabel: 'Use email',
          requiredMessage: 'Email is required',
          format: 'email',
          password: true,
        },
      ]
    : [],
  passkey: Boolean(device.info?.methods.passkey),
  providers: [],
});

const toCredentialsError = (error: DeviceError | null): AuthUiError | null => {
  if (!error) return null;

  return {
    message: error.message,
    scope: error.type === 'bad_credentials' || error.type === 'missing_credentials' ? 'credentials' : 'form',
  };
};

/**
 * The scope switches with their claims, and the claims released whatever the switches say. Passkey mode shows them only
 * while it waits for Approve. Undefined when there is neither a scope nor a claim to show.
 */
const deviceChoices = (device: UseDeviceVerifyProps, busy: boolean): LoginScopeChoicesProps | undefined => {
  const { info, claims, grantedScopes } = device;
  if (!info || (info.mode === 'passkey' && !device.awaitsApproval)) return undefined;

  const access = readAccessScopes(info.scopes, info.scope_metadata) ?? [];
  const rows = access.map(({ scope }) => scope);
  const receives = claimsReceived(claims, rows, grantedScopes, usable(info.resources, readResource));
  if (!access.length && !receives) return undefined;

  return {
    scopes: access.map((item) => ({
      ...item,
      required: device.requiredScopes.includes(item.scope) || undefined,
      granted: grantedScopes.includes(item.scope),
      claims: claimsUnderScope(claims, item.scope),
    })),
    receives,
    noScopeOn: device.noScopeOn || undefined,
    disabled: busy,
    onToggleScope: device.toggleScope,
  };
};

/** A passkey logs the person in to the Passflow app that asked. In the other modes an OAuth app can ask, and gets access. */
const doneTitle = (info: DeviceVerifyInfo | null): string => {
  if (info?.mode === 'passkey') return info.app_name ? `You're signed in to ${info.app_name}` : "You're signed in";
  return info?.app_name ? `You approved ${info.app_name}` : 'Request approved';
};

/** What approving gives the app: the resources by name, and the scope choices with their claims. */
const deviceAccess = (device: UseDeviceVerifyProps, info: DeviceVerifyInfo, busy: boolean) => ({
  resources: usable(info.resources, readResource),
  choices: deviceChoices(device, busy),
});

const deviceNotice = (device: UseDeviceVerifyProps, info: DeviceVerifyInfo, busy: boolean) => ({
  ...deviceAccess(device, info, busy),
  code: info.user_code,
  codeTestId: 'device-consent-user-code',
});

export const getDeviceLoginScreenProps = (device: UseDeviceVerifyProps): LoginScreenProps | null => {
  if (device.status === 'loading') return null;

  if (device.status === 'code_entry') {
    return {
      chrome: {
        title: 'Enter the code',
        subtitle: 'Type the code shown on your device.',
      },
      state: {
        kind: 'code-entry',
        error: device.error?.message,
        testId: 'device-code-entry',
        onSubmit: device.submitCode,
      },
    };
  }

  if (device.status === 'done') {
    return {
      chrome: {
        title: doneTitle(device.info),
        subtitle: 'Go back to your terminal.',
      },
      state: {
        kind: 'status',
        tone: 'success',
        message: 'You can close this page.',
        testId: device.info?.mode === 'passkey' ? 'device-auto-passkey-done' : 'device-done',
      },
    };
  }

  if (device.status === 'refused') {
    const error = device.error ?? deviceErrorOfType('mode_disabled');
    return {
      chrome: {
        title: 'Request stopped',
      },
      state: {
        kind: 'status',
        tone: 'disabled',
        message: error.message,
        testId: 'device-mode-disabled',
      },
    };
  }

  if (device.status === 'failed') {
    const error = device.error ?? deviceErrorOfType('generic');
    return {
      chrome: {
        title: 'Request stopped',
      },
      state: {
        kind: 'status',
        tone: 'error',
        message: error.message,
        recoverable: error.isRecoverable,
        testId: 'device-failed',
        onRetry: error.isRecoverable ? () => device.submitCode('') : undefined,
      },
    };
  }

  if (!device.info) return null;

  // Every mode asks for the second factor the same way, before its approval.
  if (device.status === 'second_factor' || (device.status === 'working' && device.isSecondFactorPending)) {
    return {
      chrome: {
        title: 'Two-Factor Authentication',
        subtitle: `One more step to approve ${device.info.app_name}.`,
      },
      state: {
        kind: 'second-factor',
        methods: device.secondFactorMethods,
        totpDigits: device.secondFactorTotpDigits,
        identity: device.email,
        busy: device.status === 'working',
        error: device.error?.message,
        testId: 'device-second-factor',
        onSubmit: (method, code) => void device.submitSecondFactor(method, code),
        onMethodChange: device.clearError,
      },
    };
  }

  const busy = device.status === 'working';
  const authenticated = device.isAuthenticated || device.status === 'signed_in';
  const methods = getDeviceLoginMethods(device);

  if (device.info.mode === 'full_login') {
    if (authenticated) {
      return {
        chrome: {
          title: `Approve ${device.info.app_name}`,
          titleTestId: 'device-consent-app-name',
          subtitle: 'Approve only if this code matches your terminal.',
        },
        state: {
          kind: 'device-approval',
          ...deviceAccess(device, device.info, busy),
          code: device.info.user_code,
          identity: device.email,
          busy,
          error: device.error?.message,
          testId: 'device-full-login-approval',
          actionTestId: 'device-confirm',
          codeTestId: 'device-consent-user-code',
          onApprove: () => void device.approve(),
        },
      };
    }

    const notice = deviceNotice(device, device.info, busy);
    return {
      chrome: {
        title: `Sign in to approve ${device.info.app_name}`,
        titleTestId: 'device-consent-app-name',
        subtitle: 'Continue only if this code matches your terminal.',
        variant: 'sign-in',
      },
      state: {
        kind: 'credentials',
        methods,
        passwordPolicy: null,
        // Signing in approves nothing, so no-scope-on does not lock it; the approval screen after it applies the rule.
        notice: { ...notice, choices: notice.choices && { ...notice.choices, noScopeOn: undefined } },
        actionWidth: 'card',
        busy,
        error: toCredentialsError(device.error),
        primaryLabel: busy ? 'Signing in…' : 'Sign In',
        passkeyLabel: 'Sign In with a Passkey',
        testId: 'device-full-login',
        onPassword: (values) => void device.signInWithPassword(values.emailOrUsername, values.password),
        onPasskey: () => void device.signInWithPasskey(),
      },
    };
  }

  // Identity is proven and the page waits for an explicit Approve: sign-in brought a scope or claim the person was not
  // shown at the tap. The flag alone decides: a failed one-tap approve stays on the form.
  if (device.awaitsApproval) {
    return {
      chrome: {
        title: `Approve ${device.info.app_name}`,
        titleTestId: 'device-consent-app-name',
        subtitle: `Review what ${device.info.app_name} will receive, then approve.`,
      },
      state: {
        kind: 'device-approval',
        stopped: true,
        ...deviceAccess(device, device.info, busy),
        code: device.info.user_code,
        identity: device.email,
        busy,
        error: device.error?.message,
        testId: 'device-consent-review',
        actionTestId: 'device-confirm',
        codeTestId: 'device-consent-user-code',
        onApprove: () => void device.approve(),
      },
    };
  }

  if (device.info.mode === 'passkey') {
    // Nothing starts on its own while a vendor check must answer first: the user starts the passkey.
    const waitsForUser = device.status === 'ready' && !device.error && waitsForVendorCheck(device.info);
    const working = (device.status === 'ready' || device.status === 'working') && !device.error && !waitsForUser;
    return {
      chrome: {
        title: `Sign in to ${device.info.app_name}`,
        subtitle: 'Use your passkey to finish signing in.',
      },
      state: {
        kind: 'passkey-progress',
        working,
        ...(waitsForUser && { onAction: () => void device.confirmWithPasskey() }),
        message: device.error
          ? 'Sign-in stopped.'
          : waitsForUser
            ? 'Complete the check below, then continue with your passkey.'
            : 'Waiting for your passkey…',
        error: device.error?.message,
        recoverable: device.error?.isRecoverable,
        testId: 'device-auto-passkey',
        onRetry: device.error?.isRecoverable ? () => void device.confirmWithPasskey() : undefined,
      },
    };
  }

  return {
    chrome: {
      title: `Approve ${device.info.app_name}`,
      titleTestId: 'device-consent-app-name',
      subtitle: 'Continue only if this code matches your terminal.',
      variant: 'sign-in',
    },
    state: {
      kind: 'credentials',
      methods,
      passwordPolicy: null,
      notice: deviceNotice(device, device.info, busy),
      actionWidth: 'card',
      busy,
      error: toCredentialsError(device.error),
      primaryLabel: busy ? 'Approving…' : 'Approve',
      primaryTestId: 'device-confirm',
      passkeyLabel: 'Approve with a Passkey',
      testId: 'device-consent',
      onPassword: (values) => void device.confirmWithPassword(values.emailOrUsername, values.password),
      onPasskey: () => void device.confirmWithPasskey(),
    },
  };
};
