import {
  ENTERPRISE_CONNECTION_AMBIGUOUS_ERROR_ID,
  ENTERPRISE_EMAIL_INVALID_ERROR_ID,
  ENTERPRISE_NO_CONNECTION_ERROR_ID,
  ENTERPRISE_START_INPUT_ERROR_ID,
  type PassflowEnterpriseConnection,
  PassflowError,
  PassflowEvent,
} from '@passflow/core';
import { act, renderHook } from '@testing-library/react';
import type { FC, PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  enterpriseConnectionAmbiguousMessage,
  enterpriseEmailInvalidMessage,
  enterpriseNotAvailableMessage,
  enterpriseSsoFailedMessage,
  enterpriseStartInputMessage,
} from '@/utils/auth-error';
import { initialState, PassflowContext, type PassflowContextType } from '../../context/passflow-context';
import { useEnterpriseSso } from '../use-enterprise-sso';

type Subscriber = { onAuthChange: (eventType: PassflowEvent, payload?: unknown) => void };

/** A passflow double whose subscribe/unsubscribe keep a real subscriber list, so a test can deliver an event. */
const createPassflow = () => {
  const subscribers = new Map<Subscriber, PassflowEvent[] | undefined>();
  return {
    enterpriseResolve: vi.fn(),
    enterpriseStart: vi.fn(),
    createEnterpriseAuthUrl: vi.fn(),
    federatedAuthWithRedirect: vi.fn(),
    federatedAuthWithPopup: vi.fn(),
    subscribe: vi.fn((subscriber: Subscriber, events?: PassflowEvent[]) => {
      subscribers.set(subscriber, events);
    }),
    unsubscribe: vi.fn((subscriber: Subscriber) => {
      subscribers.delete(subscriber);
    }),
    emit: (eventType: PassflowEvent, payload: unknown) => {
      for (const [subscriber, events] of [...subscribers]) {
        if (!events || events.includes(eventType)) subscriber.onAuthChange(eventType, payload);
      }
    },
  };
};

const email = 'ada@acme.example';
const okta: PassflowEnterpriseConnection = { connection_id: 'okta-1', display_name: 'Acme Okta', protocol: 'oidc' };
const entra: PassflowEnterpriseConnection = { connection_id: 'entra-2', display_name: 'Acme Entra ID', protocol: 'saml' };

const serverError = (id: string, status = 400) =>
  new PassflowError({ id, message: 'Server text', status, location: '', time: '' });

const rateLimited = () =>
  Object.assign(new Error('Request failed with status code 429'), { response: { status: 429, data: {} } });

const startFailure = (id: string, operation = 'federated.redirect') => ({
  message: 'Server text',
  operation,
  code: id,
  originalError: serverError(id),
});

const errorIds = [
  ['ENTERPRISE_EMAIL_INVALID_ERROR_ID', ENTERPRISE_EMAIL_INVALID_ERROR_ID, enterpriseEmailInvalidMessage],
  ['ENTERPRISE_NO_CONNECTION_ERROR_ID', ENTERPRISE_NO_CONNECTION_ERROR_ID, enterpriseNotAvailableMessage],
  ['ENTERPRISE_CONNECTION_AMBIGUOUS_ERROR_ID', ENTERPRISE_CONNECTION_AMBIGUOUS_ERROR_ID, enterpriseConnectionAmbiguousMessage],
  ['ENTERPRISE_START_INPUT_ERROR_ID', ENTERPRISE_START_INPUT_ERROR_ID, enterpriseStartInputMessage],
] as const;

