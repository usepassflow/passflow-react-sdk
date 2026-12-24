import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { appId } from '@/components/provider/__tests__/support/federated-harness';
import type { NavigateOptions } from '@/context/navigation-context';
import { useAppSettings } from '@/hooks/use-app-settings';
import { useLeaveStep } from '@/hooks/use-leave-step';
import { leaveSearch } from '@/utils/hosted-entry';
import { signInSearch } from '@/utils/second-factor';
import { failure, openPage, provider, settings } from './support/hosted-page';

const shared = 'state=Mixed%2BCase&appid=' + appId + '&scope=openid&scope=email&custom=a%26b&invite_token=invite';
const parent = '&parent_challenge_id=ParentA';
const identifiers = '&reason=old&email=a%40example.test&phone=%2B12025550110&username=reader';
const errors = '&code=dead&error=failed&error_description=old&error_uri=old&message=text&error=again';
const attempt = '&challenge_id=c&expires_at=42&match_code=m&otp=123&flow=x&token=stale&redirect_url=expired';
const entries = (query: string) => Array.from(new URLSearchParams(query).entries()).sort();

it('leaving a step drops the error, the attempt and the old identifiers, and asks for a new sign-in', () => {
  const kept = '?' + shared + parent;
  const query = kept + '&prompt=consent' + identifiers + errors + attempt;
  expect(entries(leaveSearch(query))).toEqual(entries(kept + '&prompt=login'));
});

describe('Leaving a step', () => {
  it.each([false, true])(
    'opens the sign-in of this mount and keeps the identifiers only for a parent request: %s',
    async (hasParent) => {
      const keep = '?' + shared + (hasParent ? parent : '');
      const query = keep + '&prompt=consent' + identifiers + attempt + '&error=old&message=old';
      const net = openPage('/web/two-factor-verify', query);
      net.endpoints.set('/oidc/requests/ParentA', {
        data: { request_id: 'ParentA', redirect_uri: 'https://rp.example/cb' },
      });
      net.endpoints.set('/auth/session/exchange', failure(401, 'error.api.hosted_session.required'));
      const moves: NavigateOptions[] = [];
      const { result } = renderHook(
        () => ({
          app: useAppSettings().appSettings,
          leave: useLeaveStep('/web/signin'),
        }),
        {
          wrapper: provider({
            navigate: (to) => {
              moves.push(to);
            },
          }),
        },
      );
      await net.releaseSettings(settings(net));
      await waitFor(() => expect(result.current.app).toBeTruthy());
      act(() => result.current.leave(signInSearch(query)));
      expect(moves).toHaveLength(1);
      expect(moves[0]?.to).toBe('/web/signin');
      expect(entries(moves[0]?.search ?? '')).toEqual(
        entries(keep + (hasParent ? '&prompt=consent' + identifiers : '&prompt=login')),
      );
    },
  );
});
