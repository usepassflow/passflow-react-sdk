import {
  PassflowError,
  PassflowRecoveryCodesStepUpRequiredError,
  PassflowSmsQuotaExceededError,
  RECOVERY_CODES_STEP_UP_REQUIRED_ERROR_ID,
  TWO_FACTOR_SMS_QUOTA_EXCEEDED_ERROR_ID,
  UpgradeCancelledError,
  UpgradeInsufficientError,
} from '@passflow/core';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  twoFactorCodeExpiredNoResendMessage,
  twoFactorSetupSmsQuotaMessage,
  twoFactorWrongSentCodeMessage,
} from '@/utils/auth-error';
import { useRecoveryCodesByCode } from '../use-recovery-codes-by-code';

vi.mock('../use-passflow', () => ({
  usePassflow: vi.fn(),
}));

import { usePassflow } from '../use-passflow';

const body = (id: string, status: number) => ({ id, message: 'Translated diagnostic', status, location: '', time: '' });
const stepUp = () =>
  new PassflowRecoveryCodesStepUpRequiredError(body(RECOVERY_CODES_STEP_UP_REQUIRED_ERROR_ID, 403), {
    acrValues: '2',
    requiredLevel: 2,
    status: 403,
  } as never);

describe('useRecoveryCodesByCode', () => {
  const mockPassflow = {
    twoFactor: {
      startRecoveryCodesByCode: vi.fn(),
      completeRecoveryCodesByCode: vi.fn(),
    },
  };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(usePassflow).mockReturnValue(mockPassflow as unknown as ReturnType<typeof usePassflow>);
  });

  it('sends a code to the address, then shows the new codes', async () => {
    mockPassflow.twoFactor.startRecoveryCodesByCode.mockResolvedValue({
      setup_id: 'setup-1',
      method: 'recovery_codes',
      code_sent_to: 'j***@e***.com',
    });
    mockPassflow.twoFactor.completeRecoveryCodesByCode.mockResolvedValue({ confirmed: true, recovery_codes: ['A', 'B'] });
    const { result } = renderHook(() => useRecoveryCodesByCode('email_otp'));

    await act(() => result.current.start());
    expect(mockPassflow.twoFactor.startRecoveryCodesByCode).toHaveBeenCalledWith('email_otp');
    expect(result.current).toMatchObject({ phase: 'code', sentTo: 'j***@e***.com', setupId: 'setup-1' });

    await act(() => result.current.complete('123456'));
    expect(mockPassflow.twoFactor.completeRecoveryCodesByCode).toHaveBeenCalledWith('setup-1', '123456');
    expect(result.current).toMatchObject({ phase: 'codes', codes: ['A', 'B'] });

    act(() => result.current.done());
    expect(result.current).toMatchObject({ phase: 'offer', codes: [], setupId: null });
  });

  it('a resend asks for a new setup and uses its id', async () => {
    mockPassflow.twoFactor.startRecoveryCodesByCode
      .mockResolvedValueOnce({ setup_id: 'setup-1', method: 'recovery_codes', code_sent_to: 'x' })
      .mockResolvedValueOnce({ setup_id: 'setup-2', method: 'recovery_codes', code_sent_to: 'x' });
    const { result } = renderHook(() => useRecoveryCodesByCode('sms_otp'));

    await act(() => result.current.start());
    await act(() => result.current.start());
    expect(result.current.setupId).toBe('setup-2');
    await act(() => result.current.complete('654321'));
    expect(mockPassflow.twoFactor.completeRecoveryCodesByCode).toHaveBeenCalledWith('setup-2', '654321');
  });

  it('an app that is turned off shows the server text, not one about a sign-in', async () => {
    mockPassflow.twoFactor.startRecoveryCodesByCode.mockRejectedValue(new PassflowError(body('error.app.inactive', 400)));
    const { result } = renderHook(() => useRecoveryCodesByCode('email_otp'));

    await act(() => result.current.start());
    expect(result.current).toMatchObject({ phase: 'offer', error: 'Translated diagnostic' });
  });

  it.each(['start', 'complete'] as const)(
    'a step-up refusal on %s asks the user to sign in again, not a crash',
    async (call) => {
      if (call === 'start') mockPassflow.twoFactor.startRecoveryCodesByCode.mockRejectedValue(stepUp());
      else {
        mockPassflow.twoFactor.startRecoveryCodesByCode.mockResolvedValue({
          setup_id: 's',
          method: 'recovery_codes',
          code_sent_to: 'x',
        });
        mockPassflow.twoFactor.completeRecoveryCodesByCode.mockRejectedValue(stepUp());
      }
      const { result } = renderHook(() => useRecoveryCodesByCode('email_otp'));

      await act(() => result.current.start());
      if (call === 'complete') await act(() => result.current.complete('123456'));
      expect(result.current.phase).toBe('step_up');
      expect(result.current.error).toBeNull();
    },
  );

  it.each(['start', 'resend', 'complete'] as const)(
    'REQ-21 cancellation during %s leaves the phase and pending code unchanged',
    async (operation) => {
      const { startRecoveryCodesByCode: start, completeRecoveryCodesByCode: complete } = mockPassflow.twoFactor;
      const cancelled = Object.create(UpgradeCancelledError.prototype);
      const { result } = renderHook(() => useRecoveryCodesByCode('email_otp'));
      if (operation !== 'start') {
        start.mockResolvedValueOnce({ setup_id: 's', method: 'recovery_codes', code_sent_to: 'm***@example.test' });
        await act(() => result.current.start());
        expect(result.current.phase).toBe('code');
      }
      const { phase, setupId, sentTo } = result.current;
      if (operation === 'complete') {
        complete.mockRejectedValueOnce(cancelled);
        await act(() => result.current.complete('123456'));
      } else {
        start.mockRejectedValueOnce(cancelled);
        await act(() => result.current.start());
      }
      expect(result.current).toMatchObject({ phase, setupId, sentTo, error: null, busy: false, resending: false });
    },
  );

  it.each(['start', 'complete'] as const)(
    'REQ-21 insufficient elevation during %s shows the step-up phase without an error',
    async (operation) => {
      const { startRecoveryCodesByCode: start, completeRecoveryCodesByCode: complete } = mockPassflow.twoFactor;
      const insufficient = Object.create(UpgradeInsufficientError.prototype);
      const { result } = renderHook(() => useRecoveryCodesByCode('email_otp'));
      if (operation === 'complete') {
        start.mockResolvedValueOnce({ setup_id: 's', method: 'recovery_codes', code_sent_to: 'm***@example.test' });
        await act(() => result.current.start());
        expect(result.current.phase).toBe('code');
        complete.mockRejectedValueOnce(insufficient);
        await act(() => result.current.complete('123456'));
      } else {
        start.mockRejectedValueOnce(insufficient);
        await act(() => result.current.start());
      }
      expect(result.current).toMatchObject({ phase: 'step_up', error: null });
    },
  );

  it('a wrong code stays on the code with its message', async () => {
    mockPassflow.twoFactor.startRecoveryCodesByCode.mockResolvedValue({
      setup_id: 's',
      method: 'recovery_codes',
      code_sent_to: 'x',
    });
    mockPassflow.twoFactor.completeRecoveryCodesByCode.mockRejectedValue(
      new PassflowError(body('error.api.request.2fa_code.invalid', 400)),
    );
    const { result } = renderHook(() => useRecoveryCodesByCode('email_otp'));

    await act(() => result.current.start());
    await act(() => result.current.complete('000000'));
    expect(result.current).toMatchObject({ phase: 'code', error: twoFactorWrongSentCodeMessage });
  });

  it('the text quota on start says so, without a word about signing in, and stays on the offer', async () => {
    mockPassflow.twoFactor.startRecoveryCodesByCode.mockRejectedValue(
      new PassflowSmsQuotaExceededError(body(TWO_FACTOR_SMS_QUOTA_EXCEEDED_ERROR_ID, 429)),
    );
    const { result } = renderHook(() => useRecoveryCodesByCode('sms_otp'));

    await act(() => result.current.start());
    expect(result.current).toMatchObject({ phase: 'offer', error: twoFactorSetupSmsQuotaMessage });
    expect(result.current.error).not.toMatch(/sign in/i);
  });

  it('the text quota on a resend in the code step takes the resend away, and an expired code then points at nothing', async () => {
    mockPassflow.twoFactor.startRecoveryCodesByCode
      .mockResolvedValueOnce({ setup_id: 'setup-1', method: 'recovery_codes', code_sent_to: 'x' })
      .mockRejectedValueOnce(new PassflowSmsQuotaExceededError(body(TWO_FACTOR_SMS_QUOTA_EXCEEDED_ERROR_ID, 429)));
    mockPassflow.twoFactor.completeRecoveryCodesByCode.mockRejectedValue(new PassflowError(body('error.otp.expired', 401)));
    const { result } = renderHook(() => useRecoveryCodesByCode('sms_otp'));

    await act(() => result.current.start());
    expect(result.current.canResend).toBe(true);
    await act(() => result.current.start());
    expect(result.current).toMatchObject({ phase: 'code', canResend: false, error: twoFactorSetupSmsQuotaMessage });

    await act(() => result.current.complete('123456'));
    expect(result.current.error).toBe(twoFactorCodeExpiredNoResendMessage);

    act(() => result.current.done());
    expect(result.current.canResend).toBe(true);
  });

  it('the text quota on the first code keeps the resend for a later try', async () => {
    mockPassflow.twoFactor.startRecoveryCodesByCode.mockRejectedValue(
      new PassflowSmsQuotaExceededError(body(TWO_FACTOR_SMS_QUOTA_EXCEEDED_ERROR_ID, 429)),
    );
    const { result } = renderHook(() => useRecoveryCodesByCode('sms_otp'));

    await act(() => result.current.start());
    expect(result.current).toMatchObject({ phase: 'offer', canResend: true });
  });
});
