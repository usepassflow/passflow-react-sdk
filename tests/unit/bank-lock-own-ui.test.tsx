import { act, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '@/hooks/use-auth';
import { usePassflow } from '@/hooks/use-passflow';
import { type UseUpgradeResult, useUpgrade } from '@/hooks/use-upgrade';
import { useUser } from '@/hooks/use-user';
import { keyFixture, owner, requestFixture, requestId, rights, tenantId } from '@/test/bank-lock-fixtures';
import { SecurityKeysCard } from '../consumer-types/src/bank-lock-keys-card';
import { LockedChangeCard } from '../consumer-types/src/bank-lock-request-card';

vi.mock('@/hooks/use-auth', () => ({ useAuth: vi.fn() }));
vi.mock('@/hooks/use-passflow', () => ({ usePassflow: vi.fn() }));
vi.mock('@/hooks/use-upgrade', () => ({ useUpgrade: vi.fn() }));
vi.mock('@/hooks/use-user', () => ({ useUser: vi.fn() }));

const bankLock = { listKeys: vi.fn(), addKey: vi.fn(), getRequest: vi.fn() };
const setStepUp = (status: UseUpgradeResult['status']) =>
  vi.mocked(useUpgrade).mockReturnValue({ status, elevate: vi.fn() } as unknown as UseUpgradeResult);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(useAuth).mockReturnValue({ isSignedIn: true } as ReturnType<typeof useAuth>);
  vi.mocked(usePassflow).mockReturnValue({ bankLock } as unknown as ReturnType<typeof usePassflow>);
  vi.mocked(useUser).mockReturnValue({ id: owner.user_id } as ReturnType<typeof useUser>);
  bankLock.listKeys.mockResolvedValue([keyFixture()]);
  bankLock.getRequest.mockResolvedValue(requestFixture({ viewer: rights({ can_cancel: true }) }));
  setStepUp('idle');
});

describe('the bank-lock views inside an app page', () => {
  it.each(['bank-lock-keys-card', 'bank-lock-request-card'])('the README shows %s.tsx as it is type-checked', (name) => {
    const example = readFileSync(`tests/consumer-types/src/${name}.tsx`, 'utf8');

    expect(readFileSync('README.md', 'utf8')).toContain(`\`\`\`tsx\n${example}\`\`\``);
  });

  it('the keys example asks for the key, and shows loading while the step-up dialog is open', async () => {
    bankLock.addKey.mockReturnValue(new Promise(() => undefined));
    const { rerender } = render(<SecurityKeysCard />);
    expect(await screen.findByText('Desk key', { selector: '.passflow-bank-lock__key-name' })).toBeInTheDocument();

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add a key' })));
    expect(screen.getByRole('status')).toHaveTextContent('Touch your security key.');

    for (const status of ['challenged', 'submitting'] as const) {
      setStepUp(status);
      rerender(<SecurityKeysCard />);
      expect(screen.getByRole('status')).toHaveTextContent('Loading…');
    }
  });

  it('the request example shows the change with the action the viewer may take', async () => {
    render(<LockedChangeCard tenantId={tenantId} requestId={requestId} />);

    expect(await screen.findByRole('heading', { name: 'Delete the tenant' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Withdraw' })).toBeEnabled();
    expect(bankLock.getRequest).toHaveBeenCalledWith(tenantId, requestId);
  });
});
