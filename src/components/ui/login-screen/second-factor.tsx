import type { FC } from 'react';
import { useState } from 'react';
import { LoginTwoFactorCode } from './two-factor-code';
import type { LoginSecondFactorMethod, LoginSecondFactorState } from './types';

type MethodCopy = { label: string; hint: string; switchPrompt: string; switchLabel: string };

/** The words for each factor: the field's name, the line above it, and the link that leads to this factor. */
const METHOD_COPY: Record<LoginSecondFactorMethod, MethodCopy> = {
  totp: {
    label: 'Authenticator code',
    hint: 'Enter the code from your authenticator app.',
    switchPrompt: 'Have your device?',
    switchLabel: 'Use authenticator app',
  },
  recovery_codes: {
    label: 'Recovery code',
    hint: 'Enter one of your recovery codes.',
    switchPrompt: 'Lost your device?',
    switchLabel: 'Use recovery code',
  },
};

/**
 * The second factor of a page that takes an authenticator code or a recovery code and nothing else. It draws nothing
 * of its own: it holds the chosen factor and the typed code, and shows them on the sign-in code screen.
 */
export const LoginSecondFactor: FC<LoginSecondFactorState> = ({
  methods,
  totpDigits,
  busy = false,
  error,
  submitLabel = 'Verify',
  testId,
  onSubmit,
  onMethodChange,
}) => {
  const [method, setMethod] = useState<LoginSecondFactorMethod>(methods[0] ?? 'totp');
  const [code, setCode] = useState('');
  const other = methods.find((m) => m !== method);
  const copy = METHOD_COPY[method];
  // Boxes need the code's length. Without it, and for a recovery code, the code is text.
  const boxDigits = method === 'totp' ? totpDigits : undefined;

  // A check that ended with an error empties the boxes: typing into full boxes would replace the last digit only.
  // Compared during render, so the refused code is never drawn beside its error.
  const [seen, setSeen] = useState({ busy, error });
  if (seen.busy !== busy || seen.error !== error) {
    setSeen({ busy, error });
    if (boxDigits !== undefined && !busy && error) setCode('');
  }

  const changeCode = (value: string) => {
    setCode(value);
    // The last digit submits the code. The boxes are locked while it is checked, so one typing submits once.
    if (boxDigits !== undefined && value.length === boxDigits) onSubmit('totp', value);
  };

  const switchTo = (next: LoginSecondFactorMethod) => {
    setMethod(next);
    setCode('');
    onMethodChange?.();
  };

  return (
    <LoginTwoFactorCode
      kind='two-factor-code'
      fieldId='second-factor-code'
      actionWidth='card'
      factor={
        method === 'recovery_codes'
          ? { type: 'recovery' }
          : boxDigits !== undefined
            ? { type: 'totp', digits: boxDigits }
            : { type: 'totp-any-length' }
      }
      label={copy.label}
      note={copy.hint}
      code={code}
      busy={busy}
      canSubmit={boxDigits !== undefined ? code.length === boxDigits : code.trim().length > 0}
      alert={error ? { message: error, tone: 'error' } : undefined}
      submitLabel={submitLabel}
      busyLabel='Checking…'
      alternate={
        other
          ? {
              prompt: METHOD_COPY[other].switchPrompt,
              label: METHOD_COPY[other].switchLabel,
              onClick: () => switchTo(other),
            }
          : undefined
      }
      autoFocus
      testId={testId}
      onCodeChange={changeCode}
      onSubmit={() => onSubmit(method, code.trim())}
    />
  );
};
