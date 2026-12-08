import {
  Passflow,
  type UpgradeFacade,
  type UpgradeFactor,
  type UpgradeFactorType,
  type UpgradePromptHandler,
  type UpgradePromptRequest,
  UpgradeTransportError,
} from '@passflow/core';
import { act, cleanup, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UpgradeProvider } from '@/components/provider/upgrade-provider';
import type { UpgradeDialogProps } from '@/components/ui/upgrade-dialog';
import { initialState, PassflowContext } from '@/context';
import { appId, installLandingEnvironment } from './support/federated-harness';

const disposers: Array<() => void> = [];

afterEach(() => {
  cleanup();
  for (const dispose of disposers.splice(0).reverse()) dispose();
});

const sentSms = {
  factor: 'sms_otp',
  codeSentTo: '+1 *** *** 0199',
  expiresAt: '2099-11-04T17:12:00Z',
  resent: false,
} as const;
const wrongCode = new UpgradeTransportError({ kind: 'wrong_code', message: 'Wrong code. Try again.' });

type PromptOptions = Pick<UpgradePromptRequest, 'codeSent' | 'previousError'>;

const factorOf = (type: UpgradeFactorType): UpgradeFactor => ({
  type,
  input: type === 'passkey' ? 'none' : 'code',
  requiresPrepare: type === 'passkey' || type === 'email_otp' || type === 'sms_otp',
  assert: async ({ code }) => ({ code }),
});

const renderProvider = (totpDigits?: 6 | 8 | 'fails') => {
  const network = installLandingEnvironment({ pathname: '/web/signin', search: `?appid=${appId}` });
  disposers.push(() => network.restore());
  const passflow = new Passflow({ url: 'https://auth.example.com', appId, parseQueryParams: false });
  disposers.push(() => passflow.dispose());
  // Core says six before any server answer; the dialog must not take that default for the user's count.
  vi.spyOn(passflow, 'getTotpDigits').mockReturnValue(6);
  const status = vi
    .spyOn(passflow, 'getTwoFactorStatus')
    .mockImplementation(async () =>
      totpDigits === 'fails'
        ? Promise.reject(new Error('offline'))
        : { enabled: true, recovery_codes_remaining: 8, totp_digits: totpDigits },
    );
  let prompt: UpgradePromptHandler | undefined;
  let dialog: UpgradeDialogProps | undefined;

  const facade: UpgradeFacade & { enabled: boolean } = Object.assign(async () => ({ status: 'elevated' as const }), {
    enabled: false,
    enable: ({ prompt: installed }: Parameters<UpgradeFacade['enable']>[0]) => {
      prompt = installed;
      facade.enabled = true;
      return () => {
        if (prompt !== installed) return;
        prompt = undefined;
        facade.enabled = false;
      };
    },
    elevate: vi.fn<UpgradeFacade['elevate']>(),
    withAuth: vi.fn<UpgradeFacade['withAuth']>(),
    attachAuth: vi.fn<UpgradeFacade['attachAuth']>(),
  });

  render(
    <StrictMode>
      <PassflowContext.Provider value={{ state: initialState, dispatch: () => undefined, passflow }}>
        <UpgradeProvider
          facade={facade}
          onSignInRequired={vi.fn()}
          renderDialog={(props: UpgradeDialogProps) => {
            dialog = props;
            return null;
          }}
        >
          {null}
        </UpgradeProvider>
      </PassflowContext.Provider>
    </StrictMode>,
  );

  const view = () => {
    if (!dialog?.open || dialog.state.kind !== 'challenge') throw new Error('Expected an open challenge dialog');
    return dialog.state;
  };

  const open = async (types: UpgradeFactorType[], options: PromptOptions = {}) => {
    const reported: UpgradeFactorType[] = [];
    const request: UpgradePromptRequest = {
      challenge: { status: 403, acrValues: '2', availableFactors: types },
      factors: types.map(factorOf),
      onFactorSelected: (type) => {
        reported.push(type);
      },
      resend: vi.fn(async () => sentSms),
      ...options,
    };
    const handle = prompt;
    if (!handle) throw new Error('Expected the provider to register a prompt handler');
    let answer: ReturnType<UpgradePromptHandler> | undefined;
    await act(async () => {
      answer = handle(request);
    });
    return { request, answer, reported };
  };

  return { open, view, status };
};

const digits = '613907';

