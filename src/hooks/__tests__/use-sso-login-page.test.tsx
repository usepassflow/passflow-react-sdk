import type { AppSettings, PassflowSsoLoginPage } from '@passflow/core';
import { PassflowError } from '@passflow/core';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PassflowProvider } from '@/components/provider/passflow-provider';
import { appSettingsFixture, passflowSettingsFixture, stubBrowserApis } from '../../../tests/unit/support/passflow-fixtures';
import { useSsoLoginPage } from '../use-sso-login-page';

// Core is real but for the reads the page makes.
const core = vi.hoisted(() => ({ reads: [] as string[], answer: (_id: string): Promise<unknown> => Promise.resolve({}) }));

vi.mock('@passflow/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@passflow/core')>();
  class TestPassflow extends actual.Passflow {
    async getAppSettings() {
      return appSettingsFixture as unknown as AppSettings;
    }
    async getPasswordPolicySettings() {
      return passflowSettingsFixture.password_policy as never;
    }
    async ssoLoginPage(id: string) {
      core.reads.push(id);
      return (await core.answer(id)) as PassflowSsoLoginPage;
    }
  }
  return { ...actual, Passflow: TestPassflow };
});

const okta = { id: 'conn-okta', name: 'Okta', provider: 'oidc' };
const acme = { company: 'Acme', connection: okta };
const refusal = (id: string, status: number) =>
  new PassflowError({ id, message: 'The words of the server.', status, location: '', time: '' });

const open = (appId?: string, id = okta.id) =>
  renderHook((connection: string) => useSsoLoginPage(connection), {
    initialProps: id,
    wrapper: ({ children }: PropsWithChildren) => (
      <PassflowProvider appId={appId} url='https://auth.example.com' signInRequired={false}>
        {children}
      </PassflowProvider>
    ),
  });

beforeEach(() => {
  stubBrowserApis();
  vi.stubGlobal('fetch', () => new Promise(() => undefined));
  core.reads.length = 0;
  core.answer = async () => acme;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('useSsoLoginPage', () => {
  it('loads, then gives the company and its connection', async () => {
    const { result } = open('app-1');
    expect(result.current.state).toEqual({ kind: 'loading' });
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'ready', ...acme }));
    expect(new Set(core.reads)).toEqual(new Set([okta.id]));
  });

  it('gives no company for a connection of the whole service', async () => {
    core.answer = async () => ({ connection: okta });
    const { result } = open('app-1');
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'ready', connection: okta }));
  });

  it('reads nothing until the app id is known', async () => {
    const { result } = open();
    await act(async () => {});
    expect(core.reads).toEqual([]);
    expect(result.current.state).toEqual({ kind: 'loading' });
  });

  it('is not found for the 404 of the server', async () => {
    core.answer = async () => {
      throw refusal('error.sso.login_page.not_found', 404);
    };
    const { result } = open('app-1');
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'not-found' }));
  });

  it.each([
    ['a network failure', new Error('Network Error'), "We couldn't load this page. Try again."],
    ['an unlisted id', refusal('error.unlisted', 500), "We couldn't load this page. Try again."],
    ['a listed id', refusal('error.auth.flow.connection.required', 403), 'The words of the server.'],
  ])('failed with %s: a message, and retry reads again', async (_name, error, message) => {
    core.answer = async () => {
      throw error;
    };
    const { result } = open('app-1');
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'failed', message }));

    core.answer = async () => acme;
    const before = core.reads.length;
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'ready', ...acme }));
    expect(core.reads.length).toBeGreaterThan(before);
  });

  it('an answer for the connection before does not show for the next one', async () => {
    let answerFirst: (page: unknown) => void = () => undefined;
    const other = { company: 'Globex', connection: { ...okta, id: 'conn-globex' } };
    core.answer = (id) =>
      id === okta.id
        ? new Promise((resolve) => {
            answerFirst = resolve;
          })
        : Promise.resolve(other);
    const { result, rerender } = open('app-1');
    await waitFor(() => expect(core.reads).toContain(okta.id));
    rerender('conn-globex');
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'ready', ...other }));
    await act(async () => answerFirst(acme));
    expect(result.current.state).toEqual({ kind: 'ready', ...other });
  });
});
