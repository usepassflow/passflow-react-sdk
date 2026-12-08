import { getConfig } from '@testing-library/react';
import type { Mock } from 'vitest';

/*
 * Event-driven waits for tests. Each resolves on the event it waits for: a mock's first
 * call, or an element appearing in the document. Neither has a clock of its own, because
 * the work it waits on (promises and React renders) has none either; the test's own
 * timeout is the only limit. Both run through Testing Library's asyncWrapper, which turns
 * React's act environment off while waiting, so updates render as they would in an app.
 */

const settle = <T>(promise: Promise<T>): Promise<T> => getConfig().asyncWrapper(() => promise) as Promise<T>;

// Resolves on the mock's first call, or at once if it was already called. The call passes
// through to the mock's current implementation unchanged.
export const untilCalled = (mock: Mock): Promise<void> => {
  if (mock.mock.calls.length > 0) return settle(Promise.resolve());
  return settle(
    new Promise<void>((resolve) => {
      const implementation = mock.getMockImplementation();
      mock.mockImplementation((...args: unknown[]) => {
        mock.mockImplementation(implementation ?? (() => undefined));
        resolve();
        return implementation?.(...args);
      });
    }),
  );
};

// Resolves with the first non-null result of the query, checked now and after each change
// to the document. A query that throws (several matches, say) rejects with its error.
export const until = <T extends Element>(query: () => T | null): Promise<T> => {
  const found = query();
  if (found) return settle(Promise.resolve(found));
  return settle(
    new Promise<T>((resolve, reject) => {
      const observer = new MutationObserver(() => {
        let element: T | null;
        try {
          element = query();
        } catch (error) {
          observer.disconnect();
          reject(error);
          return;
        }
        if (!element) return;
        observer.disconnect();
        resolve(element);
      });
      observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    }),
  );
};
