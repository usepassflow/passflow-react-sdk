// @vitest-environment node
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PassflowFlow } from '@/components/flow/passflow';
import { PassflowProvider } from '@/components/provider/passflow-provider';
import { useAuth } from '@/hooks/use-auth';
import { scenario } from './support/hosted-scenarios';

function Account() {
  const { isSignedIn, isAuthenticated } = useAuth();
  return <output>{isSignedIn === isAuthenticated() ? 'consistent' : 'inconsistent'}</output>;
}

describe(scenario('Server rendering'), () => {
  it.each([true, undefined])('renders without browser globals with hostedSession=%s', (hostedSession) => {
    const html = renderToString(
      <PassflowProvider url='https://id.example' appId='login' hostedSession={hostedSession} signInRequired={hostedSession === true}>
        <Account />
        <PassflowFlow pathPrefix='/web' />
      </PassflowProvider>,
    );
    expect(html).toContain('>consistent</output>');
  });
});
