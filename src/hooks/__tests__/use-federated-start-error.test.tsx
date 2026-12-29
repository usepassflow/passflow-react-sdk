import {
  ANTI_BOT_FAILED_ERROR_ID,
  PassflowError,
  PassflowEvent,
  SERVICE_UNAVAILABLE_ERROR_ID,
  SERVICE_UNAVAILABLE_MESSAGE,
  SIGN_IN_REFUSED_ERROR_ID,
} from '@passflow/core';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useFederatedStartError } from '@/hooks/use-federated-start-error';
import { antiBotErrorMessage, federatedStartErrorMessage, federatedStartFailedMessage } from '@/utils/auth-error';

type Subscriber = { onAuthChange: (eventType: PassflowEvent, payload?: unknown) => void };

const subscribers = new Set<Subscriber>();
const passflow = {
  subscribe: vi.fn((subscriber: Subscriber) => subscribers.add(subscriber)),
  unsubscribe: vi.fn((subscriber: Subscriber) => subscribers.delete(subscriber)),
};

vi.mock('@/hooks/use-passflow', () => ({ usePassflow: () => passflow }));

const refusedCopy = 'Sign-ins from this network are paused.';
const serverError = (id: string, message = 'Server text', status = 403) =>
  new PassflowError({ id, message, status, location: '/auth/federated/start/google', time: '' });

const emit = (eventType: PassflowEvent, payload: unknown) =>
  act(() => {
    for (const subscriber of [...subscribers]) subscriber.onAuthChange(eventType, payload);
  });
const failRedirect = (originalError: unknown, operation = 'federated.redirect') =>
  emit(PassflowEvent.Error, { operation, message: 'failed', originalError });
const noop = () => undefined;

beforeEach(() => {
  vi.clearAllMocks();
  subscribers.clear();
});

describe('useFederatedStartError', () => {
  it('ignores a federated.redirect error before any start', () => {
    const { result } = renderHook(() => useFederatedStartError());

    failRedirect(serverError(ANTI_BOT_FAILED_ERROR_ID));

    expect(result.current.error).toBeNull();
  });

  it('shows the anti-bot message for a refused check after a start', () => {
    const { result } = renderHook(() => useFederatedStartError());
    const run = vi.fn();

    act(() => result.current.start(run));
    failRedirect(serverError(ANTI_BOT_FAILED_ERROR_ID));

    expect(run).toHaveBeenCalledTimes(1);
    expect(result.current.error).toBe(antiBotErrorMessage);
  });

  it("shows the server's message for a refused sign-in", () => {
    const { result } = renderHook(() => useFederatedStartError());

    act(() => result.current.start(noop));
    failRedirect(serverError(SIGN_IN_REFUSED_ERROR_ID, refusedCopy));

    expect(result.current.error).toBe(refusedCopy);
  });

  it('shows the fixed copy for anything else, and for a start that throws', () => {
    const { result } = renderHook(() => useFederatedStartError());

    act(() => result.current.start(noop));
    failRedirect(new Error('network down'));
    expect(result.current.error).toBe(federatedStartFailedMessage);

    act(() => result.current.clear());
    expect(result.current.error).toBeNull();

    act(() =>
      result.current.start(() => {
        throw new Error('no app id');
      }),
    );
    expect(result.current.error).toBe(federatedStartFailedMessage);
  });

  it('hears a failed SSO start, which has its own operation', () => {
    const { result } = renderHook(() => useFederatedStartError());

    act(() => result.current.start(noop));
    failRedirect(serverError(ANTI_BOT_FAILED_ERROR_ID), 'sso.redirect');
    expect(result.current.error).toBe(antiBotErrorMessage);

    act(() => result.current.start(noop));
    failRedirect(serverError('error.auth.flow.connection.required', refusedCopy), 'sso.redirect');
    expect(result.current.error).toBe(refusedCopy);

    act(() => result.current.start(noop));
    failRedirect(serverError('error.unlisted'), 'sso.redirect');
    expect(result.current.error).toBe("We couldn't start the sign-in. Try again.");
  });

  it('ignores errors of other operations and other events', () => {
    const { result } = renderHook(() => useFederatedStartError());

    act(() => result.current.start(noop));
    failRedirect(serverError(ANTI_BOT_FAILED_ERROR_ID), 'sign-in');
    emit(PassflowEvent.SignIn, { operation: 'federated.redirect' });

    expect(result.current.error).toBeNull();
  });

  it('counts one failure per start, and a new start clears the message', () => {
    const { result } = renderHook(() => useFederatedStartError());

    act(() => result.current.start(noop));
    failRedirect(serverError(ANTI_BOT_FAILED_ERROR_ID));
    act(() => result.current.clear());
    failRedirect(serverError(ANTI_BOT_FAILED_ERROR_ID));
    expect(result.current.error).toBeNull();

    act(() => result.current.start(noop));
    failRedirect(serverError(ANTI_BOT_FAILED_ERROR_ID));
    expect(result.current.error).toBe(antiBotErrorMessage);
    act(() => result.current.start(noop));
    expect(result.current.error).toBeNull();
  });

  it('a page restored from the back-forward cache ends the start', () => {
    const { result } = renderHook(() => useFederatedStartError());

    act(() => result.current.start(noop));
    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    failRedirect(serverError(ANTI_BOT_FAILED_ERROR_ID));

    expect(result.current.error).toBeNull();
  });

  it('a page shown without the cache keeps the start', () => {
    const { result } = renderHook(() => useFederatedStartError());

    act(() => result.current.start(noop));
    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false }));
    });
    failRedirect(serverError(ANTI_BOT_FAILED_ERROR_ID));

    expect(result.current.error).toBe(antiBotErrorMessage);
  });

  it('unsubscribes on unmount', () => {
    const { unmount } = renderHook(() => useFederatedStartError());

    unmount();

    expect(subscribers.size).toBe(0);
  });
});

describe('federatedStartErrorMessage', () => {
  it.each([
    ['a failed anti-bot check', serverError(ANTI_BOT_FAILED_ERROR_ID), antiBotErrorMessage],
    ['a refused sign-in', serverError(SIGN_IN_REFUSED_ERROR_ID, `  ${refusedCopy}  `), refusedCopy],
    ['a refused sign-in with no text', serverError(SIGN_IN_REFUSED_ERROR_ID, ' '), federatedStartFailedMessage],
    ['Passflow unavailable', serverError(SERVICE_UNAVAILABLE_ERROR_ID, 'x', 503), SERVICE_UNAVAILABLE_MESSAGE],
    ['an unlisted id', serverError('error.federated.provider.unknown', 'raw', 400), federatedStartFailedMessage],
    ['a plain error', new Error('boom'), federatedStartFailedMessage],
    ['nothing', undefined, federatedStartFailedMessage],
  ])('%s', (_name, error, message) => {
    expect(federatedStartErrorMessage(error)).toBe(message);
  });
});
