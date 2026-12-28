import { PassflowError } from '@passflow/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PropsWithChildren } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NavigationContext, type NavigationContextType } from '@/context';
import { useMembership } from '@/hooks/use-membership';
import { usePassflow } from '@/hooks/use-passflow';
import { useUser } from '@/hooks/use-user';
import { deferred } from '@/test/bank-lock-fixtures';
import { refusedId, tenantFixture, tenantId } from '@/test/tenant-members-fixtures';
import { TenantMembers, TenantMembersPage } from '..';

vi.mock('@/hooks/use-passflow', () => ({ usePassflow: vi.fn() }));
vi.mock('@/hooks/use-user', () => ({ useUser: vi.fn() }));
vi.mock('@/hooks/use-membership', () => ({ useMembership: vi.fn() }));
vi.mock('../../page-frame', () => ({
  PageFrame: ({ children }: PropsWithChildren) => children,
  useSettingsSettled: () => true,
}));

const getTenantDetails = vi.fn();
const getUserTenantMembership = vi.fn();
const requestInviteLink = vi.fn();
const client = {
  tenant: { getTenantDetails, getUserTenantMembership },
  getInvitations: async () => ({ invites: [] }),
  requestInviteLink,
};
const memberOf = (...ids: string[]) =>
  vi
    .mocked(useMembership)
    .mockReturnValue({ raw: [], tenants: ids.map((id) => ({ tenant: { id, name: id }, roles: [], groups: [] })) } as never);
const refusal = (status: number, id: string) => new PassflowError({ id, message: 'text', status, location: '', time: '' });
const line = "You can't manage the members here.";
const nothing = () => expect(document.body).toHaveTextContent(/^$/);
let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.resetAllMocks();
  logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(usePassflow).mockReturnValue(client as unknown as ReturnType<typeof usePassflow>);
  vi.mocked(useUser).mockReturnValue({ id: 'user-a' });
  getTenantDetails.mockResolvedValue(tenantFixture());
});

describe('without a tenantId', () => {
  it('shows the only tenant of the user', async () => {
    memberOf(tenantId);
    render(<TenantMembers />);
    expect(await screen.findByText('Grace Hopper')).toBeInTheDocument();
    expect(getTenantDetails).toHaveBeenCalledWith(tenantId);
    expect(logged).not.toHaveBeenCalled();
  });

  it('asks the server once for the only tenant when the sign-in names none', async () => {
    getUserTenantMembership.mockResolvedValue({ [tenantId]: { tenant_id: tenantId } });
    const { rerender } = render(<TenantMembers />);
    expect(await screen.findByText('Grace Hopper')).toBeInTheDocument();
    rerender(<TenantMembers title='Members' />);
    expect(getTenantDetails).toHaveBeenCalledWith(tenantId);
    expect(getUserTenantMembership).toHaveBeenCalledTimes(1);
    expect(logged).not.toHaveBeenCalled();
  });

  it.each([
    ['no tenant', () => Promise.resolve({})],
    ['several tenants', () => Promise.resolve({ 'tenant-1': {}, 'tenant-2': {} })],
  ])('a user of %s by the answer of the server sees nothing, or the one line on the page', async (_, answer) => {
    getUserTenantMembership.mockImplementation(answer);
    const { unmount } = render(<TenantMembers />);
    await vi.waitFor(() => expect(logged).toHaveBeenCalledWith(expect.stringContaining('tenantId')));
    nothing();
    expect(getUserTenantMembership).toHaveBeenCalledTimes(1);
    unmount();
    render(<TenantMembersPage />);
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent(line);
    expect(getTenantDetails).not.toHaveBeenCalled();
  });

  it('a failed question for the tenant shows nothing, and on the page that the members could not be loaded', async () => {
    getUserTenantMembership.mockRejectedValue(refusal(500, 'error.storage'));
    const { unmount } = render(<TenantMembers />);
    await vi.waitFor(() => expect(logged).toHaveBeenCalledWith(expect.stringContaining('could not be read')));
    nothing();
    expect(getUserTenantMembership).toHaveBeenCalledTimes(1);
    unmount();
    render(<TenantMembersPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't load the members.");
    expect(screen.queryByText(line)).not.toBeInTheDocument();
  });

  it('does not show the tenant of the user before', async () => {
    getUserTenantMembership.mockResolvedValueOnce({ [tenantId]: {} }).mockReturnValueOnce(deferred().promise);
    const { rerender } = render(<TenantMembers />);
    await screen.findByText('Grace Hopper');
    vi.mocked(useUser).mockReturnValue({ id: 'user-b' });
    rerender(<TenantMembers title='Members' />);
    nothing();
    expect(getTenantDetails).toHaveBeenCalledTimes(1);
  });

  it('a user of several tenants sees nothing, or the one line on the page, and the console names the prop', () => {
    memberOf('tenant-1', 'tenant-2');
    const { unmount } = render(<TenantMembers />);
    nothing();
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('tenantId'));
    unmount();
    render(<TenantMembersPage />);
    expect(screen.getByRole('alert')).toHaveTextContent(line);
    expect(getTenantDetails).not.toHaveBeenCalled();
    expect(getUserTenantMembership).not.toHaveBeenCalled();
  });
});

