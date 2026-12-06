// Dev only (not in the package): an app's own pages at /bank-lock, with no PassflowFlow. /bank-lock/keys is the SDK's
// bank-lock keys page; /bank-lock?tenant_id=&request_id= is the page of one held change. Signed out it offers the hosted
// sign-in. With `tenant_id` it also prints how many open requests the tenant has, to show the list call answers.
import { useEffect, useState } from 'react';
import { BankLockKeysPage, BankLockRequestPage } from '@/components/form';
import { Button, LoginAlert } from '@/components/ui';
import { useAuth, usePassflow } from '@/hooks';
import { startHostedSignIn } from '@/utils/hosted-sign-in';
import { PassflowProviderWrapper } from './app';

const params = new URLSearchParams(window.location.search);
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

  return <LoginAlert tone='info' testId='bank-lock-dev-requests' message={line} />;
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
  if (onKeysPage) return <BankLockKeysPage />;
  return (
    <>
      {tenantId ? <OpenRequests /> : null}
      <BankLockRequestPage tenantId={tenantId} requestId={requestId} />
    </>
  );
};

export const BankLockApp = () => (
  <PassflowProviderWrapper>
    <BankLockPages />
  </PassflowProviderWrapper>
);
