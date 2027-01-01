import { COMPANY_LOGIN_REQUIRED_ERROR_ID } from '@passflow/core';
import { useContext, useEffect, useState } from 'react';
import { withQuestionMark } from '@/components/flow/passflow/flow-router';
import { PassflowContext, useSearchSource } from '@/context';
import type { AuthUiError } from '@/types';
import { authRedirectErrorFrom, getUrlErrors, withoutRedirectErrors } from '@/utils';
import { cleanPageAddress } from '@/utils/flow-exit';
import { readParentChallengeIdFromURL } from '@/utils/url-params';

/**
 * The error of a sign-in the server refused because the address needs its company login, when this page was opened with
 * it. It is read once and then taken out of the address.
 */
export const useCompanyRefusal = (): AuthUiError | null => {
  const searchSource = useSearchSource();
  const hosted = useContext(PassflowContext)?.hosted;
  const [refusal] = useState<AuthUiError | null>(() => {
    const { error, connectionId } = getUrlErrors();
    if (error !== COMPANY_LOGIN_REQUIRED_ERROR_ID) return null;
    const message = authRedirectErrorFrom(error, Boolean(hosted?.invitationReturn.current));
    return { message, scope: 'form', ...(connectionId && { connectionId }) };
  });

  useEffect(() => {
    if (!refusal) return;
    // One write: with the error gone, a `connection` still there would start by itself, and without `prompt` the live
    // session of another account would end the visit.
    const params = new URLSearchParams(withoutRedirectErrors(searchSource.read()));
    params.delete('iss');
    if (hosted?.pageSession || readParentChallengeIdFromURL()) params.set('prompt', 'login');
    searchSource.write(withQuestionMark(params.toString()), { replace: true });
    // A flow with a hash or memory history leaves the error in the page's address. The flow writes in a microtask too.
    queueMicrotask(() => {
      if (getUrlErrors().error) cleanPageAddress();
    });
  }, []);

  return refusal;
};