it('follows a change of the tenants in the open page', async () => {
  memberOf(tenantId);
  const { rerender } = render(<TenantMembers />);
  await screen.findByText('Grace Hopper');
  memberOf('tenant-2');
  rerender(<TenantMembers title='Members' />);
  await vi.waitFor(() => expect(getTenantDetails).toHaveBeenLastCalledWith('tenant-2'));
  memberOf(tenantId, 'tenant-2');
  rerender(<TenantMembers />);
  nothing();
});

it('the prop wins over the tenant of the user', async () => {
  memberOf('tenant-2');
  render(<TenantMembers tenantId={tenantId} />);
  await screen.findByText('Grace Hopper');
  expect(getTenantDetails).toHaveBeenCalledWith(tenantId);
});

describe('a member who may not manage', () => {
  it('sees nothing, neither while the list is read nor after', async () => {
    const answer = Promise.withResolvers<never>();
    getTenantDetails.mockReturnValue(answer.promise);
    render(<TenantMembers tenantId={tenantId} />);
    nothing();
    answer.reject(refusal(403, refusedId));
    await vi.waitFor(() => expect(getTenantDetails).toHaveBeenCalled());
    await new Promise((done) => setTimeout(done));
    nothing();
  });

  it('sees the one line on the page', async () => {
    getTenantDetails.mockRejectedValue(refusal(403, refusedId));
    render(<TenantMembersPage tenantId={tenantId} />);
    expect(await screen.findByText(line)).toBeInTheDocument();
  });
});

it.each([
  ['the return address of the provider', undefined, 'https://app.example.com/'],
  ['no return address when invitationUrl is set', '/join', undefined],
])('sends %s with an invitation', async (_, invitationUrl, callback) => {
  getTenantDetails.mockResolvedValue(tenantFixture());
  requestInviteLink.mockResolvedValue({ link: 'https://auth.example.com/invite' });
  const gate = { invitationCallback: 'https://app.example.com/' };
  render(
    <NavigationContext.Provider value={{ gate } as unknown as NavigationContextType}>
      <TenantMembers tenantId={tenantId} invitationUrl={invitationUrl} />
    </NavigationContext.Provider>,
  );
  await userEvent.type(await screen.findByLabelText('Email (optional)'), 'new@example.com');
  await userEvent.click(screen.getByRole('button', { name: 'Invite' }));
  await vi.waitFor(() => expect(requestInviteLink).toHaveBeenCalledTimes(1));
  expect(requestInviteLink.mock.calls[0]?.[0].callback).toBe(callback);
});

it('a failed first read shows its error, and the card stays while it is read again', async () => {
  getTenantDetails.mockRejectedValueOnce(refusal(500, 'error.storage'));
  render(<TenantMembers tenantId={tenantId} />);
  const retry = await screen.findByRole('button', { name: 'Try again' });
  const second = deferred<ReturnType<typeof tenantFixture>>();
  getTenantDetails.mockReturnValue(second.promise);
  await userEvent.click(retry);
  expect(screen.getByText('Loading…')).toBeInTheDocument();
  second.resolve(tenantFixture());
  expect(await screen.findByText('Grace Hopper')).toBeInTheDocument();
});
