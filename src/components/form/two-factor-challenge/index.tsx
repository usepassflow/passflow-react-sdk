import type { TwoFactorMethod } from '@passflow/core';
import type { FC } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { FieldOtp, LoginAccountHint } from '@/components/ui';
import { useFocusAfterBusy } from '@/components/ui/login-screen/shared';
import { usePassflow } from '@/hooks/use-passflow';
import { useTwoFactorChallenge } from '@/hooks/use-two-factor-challenge';
import { sentCodeDigits, twoFactorSigningInAsLabel } from '@/utils';
import { MethodSelector } from './method-selector';

const codePrompt = 'Enter the verification code';

type TwoFactorChallengeProps = {
  firstFactorMethod?: string;
  onSuccess?: () => void;
  onError?: (error: Error) => void;
  trustDevice?: boolean;
  /** The relying party a passkey second factor is checked against: the one the first factor's passkey uses. */
  relyingPartyId?: string;
};

export const TwoFactorChallenge: FC<TwoFactorChallengeProps> = ({
  firstFactorMethod,
  onSuccess,
  onError,
  trustDevice = false,
  relyingPartyId,
}) => {
  const passflow = usePassflow();
  const {
    challenge,
    isLoading,
    error,
    requestChallenge,
    verify,
    verifyPasskey,
    switchMethod,
    selectedMethod,
    methods,
    accountHint,
    clearError,
  } = useTwoFactorChallenge({ relyingPartyId });

  const [otpValue, setOtpValue] = useState('');
  const [isMethodSelectorOpen, setIsMethodSelectorOpen] = useState(false);
  const otpId = useId();
  const otpErrorId = `${otpId}-error`;
  const codeRef = useFocusAfterBusy(isLoading);

  // Once per method: every request spends budget, so StrictMode's second effect must not send another.
  // Starts at null because `firstFactorMethod` may be undefined and must still request on mount.
  const requested = useRef<string | undefined | null>(null);
  useEffect(() => {
    if (requested.current === firstFactorMethod) return;
    requested.current = firstFactorMethod;
    requestChallenge(firstFactorMethod);
  }, [requestChallenge, firstFactorMethod]);

  // Handle errors
  useEffect(() => {
    if (error && onError) {
      onError(error);
    }
  }, [error, onError]);

  const submit = async (value: string) => {
    const result = await verify(value, trustDevice);
    if (result) {
      onSuccess?.();
    } else if ((selectedMethod || challenge?.method) !== 'recovery_codes') {
      // A key typed over a full code would send it again, so a refused code leaves the boxes.
      setOtpValue('');
    }
  };

  const handleVerify = async () => {
    if (!otpValue) {
      return;
    }

    await submit(otpValue);
  };

  const handlePasskey = async () => {
    const result = await verifyPasskey({ trustDevice });
    if (result) {
      onSuccess?.();
    }
  };

  const handleSwitchMethod = async (method: TwoFactorMethod) => {
    setOtpValue('');
    await switchMethod(method);
  };

  const codeLength =
    (selectedMethod || challenge?.method) === 'totp' ? passflow.getTotpDigits() : sentCodeDigits(challenge?.code_digits);

  // A form that is gone must not submit a code typed just before it left.
  const autoSubmitTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(autoSubmitTimer.current), []);

  const handleOtpChange = (value: string) => {
    clearError();
    setOtpValue(value);
    clearTimeout(autoSubmitTimer.current);

    // Auto-submit when the code is complete
    if (value.length === codeLength) {
      autoSubmitTimer.current = setTimeout(() => void submit(value), 100);
    }
  };

  if (!challenge) {
    return (
      <div className='pf-two-factor-challenge pf-loading'>
        <p>Loading challenge...</p>
      </div>
    );
  }

  const currentMethod = selectedMethod || challenge.method;
  const hasCodeBoxes = currentMethod === 'totp' || currentMethod === 'email_otp' || currentMethod === 'sms_otp';

  const errorText = error && (
    <div id={otpErrorId} className='pf-otp-error'>
      {error.message}
    </div>
  );

  const renderChallengeInput = () => {
    switch (currentMethod) {
      case 'totp':
      case 'email_otp':
      case 'sms_otp':
        return (
          <div className='pf-challenge-input-wrapper'>
            <FieldOtp
              ref={codeRef}
              id={otpId}
              name='code'
              length={codeLength}
              value={otpValue}
              onChange={handleOtpChange}
              state={isLoading ? 'disabled' : error ? 'error' : 'default'}
              label={codePrompt}
              describedBy={error ? otpErrorId : undefined}
              autoFocus
            />
            {errorText}
            {currentMethod === 'email_otp' && challenge.code_sent_to && (
              <p className='pf-challenge-hint'>Code sent to {challenge.code_sent_to}</p>
            )}
            {currentMethod === 'sms_otp' && challenge.code_sent_to && (
              <p className='pf-challenge-hint'>Code sent to {challenge.code_sent_to}</p>
            )}
            <button
              type='button'
              onClick={handleVerify}
              disabled={isLoading || otpValue.length !== codeLength}
              className='pf-button pf-button-primary'
            >
              {isLoading ? 'Verifying...' : 'Verify'}
            </button>
          </div>
        );

      case 'passkey':
        return (
          <div className='pf-challenge-input-wrapper'>
            <button
              type='button'
              onClick={handlePasskey}
              disabled={isLoading}
              aria-describedby={error ? otpErrorId : undefined}
              className='pf-button pf-button-primary'
            >
              {isLoading ? 'Verifying...' : 'Use Passkey'}
            </button>
            {errorText}
          </div>
        );

      case 'recovery_codes':
        return (
          <div className='pf-challenge-input-wrapper'>
            <input
              ref={codeRef}
              type='text'
              value={otpValue}
              onChange={(e) => {
                clearError();
                setOtpValue(e.target.value);
              }}
              placeholder='Enter recovery code'
              disabled={isLoading}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? otpErrorId : undefined}
              className='pf-input'
            />
            {errorText}
            <button
              type='button'
              onClick={handleVerify}
              disabled={isLoading || !otpValue}
              className='pf-button pf-button-primary'
            >
              {isLoading ? 'Verifying...' : 'Verify'}
            </button>
          </div>
        );

      default:
        return <p>Unsupported method: {currentMethod}</p>;
    }
  };

  return (
    <div className='pf-two-factor-challenge'>
      <div className='pf-challenge-method-info'>
        <h3>Two-Factor Authentication</h3>
        {/* The code boxes draw this text as their label. */}
        {hasCodeBoxes ? null : <p>{codePrompt}</p>}
        {accountHint && <LoginAccountHint prompt={twoFactorSigningInAsLabel} hint={accountHint} />}
      </div>

      {renderChallengeInput()}

      {methods.length > 1 && (
        <button
          type='button'
          onClick={() => setIsMethodSelectorOpen(true)}
          className='pf-button pf-button-secondary pf-button-switch-method'
        >
          Use different method
        </button>
      )}

      <MethodSelector
        availableMethods={methods}
        currentMethod={currentMethod}
        onSelectMethod={handleSwitchMethod}
        isOpen={isMethodSelectorOpen}
        onClose={() => setIsMethodSelectorOpen(false)}
      />
    </div>
  );
};
