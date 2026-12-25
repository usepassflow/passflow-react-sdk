import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { InvitationJoin } from '@/components/form/invitation-join';
import { appId, deferred, type HttpReply, jwt } from '@/components/provider/__tests__/support/federated-harness';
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
