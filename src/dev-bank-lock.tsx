// Dev only (not in the package): an app's own pages at /bank-lock, with no PassflowFlow. /bank-lock/keys is the SDK's
// bank-lock keys page; /bank-lock?tenant_id=&request_id= is the page of one held change. Each links to the other, and the
// query goes along, so the keys page leads back to the change. /bank-lock/in-page/keys and
// /bank-lock/in-page?tenant_id=&request_id= show the README's own-page examples inside a page of the app. Signed out it
// offers the hosted sign-in. The query is read again on popstate, so the ids can change without a reload. With
// `tenant_id` the SDK's request page also says, visually hidden, how many open requests the tenant has, to show the list
// call answers.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { BankLockKeysPage, BankLockRequestPage } from '@/components/form';
import { Button } from '@/components/ui';
import { VisuallyHidden } from '@/components/ui/visually-hidden';
import { useAuth, usePassflow } from '@/hooks';
import { startHostedSignIn } from '@/utils/hosted-sign-in';
import { SecurityKeysCard } from '../tests/consumer-types/src/bank-lock-keys-card';
import { LockedChangeCard } from '../tests/consumer-types/src/bank-lock-request-card';
import { PassflowProviderWrapper } from './app';

const { pathname } = window.location;
const onKeysPage = pathname.startsWith('/bank-lock/keys');
const inOwnPage = pathname.startsWith('/bank-lock/in-page');

const subscribeToAddress = (onChange: () => void) => {
  window.addEventListener('popstate', onChange);
  return () => window.removeEventListener('popstate', onChange);
};

const OpenRequests = ({ tenantId }: { tenantId: string }) => {
  const passflow = usePassflow();
  const [line, setLine] = useState<string | null>(null);

  useEffect(() => {
    passflow.bankLock.listRequests(tenantId).then(
      (list) => setLine(`Dev: ${list.requests.length} open requests`),
      () => setLine('Dev: the request list failed'),
    );
  }, [passflow, tenantId]);

  return (
    <div data-testid='bank-lock-dev-requests'>
      <VisuallyHidden>{line ?? ''}</VisuallyHidden>
    </div>
  );
};

const BankLockPages = () => {
  const { isSignedIn } = useAuth();
  const passflow = usePassflow();
  const search = useSyncExternalStore(subscribeToAddress, () => window.location.search);
  const params = new URLSearchParams(search);
  const tenantId = params.get('tenant_id') ?? '';
  const requestId = params.get('request_id') ?? '';

  if (!isSignedIn) {
    return (
      <Button size='big' variant='primary' type='button' onClick={() => void startHostedSignIn(passflow)}>
        Sign in
      </Button>
    );
  }
  if (inOwnPage) {
    return (
      <main>
        {pathname.endsWith('/keys') ? <SecurityKeysCard /> : <LockedChangeCard tenantId={tenantId} requestId={requestId} />}
      </main>
    );
  }
  if (onKeysPage) return <BankLockKeysPage backHref={requestId ? `/bank-lock${search}` : undefined} />;
  return (
    <>
      {tenantId ? <OpenRequests tenantId={tenantId} /> : null}
      <BankLockRequestPage tenantId={tenantId} requestId={requestId} keysHref={`/bank-lock/keys${search}`} />
    </>
  );
};

export const BankLockApp = () => (
  <PassflowProviderWrapper>
    <BankLockPages />
  </PassflowProviderWrapper>
);
