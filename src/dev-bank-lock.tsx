// Dev only (not in the package): an app's own pages at /bank-lock, with no PassflowFlow. /bank-lock/keys is the SDK's
// bank-lock keys page; /bank-lock?tenant_id=&request_id= is the page of one held change. Each links to the other, and the
// query goes along, so the keys page leads back to the change. Signed out it offers the hosted sign-in. With `tenant_id`
// it also says, visually hidden, how many open requests the tenant has, to show the list call answers.
import { useEffect, useState } from 'react';
import { BankLockKeysPage, BankLockRequestPage } from '@/components/form';
import { Button } from '@/components/ui';
import { VisuallyHidden } from '@/components/ui/visually-hidden';
import { useAuth, usePassflow } from '@/hooks';
import { startHostedSignIn } from '@/utils/hosted-sign-in';
import { PassflowProviderWrapper } from './app';

const { search } = window.location;
const params = new URLSearchParams(search);
const tenantId = params.get('tenant_id') ?? '';
const requestId = params.get('request_id') ?? '';
const onKeysPage = window.location.pathname.startsWith('/bank-lock/keys');

const OpenRequests = () => {
  const passflow = usePassflow();
  const [line, setLine] = useState<string | null>(null);

  useEffect(() => {
    passflow.bankLock.listRequests(tenantId).then(
      (list) => setLine(`Dev: ${list.requests.length} open requests`),
      () => setLine('Dev: the request list failed'),
    );
  }, [passflow]);

  return (
    <div data-testid='bank-lock-dev-requests'>
      <VisuallyHidden>{line ?? ''}</VisuallyHidden>
    </div>
  );
};

const BankLockPages = () => {
  const { isSignedIn } = useAuth();
  const passflow = usePassflow();

  if (!isSignedIn) {
    return (
      <Button size='big' variant='primary' type='button' onClick={() => void startHostedSignIn(passflow)}>
        Sign in
      </Button>
    );
  }
  if (onKeysPage) return <BankLockKeysPage backHref={requestId ? `/bank-lock${search}` : undefined} />;
  return (
    <>
      {tenantId ? <OpenRequests /> : null}
      <BankLockRequestPage tenantId={tenantId} requestId={requestId} keysHref={`/bank-lock/keys${search}`} />
    </>
  );
};

export const BankLockApp = () => (
  <PassflowProviderWrapper>
    <BankLockPages />
  </PassflowProviderWrapper>
);
