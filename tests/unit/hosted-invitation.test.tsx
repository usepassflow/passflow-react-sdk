import type { Passflow } from '@passflow/core';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { InvitationJoin } from '@/components/form/invitation-join';
import { appId, deferred, type HttpReply, jwt } from '@/components/provider/__tests__/support/federated-harness';
import { usePassflow } from '@/hooks';
import { calls, failure, infoPath, openPage, person, provider, settings, signedOut } from './support/hosted-page';
import { scenario } from './support/hosted-scenarios';

const changed = 'Your sign-in changed or could not be checked. Reopen this page.';
const join = '/user/tenant/join';
const destination = 'https://app.example/invited?from=mail';

describe(scenario('Same person before writing') + ' an invitation acceptance', () => {
  it.each(['same', 'changed', 'failed', 'ended'] as const)('checks the person before Join: %s', async (reason) => {
    const token = jwt({
      type: 'invite', aud: [appId], invite_id: 'invite', tenant_name: 'Workspace', redirect_url: destination,
      email: 'reader@example.test', passflow_tm: { team: { tenant_id: 'team', groups: {} } },
    });
    const net = openPage('/web/invitation', '?invite_token=' + token);
    const events: string[] = [];
    net.endpoints.set(join, { data: { tenant_id: 'team' } });
    render(<InvitationJoin signInPath='/web/signin' />, {
      wrapper: provider({ upgrade: { onSignInRequired: () => { events.push('sign-in'); } } }),
    });
    await net.releaseSettings(settings(net));
    const button = await screen.findByTestId('invitation-accept');
    const read = deferred<HttpReply>();
    net.endpoints.set(infoPath, read.promise);
    const count = calls(net, infoPath).length;
    fireEvent.click(button);
    await waitFor(() => expect(calls(net, infoPath)).toHaveLength(count + 1));
    expect(calls(net, join)).toEqual([]);
    expect(net.forwards).toEqual([]);
    const answers = { same: person(), changed: person('other'), failed: failure(500), ended: signedOut };
    await act(async () => { read.resolve(answers[reason]); });
    if (reason === 'same') {
      await waitFor(() => expect(net.forwards).toEqual([destination + '&joined_tenant_id=team']));
      expect(calls(net, join)).toHaveLength(1);
      expect(calls(net, join)[0]?.body.invite_token).toBe(token);
      return;
    }
    if (reason === 'ended') {
      await waitFor(() => expect(events).toEqual(['sign-in']));
      expect(screen.queryByText(changed)).toBeNull();
    } else {
      expect(await screen.findByText(changed)).toBeTruthy();
      expect(events).toEqual([]);
    }
    expect(calls(net, join)).toEqual([]);
    expect(net.forwards).toEqual([]);
  });
});

describe('the account an invitation page names', () => {
  const question = 'Continue with this account, or switch accounts?';
  const named = (sub: string, fields: Record<string, string> = { account: sub + '@example.test' }) => ({
    data: { ...person(sub).data, ...fields },
  });

  const openInvitation = async (info: HttpReply = named('reader')) => {
    const token = jwt({
      type: 'invite', aud: [appId], invite_id: 'invite', tenant_name: 'Workspace', redirect_url: destination,
      email: 'reader@example.test', passflow_tm: { team: { tenant_id: 'team', groups: {} } },
    });
    const net = openPage('/web/invitation', '?invite_token=' + token, info);
    let passflow: Passflow | undefined;
    const Page = () => {
      passflow = usePassflow();
      return <InvitationJoin signInPath='/web/signin' />;
    };
    render(<Page />, { wrapper: provider({ upgrade: { onSignInRequired: () => undefined } }) });
    await net.releaseSettings(settings(net));
    const page = await screen.findByTestId('invitation-join');
    const readAgain = async (answer: HttpReply) => {
      net.endpoints.set(infoPath, answer);
      await act(async () => { await passflow?.hostedSession?.refresh(); });
    };
    return { net, page, readAgain };
  };

  it('names the account in full', async () => {
    const { page } = await openInvitation();
    expect(page.textContent).toContain("You're signed in as reader@example.test.");
    expect(page.textContent).toContain(question);
  });

  it.each<[string, Record<string, string>]>([
    ['no account', {}],
    ['an empty account', { account: '' }],
    ['only a masked hint', { account_hint: 'r***@example.test' }],
  ])('says nothing about the account with %s', async (_name, fields) => {
    const { page } = await openInvitation(named('reader', fields));
    expect(page.textContent).not.toMatch(/signed in/i);
    expect(page.textContent).toContain(question);
  });

  it.each([['another person signs in', named('other')], ['the session ends', signedOut]])('names nobody once %s', async (_name, answer) => {
    const { page, readAgain } = await openInvitation();
    expect(page.textContent).toContain('reader@example.test');
    await readAgain(answer);
    expect(screen.getByTestId('invitation-join')).toBe(page);
    expect(page.textContent).not.toMatch(/signed in as|@example/i);
    expect(page.textContent).toContain(question);
  });

  it('keeps the name while Accept checks the person', async () => {
    const { net, page } = await openInvitation();
    const read = deferred<HttpReply>();
    net.endpoints.set(infoPath, read.promise);
    fireEvent.click(screen.getByTestId('invitation-accept'));
    await waitFor(() => expect(page.getAttribute('aria-busy')).toBe('true'));
    expect(page.textContent).toContain("You're signed in as reader@example.test.");
    await act(async () => { read.resolve(failure(500)); });
    expect(await screen.findByText(changed)).toBeTruthy();
  });

  it.each([['changed to a person it cannot name', named('other', {})], ['failed', failure(500)]])('asks nothing about "this account" once the check has %s', async (_name, answer) => {
    const { net, page } = await openInvitation();
    expect(page.textContent).toContain(question);
    net.endpoints.set(infoPath, answer);
    fireEvent.click(screen.getByTestId('invitation-accept'));
    expect(await screen.findByText(changed)).toBeTruthy();
    expect(page.textContent).not.toContain(question);
    expect(page.textContent).not.toMatch(/signed in as/i);
  });

  it('names the new account when another person signed in, and joins them on the next Accept', async () => {
    const { net, page } = await openInvitation();
    net.endpoints.set(join, { data: { tenant_id: 'team' } });
    net.endpoints.set(infoPath, named('other'));
    fireEvent.click(screen.getByTestId('invitation-accept'));
    expect(await screen.findByText('Your sign-in changed. Check the account before you accept.')).toBeTruthy();
    expect(page.textContent).toContain("You're signed in as other@example.test.");
    expect(page.textContent).not.toContain('reader@example.test');
    expect(calls(net, join)).toEqual([]);
    expect(net.forwards).toEqual([]);

    fireEvent.click(screen.getByTestId('invitation-accept'));
    await waitFor(() => expect(net.forwards).toEqual([destination + '&joined_tenant_id=team']));
    expect(calls(net, join)).toHaveLength(1);
  });

  it('still asks after an ordinary join error', async () => {
    const { net, page } = await openInvitation();
    net.endpoints.set(join, failure(500));
    fireEvent.click(screen.getByTestId('invitation-accept'));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText(changed)).toBeNull();
    expect(page.textContent).toContain("You're signed in as reader@example.test.");
    expect(page.textContent).toContain(question);
  });
});
