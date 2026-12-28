import { cleanup, render, screen } from '@testing-library/react';
import { useContext } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PassflowContext, type PassflowContextType } from '@/context';
import { PassflowProvider } from '../passflow-provider';

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

let state: PassflowContextType['state'] | undefined;
const App = () => {
  state = useContext(PassflowContext)?.state;
  return <p>The app</p>;
};

it('none of the sign-in props reaches the client configuration', () => {
  render(
    <PassflowProvider
      url='https://auth.example.com'
      appId='app'
      parseQueryParams={false}
      signInRequired={false}
      screens={{ signIn: 'redirect' }}
      pathPrefix='/auth'
      redirectUrl='/home'
      relyingPartyId='example.com'
    >
      <App />
    </PassflowProvider>,
  );
  expect(screen.getByText('The app')).toBeInTheDocument();
  for (const prop of ['screens', 'pathPrefix', 'redirectUrl', 'relyingPartyId']) expect(state).not.toHaveProperty(prop);
});

it('signInRequired={false} shows the app and stays out of the client configuration', () => {
  render(
    <PassflowProvider url='https://auth.example.com' appId='app' parseQueryParams={false} signInRequired={false}>
      <App />
    </PassflowProvider>,
  );
  expect(screen.getByText('The app')).toBeInTheDocument();
  expect(state?.appId).toBe('app');
  expect(state).not.toHaveProperty('signInRequired');
});