describe('UpgradeProvider delivery-code selection in StrictMode', () => {
  // REQ-1
  it.each(['email_otp', 'sms_otp'] as const)('reports a preselected %s once before user input', async (factor) => {
    const { open, view } = renderProvider();
    const { answer, reported } = await open([factor, 'totp']);

    expect(view().selected).toBe(factor);
    expect(reported).toEqual([factor]);
    act(() => view().onCancel());
    await expect(answer).resolves.toEqual({ type: 'cancel' });
  });

  // REQ-1
  it.each(['totp', 'recovery_codes', 'passkey'] as const)('does not report a preselected %s on open', async (factor) => {
    const { open, view } = renderProvider();
    const { answer, reported } = await open([factor, 'email_otp']);

    expect(view().selected).toBe(factor);
    expect(reported).toEqual([]);
    act(() => view().onCancel());
    await expect(answer).resolves.toEqual({ type: 'cancel' });
  });

  // REQ-2
  it('reports each choice once before submission and does not report it again at Verify', async () => {
    const { open, view } = renderProvider();
    const { answer, reported } = await open(['totp', 'email_otp', 'sms_otp']);

    act(() => view().onSelectFactor('email_otp'));
    expect(view().selected).toBe('email_otp');
    expect(reported).toEqual(['email_otp']);
    act(() => view().onSelectFactor('sms_otp'));
    expect(view().selected).toBe('sms_otp');
    expect(reported).toEqual(['email_otp', 'sms_otp']);

    act(() => view().onSubmit(digits));
    await expect(answer).resolves.toEqual({ type: 'submit', factor: 'sms_otp', code: digits });
    expect(reported).toEqual(['email_otp', 'sms_otp']);
  });

  // REQ-1, REQ-2, REQ-3, REQ-4
  it('keeps the chosen factor and its sent note on retry, and every offered factor can still be picked', async () => {
    const { open, view } = renderProvider();
    const first = await open(['totp', 'sms_otp']);
    act(() => view().onSelectFactor('sms_otp'));
    act(() => view().onSubmit(digits));
    await expect(first.answer).resolves.toMatchObject({ type: 'submit', factor: 'sms_otp' });

    const factors = ['totp', 'sms_otp', 'recovery_codes', 'passkey', 'email_otp'] satisfies UpgradeFactorType[];
    const retry = await open(factors, { previousError: wrongCode, codeSent: sentSms });
    expect(view().selected).toBe('sms_otp');
    expect(view().codeNotice).toEqual({ kind: 'sent', sentTo: sentSms.codeSentTo });
    expect(retry.reported).toEqual(['sms_otp']);

    const newDestination = '+1 *** *** 0142';
    expect(retry.request.onCodeSent).toBeTypeOf('function');
    act(() => retry.request.onCodeSent?.({ ...sentSms, codeSentTo: newDestination }));
    expect(view().codeNotice).toEqual({ kind: 'sent', sentTo: newDestination });
    expect(retry.reported).toEqual(['sms_otp']);

    const selections: UpgradeFactorType[] = ['sms_otp'];
    for (const factor of factors) {
      act(() => view().onSelectFactor(factor));
      selections.push(factor);
      expect(view().selected).toBe(factor);
      expect(retry.reported).toEqual(selections);
    }
    act(() => view().onCancel());
    await expect(retry.answer).resolves.toEqual({ type: 'cancel' });
  });

  // REQ-1, REQ-3, REQ-4
  it('falls back to the first new factor when the chosen factor is no longer offered', async () => {
    const { open, view } = renderProvider();
    const first = await open(['totp', 'sms_otp']);
    act(() => view().onSelectFactor('sms_otp'));
    act(() => view().onSubmit(digits));
    await expect(first.answer).resolves.toMatchObject({ type: 'submit', factor: 'sms_otp' });

    const retry = await open(['totp', 'email_otp'], { previousError: wrongCode, codeSent: sentSms });
    expect(view().selected).toBe('totp');
    expect(view().codeNotice).toBeUndefined();
    expect(retry.reported).toEqual([]);
    act(() => view().onCancel());
    await expect(retry.answer).resolves.toEqual({ type: 'cancel' });
  });
});

describe('UpgradeProvider authenticator code length', () => {
  type View = () => { factors: readonly { type: string; input: string; code?: { entry: string; maxLength: number } }[] };
  const totpCode = (view: View) => view().factors.find((factor) => factor.type === 'totp')?.code;

  it.each([6, 8] as const)('draws %i boxes when the server says the authenticator code has %i digits', async (digits) => {
    const { open, view, status } = renderProvider(digits);
    const { answer } = await open(['totp', 'email_otp']);

    await vi.waitFor(() => expect(totpCode(view)).toEqual(expect.objectContaining({ entry: 'boxes', maxLength: digits })));
    expect(status).toHaveBeenCalledTimes(1);
    act(() => view().onCancel());
    await expect(answer).resolves.toEqual({ type: 'cancel' });
  });

  it('keeps the text field capped at eight when the status read fails', async () => {
    const { open, view, status } = renderProvider('fails');
    const { answer } = await open(['totp']);

    await vi.waitFor(() => expect(status).toHaveBeenCalled());
    await Promise.resolve();
    expect(totpCode(view)).toEqual(expect.objectContaining({ entry: 'text', maxLength: 8 }));
    act(() => view().onCancel());
    await expect(answer).resolves.toEqual({ type: 'cancel' });
  });

  it('does not read the status when no authenticator is offered', async () => {
    const { open, view, status } = renderProvider(8);
    const { answer } = await open(['email_otp', 'sms_otp']);

    expect(status).not.toHaveBeenCalled();
    act(() => view().onCancel());
    await expect(answer).resolves.toEqual({ type: 'cancel' });
  });
});
