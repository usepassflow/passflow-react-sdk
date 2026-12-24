import { PassflowFlow, PassflowProvider } from '@passflow/react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { providerConfig, stubBrowserApis } from './support/passflow-fixtures';

const urls: string[] = [];

beforeEach(() => {
  stubBrowserApis();
  urls.length = 0;
  const answered = fetch;
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    urls.push(input instanceof Request ? input.url : String(input));
    return answered(input);
  });
  vi.spyOn(XMLHttpRequest.prototype, 'open').mockImplementation(function (this: XMLHttpRequest, _method, url) {
    urls.push(String(url));
    Object.assign(this, { url: String(url), readyState: 1 });
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const settingsReads = () => urls.filter((url) => url.includes('/app/settings'));

const renderAt = (path: string) => {
  window.history.replaceState(null, '', path);
  render(
    <PassflowProvider {...providerConfig}>
      <PassflowFlow pathPrefix='/auth' />
    </PassflowProvider>,
  );
};

test('a flow reads the app settings on its own path', async () => {
  renderAt('/auth/signin');
  await screen.findByRole('heading', { name: /sign in/i });
  expect(settingsReads()).toHaveLength(1);
});

test('a flow outside its path reads no app settings', async () => {
  renderAt('/pricing');
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(settingsReads()).toEqual([]);
});
