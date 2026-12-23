import { type FC, useEffect, useId, useRef } from 'react';
import { Button } from '../button';
import { Icon } from '../icon';
import { LoginActionStack, LoginAlert, LoginProgress, LoginScreenNotice } from './shared';
import type { LoginDeviceApprovalState } from './types';

/**
 * The signed-in step of a device approval: the code, what approving grants, and Approve. While no scope is on, Approve
 * is disabled and described by the hint the scope choices show. With scope choices, or after a stopped one-tap, focus
 * opens on a line of text and never on Approve: the "Not approved yet" line when `stopped`, else the signed-in line.
 */
export const LoginDeviceApproval: FC<LoginDeviceApprovalState> = ({
  code,
  resources,
  choices,
  stopped = false,
  identity,
  busy = false,
  error,
  actionLabel = 'Approve this device',
  busyLabel = 'Approving…',
  testId,
  actionTestId,
  codeTestId,
  onApprove,
}) => {
  const noScopeHintId = useId();
  const noScopeOn = Boolean(choices?.noScopeOn);
  const opensOnText = stopped || Boolean(choices);
  const openingLineRef = useRef<HTMLDivElement>(null);

  // The signed-in line is under the access list, so focusing it must not scroll the list away.
  useEffect(() => openingLineRef.current?.focus({ preventScroll: !stopped }), [stopped]);

  return (
    <div className='passflow-form' data-testid={testId} aria-busy={busy}>
      {stopped ? (
        <div ref={openingLineRef} tabIndex={-1} className='passflow-login-screen-note'>
          Not approved yet. Review the access below.
        </div>
      ) : null}
      <LoginScreenNotice
        code={code}
        codeTestId={codeTestId}
        resources={resources}
        choices={choices ? { ...choices, noScopeHintId } : undefined}
      />
      <div className='passflow-form-container passflow-login-screen-centered'>
        {/* A live region only when focus opens elsewhere: focus already reads the line, or the one above, out. */}
        <div
          ref={opensOnText && !stopped ? openingLineRef : undefined}
          tabIndex={opensOnText && !stopped ? -1 : undefined}
          className='passflow-login-screen-success'
          role={opensOnText ? undefined : 'status'}
          aria-live={opensOnText ? undefined : 'polite'}
        >
          <Icon size='small' id='check' type='general' className='icon-success' decorative />
          <p className='passflow-login-screen-text'>
            {identity ? (
              <>
                Signed in as <strong className='passflow-login-screen-app-name'>{identity}</strong>.
              </>
            ) : (
              'Signed in successfully.'
            )}
          </p>
        </div>
        <LoginAlert message={error} />
      </div>
      {busy ? <LoginProgress message={busyLabel} /> : null}
      <LoginActionStack width='card'>
        <Button
          size='big'
          variant='primary'
          type='button'
          autoFocus={!opensOnText && !busy}
          data-testid={actionTestId}
          disabled={busy || noScopeOn}
          aria-describedby={noScopeOn ? noScopeHintId : undefined}
          onClick={onApprove}
        >
          {busy ? busyLabel : actionLabel}
        </Button>
      </LoginActionStack>
    </div>
  );
};