describe('useEnterpriseSso', () => {
  let passflow: ReturnType<typeof createPassflow>;
  let start: ReturnType<typeof vi.fn>;

  const setup = () => {
    const context: PassflowContextType = {
      state: { ...initialState },
      dispatch: vi.fn(),
      passflow: passflow as any,
    };
    const wrapper: FC<PropsWithChildren> = ({ children }) => (
      <PassflowContext.Provider value={context}>{children}</PassflowContext.Provider>
    );
    return renderHook(() => useEnterpriseSso(start), { wrapper }).result;
  };

  type Hook = ReturnType<typeof setup>;

  const open = (result: Hook) => act(() => result.current.open());

  /** Submits and waits for the lookup to settle, whichever way it ends. */
  const submit = (result: Hook, address = email) =>
    act(async () => {
      await result.current.submitEmail(address).catch(() => undefined);
    });

  const openAndSubmit = async (result: Hook) => {
    open(result);
    await submit(result);
  };

  const emit = (payload: unknown) => act(() => passflow.emit(PassflowEvent.Error, payload));

  beforeEach(() => {
    passflow = createPassflow();
    start = vi.fn();
  });

  afterEach(() => {
    // Forbidden: the GET start form and the direct enterprise start.
    expect(passflow.createEnterpriseAuthUrl).not.toHaveBeenCalled();
    expect(passflow.enterpriseStart).not.toHaveBeenCalled();
  });

  describe('open (REQ-2, REQ-3)', () => {
    it('starts idle', () => {
      expect(setup().current.step).toEqual({ kind: 'idle' });
    });

    it('moves from idle to an email step that is neither busy nor in error', () => {
      const result = setup();

      open(result);

      expect(result.current.step).toEqual({ kind: 'email', busy: false, error: null });
    });
  });

  describe('one connection (REQ-4)', () => {
    it('resolves the typed email', async () => {
      passflow.enterpriseResolve.mockResolvedValue({ available: true, connections: [okta] });
      const result = setup();

      await openAndSubmit(result);

      expect(passflow.enterpriseResolve).toHaveBeenCalledTimes(1);
      expect(passflow.enterpriseResolve).toHaveBeenCalledWith(email);
    });

    it('starts conn_<connection_id> at once with the email as the login hint, with no picker', async () => {
      passflow.enterpriseResolve.mockResolvedValue({ available: true, connections: [okta] });
      const result = setup();

      await openAndSubmit(result);

      expect(start).toHaveBeenCalledTimes(1);
      expect(start).toHaveBeenCalledWith('conn_okta-1', email);
      expect(result.current.step.kind).not.toBe('picker');
    });

    it('stays busy while the start is in flight', async () => {
      passflow.enterpriseResolve.mockResolvedValue({ available: true, connections: [okta] });
      const result = setup();

      await openAndSubmit(result);

      expect(result.current.step).toMatchObject({ kind: 'email', busy: true });
    });

    const showPage = (persisted: boolean) =>
      act(() => {
        window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));
      });

    it('takes input again when the browser restores the page after a start', async () => {
      passflow.enterpriseResolve.mockResolvedValue({ available: true, connections: [okta] });
      const result = setup();
      await openAndSubmit(result);

      showPage(true);

      expect(result.current.step).toEqual({ kind: 'email', busy: false, error: null });
      await act(() => result.current.submitEmail(email));
      expect(start).toHaveBeenCalledTimes(2);
    });

    it('stays busy on a page show that restored nothing', async () => {
      passflow.enterpriseResolve.mockResolvedValue({ available: true, connections: [okta] });
      const result = setup();
      await openAndSubmit(result);

      showPage(false);

      expect(result.current.step).toMatchObject({ kind: 'email', busy: true });
    });
  });

  describe('two or more connections (REQ-5)', () => {
    it('shows the picker with the resolved connections and starts nothing', async () => {
      passflow.enterpriseResolve.mockResolvedValue({ available: true, connections: [okta, entra] });
      const result = setup();

      await openAndSubmit(result);

      expect(result.current.step).toEqual({ kind: 'picker', connections: [okta, entra], busy: false, error: null });
      expect(start).not.toHaveBeenCalled();
    });

    it('starts conn_<connection_id> of the chosen connection with the email as the login hint and turns busy', async () => {
      passflow.enterpriseResolve.mockResolvedValue({ available: true, connections: [okta, entra] });
      const result = setup();
      await openAndSubmit(result);

      act(() => result.current.choose('entra-2'));

      expect(start).toHaveBeenCalledTimes(1);
      expect(start).toHaveBeenCalledWith('conn_entra-2', email);
      expect(result.current.step).toMatchObject({ kind: 'picker', connections: [okta, entra], busy: true });
    });
  });

  describe('not available (REQ-6)', () => {
    it('shows the unavailable step when resolve answers available: false', async () => {
      passflow.enterpriseResolve.mockResolvedValue({ available: false, connections: [] });
      const result = setup();

      await openAndSubmit(result);

      expect(result.current.step).toEqual({ kind: 'unavailable' });
      expect(start).not.toHaveBeenCalled();
    });

    it('shows the unavailable step when resolve answers available: false with connections', async () => {
      passflow.enterpriseResolve.mockResolvedValue({ available: false, connections: [okta, entra] });
      const result = setup();

      await openAndSubmit(result);

      expect(result.current.step).toEqual({ kind: 'unavailable' });
      expect(start).not.toHaveBeenCalled();
    });

    it('shows the unavailable step when resolve answers with an empty list', async () => {
      passflow.enterpriseResolve.mockResolvedValue({ available: true, connections: [] });
      const result = setup();

      await openAndSubmit(result);

      expect(result.current.step).toEqual({ kind: 'unavailable' });
      expect(start).not.toHaveBeenCalled();
    });
  });

  describe('resolve rejected (REQ-8)', () => {
    it.each(errorIds)('shows the message of %s in the email step', async (_name, id, message) => {
      passflow.enterpriseResolve.mockRejectedValue(serverError(id));
      const result = setup();

      await openAndSubmit(result);

      expect(result.current.step).toEqual({ kind: 'email', busy: false, error: message });
      expect(start).not.toHaveBeenCalled();
    });

    it.each([
      ['a raw 429', rateLimited()],
      ['an unknown error id', serverError('error.api.enterprise.something_else', 500)],
      ['a network failure', new Error('Network Error')],
    ])('shows the generic SSO failure for %s', async (_name, error) => {
      passflow.enterpriseResolve.mockRejectedValue(error);
      const result = setup();

      await openAndSubmit(result);

      expect(result.current.step).toEqual({ kind: 'email', busy: false, error: enterpriseSsoFailedMessage });
      expect(start).not.toHaveBeenCalled();
    });

    it('lets the user submit again after a failure', async () => {
      passflow.enterpriseResolve.mockRejectedValueOnce(serverError(ENTERPRISE_EMAIL_INVALID_ERROR_ID));
      passflow.enterpriseResolve.mockResolvedValueOnce({ available: true, connections: [okta] });
      const result = setup();
      await openAndSubmit(result);

      await submit(result);

      expect(start).toHaveBeenCalledWith('conn_okta-1', email);
    });
  });

  describe('the login hint', () => {
    it('is the email of the last lookup, after going back and typing another one', async () => {
      passflow.enterpriseResolve.mockResolvedValue({ available: true, connections: [okta, entra] });
      const result = setup();
      await openAndSubmit(result);
      act(() => result.current.back());

      await submit(result, 'grace@acme.example');
      act(() => result.current.choose('okta-1'));

      expect(start).toHaveBeenCalledWith('conn_okta-1', 'grace@acme.example');
    });
  });

  describe('a start core could not make (REQ-8)', () => {
    it.each(errorIds)('ends the busy email step with the message of %s', async (_name, id, message) => {
      passflow.enterpriseResolve.mockResolvedValue({ available: true, connections: [okta] });
      const result = setup();
      await openAndSubmit(result);
      expect(result.current.step).toMatchObject({ kind: 'email', busy: true });

      emit(startFailure(id));

      expect(result.current.step).toEqual({ kind: 'email', busy: false, error: message });
    });

    it.each(errorIds)('ends the busy picker with the message of %s and keeps its connections', async (_name, id, message) => {
      passflow.enterpriseResolve.mockResolvedValue({ available: true, connections: [okta, entra] });
      const result = setup();
      await openAndSubmit(result);
      act(() => result.current.choose('okta-1'));

      emit(startFailure(id));

      expect(result.current.step).toEqual({ kind: 'picker', connections: [okta, entra], busy: false, error: message });
    });

    it('shows the generic SSO failure for an id it does not know', async () => {
      passflow.enterpriseResolve.mockResolvedValue({ available: true, connections: [okta] });
      const result = setup();
      await openAndSubmit(result);

      emit(startFailure('error.api.federated.something_else'));

      expect(result.current.step).toEqual({ kind: 'email', busy: false, error: enterpriseSsoFailedMessage });
    });

    it('lets the user choose again after a failed start', async () => {
      passflow.enterpriseResolve.mockResolvedValue({ available: true, connections: [okta, entra] });
      const result = setup();
      await openAndSubmit(result);
      act(() => result.current.choose('okta-1'));
      emit(startFailure(ENTERPRISE_START_INPUT_ERROR_ID));

      act(() => result.current.choose('entra-2'));

      expect(start).toHaveBeenLastCalledWith('conn_entra-2', email);
      expect(start).toHaveBeenCalledTimes(2);
    });
  });

  describe('events that must be ignored', () => {
    it('keeps the start busy on an Error event of another operation', async () => {
      passflow.enterpriseResolve.mockResolvedValue({ available: true, connections: [okta] });
      const result = setup();
      await openAndSubmit(result);
      const before = result.current.step;

      emit(startFailure(ENTERPRISE_START_INPUT_ERROR_ID, 'sign-in'));

      expect(result.current.step).toEqual(before);
      expect(result.current.step).toMatchObject({ kind: 'email', busy: true });
    });

    it('leaves the email step alone when no start is in flight', () => {
      const result = setup();
      open(result);

      emit(startFailure(ENTERPRISE_START_INPUT_ERROR_ID));

      expect(result.current.step).toEqual({ kind: 'email', busy: false, error: null });
    });

    it('leaves the picker alone when no start is in flight', async () => {
      passflow.enterpriseResolve.mockResolvedValue({ available: true, connections: [okta, entra] });
      const result = setup();
      await openAndSubmit(result);

      emit(startFailure(ENTERPRISE_START_INPUT_ERROR_ID));

      expect(result.current.step).toEqual({ kind: 'picker', connections: [okta, entra], busy: false, error: null });
    });

    it('stays idle when no start is in flight', () => {
      const result = setup();

      emit(startFailure(ENTERPRISE_START_INPUT_ERROR_ID));

      expect(result.current.step).toEqual({ kind: 'idle' });
    });
  });

  describe('busy lock', () => {
    it('ignores a second submit and the way back while the lookup is in flight', async () => {
      let answer: (value: { available: boolean; connections: PassflowEnterpriseConnection[] }) => void = () => undefined;
      passflow.enterpriseResolve.mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      const result = setup();
      open(result);
      let pending: Promise<void> = Promise.resolve();
      act(() => {
        pending = result.current.submitEmail(email).catch(() => undefined);
      });
      expect(result.current.step).toMatchObject({ kind: 'email', busy: true });

      await act(async () => {
        await Promise.race([
          result.current.submitEmail('second@acme.example').catch(() => undefined),
          new Promise((resolve) => setTimeout(resolve, 0)),
        ]);
      });
      act(() => result.current.back());

      expect(passflow.enterpriseResolve).toHaveBeenCalledTimes(1);
      expect(passflow.enterpriseResolve).toHaveBeenCalledWith(email);
      expect(result.current.step).toMatchObject({ kind: 'email', busy: true });

      await act(async () => {
        answer({ available: false, connections: [] });
        await pending;
      });
      expect(result.current.step).toEqual({ kind: 'unavailable' });
    });

    it('ignores the way back while a start is in flight', async () => {
      passflow.enterpriseResolve.mockResolvedValue({ available: true, connections: [okta, entra] });
      const result = setup();
      await openAndSubmit(result);
      act(() => result.current.choose('okta-1'));

      act(() => result.current.back());

      expect(result.current.step).toMatchObject({ kind: 'picker', busy: true });
    });
  });

  describe('back', () => {
    it('returns from the email step to idle', () => {
      const result = setup();
      open(result);

      act(() => result.current.back());

      expect(result.current.step).toEqual({ kind: 'idle' });
    });

    it('returns from the picker to the email step', async () => {
      passflow.enterpriseResolve.mockResolvedValue({ available: true, connections: [okta, entra] });
      const result = setup();
      await openAndSubmit(result);

      act(() => result.current.back());

      expect(result.current.step).toMatchObject({ kind: 'email', busy: false });
    });

    it('returns from the unavailable step to the email step', async () => {
      passflow.enterpriseResolve.mockResolvedValue({ available: false, connections: [] });
      const result = setup();
      await openAndSubmit(result);

      act(() => result.current.back());

      expect(result.current.step).toMatchObject({ kind: 'email', busy: false });
    });
  });

  describe('close', () => {
    it('returns from the email step to idle', () => {
      const result = setup();
      open(result);

      act(() => result.current.close());

      expect(result.current.step).toEqual({ kind: 'idle' });
    });

    it('returns from the picker to idle', async () => {
      passflow.enterpriseResolve.mockResolvedValue({ available: true, connections: [okta, entra] });
      const result = setup();
      await openAndSubmit(result);

      act(() => result.current.close());

      expect(result.current.step).toEqual({ kind: 'idle' });
    });

    it('returns from the unavailable step to idle', async () => {
      passflow.enterpriseResolve.mockResolvedValue({ available: false, connections: [] });
      const result = setup();
      await openAndSubmit(result);

      act(() => result.current.close());

      expect(result.current.step).toEqual({ kind: 'idle' });
    });

    it('opens an empty email step again after closing an email step in error', async () => {
      passflow.enterpriseResolve.mockRejectedValue(serverError(ENTERPRISE_EMAIL_INVALID_ERROR_ID));
      const result = setup();
      await openAndSubmit(result);
      act(() => result.current.close());

      open(result);

      expect(result.current.step).toEqual({ kind: 'email', busy: false, error: null });
    });
  });
});
