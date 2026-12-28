import { render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { usePassflow } from '@/hooks/use-passflow';
import { useUser } from '@/hooks/use-user';
import { deferred } from '@/test/bank-lock-fixtures';
import { tenantFixture, tenantId } from '@/test/tenant-members-fixtures';
import { TenantMembers } from '..';

vi.mock('@/hooks/use-passflow', () => ({ usePassflow: vi.fn() }));
vi.mock('@/hooks/use-user', () => ({ useUser: vi.fn() }));
vi.mock('@/hooks/use-membership', () => ({ useMembership: () => undefined }));
// With a hook of its own, as the real one has.
vi.mock('../../page-frame', async () => {
  const { useState } = await import('react');
  return { PageFrame: () => null, useSettingsSettled: () => useState(true)[0] };
});

const getTenantDetails = vi.fn();
const client = { tenant: { getTenantDetails }, getInvitations: async () => ({ invites: [] }) };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(usePassflow).mockReturnValue(client as unknown as ReturnType<typeof usePassflow>);
});

it('drops the lists when the user signs out, and asks the server nothing', async () => {
  getTenantDetails.mockResolvedValue(tenantFixture());
  vi.mocked(useUser).mockReturnValue({ id: 'user-a' });
  const { rerender } = render(<TenantMembers tenantId={tenantId} />);
  expect(await screen.findByText('Grace Hopper')).toBeInTheDocument();

  vi.mocked(useUser).mockReturnValue({});
  rerender(<TenantMembers tenantId={tenantId} title='Members' />);

  expect(screen.queryByText('Grace Hopper')).not.toBeInTheDocument();
  expect(document.body).toHaveTextContent(/^$/);
  expect(getTenantDetails).toHaveBeenCalledTimes(1);
});

it("drops one user's lists as soon as another user is signed in", async () => {
  getTenantDetails.mockResolvedValueOnce(tenantFixture()).mockReturnValueOnce(deferred().promise);
  vi.mocked(useUser).mockReturnValue({ id: 'user-a' });
  const { rerender } = render(<TenantMembers tenantId={tenantId} />);
  expect(await screen.findByText('Grace Hopper')).toBeInTheDocument();

  vi.mocked(useUser).mockReturnValue({ id: 'user-b' });
  rerender(<TenantMembers tenantId={tenantId} title='Members' />);

  expect(screen.queryByText('Grace Hopper')).not.toBeInTheDocument();
  expect(document.body).toHaveTextContent(/^$/);
  expect(getTenantDetails).toHaveBeenCalledTimes(2);
});
