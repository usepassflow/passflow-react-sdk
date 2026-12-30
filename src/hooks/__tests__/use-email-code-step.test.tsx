import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { type UseEmailCodeStepOptions, useEmailCodeStep } from '../use-email-code-step';

const passflow = { verifyEmailCode: vi.fn(), twoFactor: { clearPartialAuthState: vi.fn() } };
vi.mock('../use-passflow', () => ({ usePassflow: () => passflow }));

const message = 'To use this email address, log in through your company.';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  passflow.verifyEmailCode.mockRejectedValue({
    id: 'error.company.login_required',
    message: 'Server text',
    status: 403,
    connection_id: 'conn-1',
  });
});

const refuseCode = async (options?: UseEmailCodeStepOptions) => {
  const { result } = renderHook(() => useEmailCodeStep(options));
  act(() => void result.current.enter({ email_verification_required: true, challenge_id: 'row-1' }));
  expect(result.current.step.kind).toBe('code');
  await act(async () => void (await result.current.verify('123456')));
  return result.current;
};

it('ends the step when the address needs its company login', async () => {
  const onCompanyLogin = vi.fn();
  const { step } = await refuseCode({ onCompanyLogin });
  expect(step.kind).toBe('none');
  expect(onCompanyLogin).toHaveBeenCalledExactlyOnceWith({ message, scope: 'form', connectionId: 'conn-1' });
});

it('ends the step when the sign-in request takes only one connection', async () => {
  passflow.verifyEmailCode.mockRejectedValue({
    id: 'error.auth.flow.connection.required',
    message: 'Server text',
    status: 403,
    connection_id: 'conn-1',
  });
  const onCompanyLogin = vi.fn();
  const { step } = await refuseCode({ onCompanyLogin });
  expect(step.kind).toBe('none');
  expect(onCompanyLogin).toHaveBeenCalledExactlyOnceWith({ message: 'Server text', scope: 'form', connectionId: 'conn-1' });
});

it('shows the text on the step when nobody takes the error', async () => {
  const { step, error } = await refuseCode();
  expect(step.kind).toBe('code');
  expect(error).toBe(message);
});
