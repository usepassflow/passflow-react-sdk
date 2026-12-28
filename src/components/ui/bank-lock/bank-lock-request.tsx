import { type FC, useEffect, useId, useRef } from 'react';
import { cn } from '@/utils';
import { Button } from '../button';
import { LoginAlert } from '../login-screen';
import { LoginRequestDetails } from '../login-screen/request-details';
import { LoginActionStack } from '../login-screen/shared';
import { Spinner } from '../spinner';
import type {
  BankLockConfirmState,
  BankLockFailedState,
  BankLockLoadingState,
  BankLockOriginState,
  BankLockRequestViewProps,
  BankLockRequestViewState,
  BankLockViewLink,
} from './types';
import './bank-lock.css';

export type { BankLockRequestViewProps, BankLockRequestViewState } from './types';

type RequestState = Extract<BankLockRequestViewState, { kind: 'request' }>;
type SignState = Extract<BankLockRequestViewState, { kind: 'sign' }>;

/** A plain anchor: the address can be on another origin, which the router link cannot open. */
export const BankLockLink: FC<{ link: BankLockViewLink }> = ({ link }) => (
  <a className='passflow-bank-lock__link' href={link.href}>
    {link.label}
  </a>
);

/** A hash under its label, drawn exactly as given. */
const Hash: FC<{ hash: { label: string; value: string } }> = ({ hash }) => (
  <div className='passflow-bank-lock__block'>
    <span className='passflow-bank-lock__block-label'>{hash.label}</span>
    <code className='passflow-bank-lock__code' data-testid='bank-lock-hash'>
      {hash.value}
    </code>
  </div>
);

/**
 * The question names the group, and keyboard focus moves to the confirm button
 * when it appears. While the action runs the confirm button shows the spinner
 * and cancel is disabled.
 */
const Confirm: FC<{ state: BankLockConfirmState }> = ({ state }) => {
  const messageId = useId();
  const groupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    groupRef.current?.querySelector('button')?.focus();
  }, []);

  return (
    <div ref={groupRef} role='group' aria-labelledby={messageId} className='passflow-bank-lock__group'>
      <p id={messageId} className='passflow-bank-lock__text'>
        {state.message}
      </p>
      <LoginAlert message={state.error} />
      <LoginActionStack>
        <Button size='big' variant='warning' type='button' loading={state.busy} onClick={state.onConfirm}>
          {state.confirmLabel}
        </Button>
        <Button size='big' variant='clean' type='button' disabled={state.busy} onClick={state.onCancel}>
          {state.cancelLabel}
        </Button>
      </LoginActionStack>
    </div>
  );
};

/** The states the request view and the keys view draw the same way. */
export const BankLockSharedState: FC<{
  state: BankLockLoadingState | BankLockFailedState | BankLockConfirmState | BankLockOriginState;
}> = ({ state }) => {
  switch (state.kind) {
    case 'loading':
      return (
        <>
          <Spinner />
          <p className='passflow-bank-lock__status' role='status'>
            {state.message}
          </p>
        </>
      );
    case 'failed':
      return (
        <>
          <LoginAlert message={state.message} />
          {state.retry ? (
            <LoginActionStack>
              <Button size='big' variant='primary' type='button' onClick={state.retry.onClick}>
                {state.retry.label}
              </Button>
            </LoginActionStack>
          ) : null}
          {state.link ? <BankLockLink link={state.link} /> : null}
        </>
      );
    case 'confirm':
      return <Confirm state={state} />;
    case 'origin':
      return (
        <>
          <p className='passflow-bank-lock__text'>{state.message}</p>
          {state.link ? <BankLockLink link={state.link} /> : null}
          <LoginActionStack>
            <Button size='big' variant='clean' type='button' onClick={state.onBack}>
              {state.backLabel}
            </Button>
          </LoginActionStack>
        </>
      );
  }
};

const Request: FC<{ state: RequestState }> = ({ state }) => {
  const { sign, veto, withdraw } = state;
  // One action in flight locks the other two.
  const busy = Boolean(sign?.busy || veto?.busy || withdraw?.busy);

  return (
    <>
      <p className='passflow-bank-lock__state'>{state.status}</p>
      <LoginRequestDetails rows={[...state.rows]} />
      <div className='passflow-bank-lock__block'>
        <span className='passflow-bank-lock__block-label'>{state.change.label}</span>
        <pre className='passflow-bank-lock__code' data-testid='bank-lock-change'>
          {state.change.text}
        </pre>
      </div>
      <Hash hash={state.hash} />
      <LoginAlert tone='info' message={state.note} />
      {sign || veto || withdraw ? (
        <LoginActionStack>
          {sign ? (
            <Button
              size='big'
              variant='primary'
              type='button'
              loading={sign.busy}
              disabled={busy && !sign.busy}
              onClick={sign.onClick}
            >
              {sign.label}
            </Button>
          ) : null}
          {veto ? (
            <Button
              size='big'
              variant='warning'
              type='button'
              loading={veto.busy}
              disabled={busy && !veto.busy}
              onClick={veto.onClick}
            >
              {veto.label}
            </Button>
          ) : null}
          {withdraw ? (
            <Button
              size='big'
              variant='clean'
              type='button'
              loading={withdraw.busy}
              disabled={busy && !withdraw.busy}
              onClick={withdraw.onClick}
            >
              {withdraw.label}
            </Button>
          ) : null}
        </LoginActionStack>
      ) : null}
      <LoginAlert message={state.error} />
      {state.link ? <BankLockLink link={state.link} /> : null}
    </>
  );
};

/** The hash is on screen before the security key is asked for: the key prompt opens from the confirm button. */
const Sign: FC<{ state: SignState }> = ({ state }) => (
  <>
    <p className='passflow-bank-lock__text'>{state.message}</p>
    <Hash hash={state.hash} />
    {state.busy ? (
      <p className='passflow-bank-lock__status' role='status'>
        {state.busyMessage}
      </p>
    ) : null}
    <LoginActionStack>
      <Button size='big' variant='primary' type='button' loading={state.busy} onClick={state.onConfirm}>
        {state.confirmLabel}
      </Button>
      <Button size='big' variant='clean' type='button' disabled={state.busy} onClick={state.onCancel}>
        {state.cancelLabel}
      </Button>
    </LoginActionStack>
  </>
);

/**
 * One held change: its state in words, who asked and when it runs, what it
 * does, and the hash a security key signs. The offered actions are sign, veto
 * and withdraw; the sign step shows the hash again before the key is used.
 *
 * It draws one typed state and owns no copy and no data. In an app's own page,
 * `bankLockRequestScreen` makes `state` from what `useBankLockRequest` returns.
 */
export const BankLockRequestView: FC<BankLockRequestViewProps> = ({
  state,
  title,
  framed = false,
  testId = 'bank-lock-request',
}) => (
  <section
    className={cn('passflow-bank-lock', { 'passflow-form-container passflow-bank-lock--framed': framed })}
    data-testid={testId}
    data-state={state.kind}
    aria-label={title}
  >
    {framed ? null : <h2 className='passflow-bank-lock__title'>{title}</h2>}
    {state.kind === 'request' ? (
      <Request state={state} />
    ) : state.kind === 'sign' ? (
      <Sign state={state} />
    ) : (
      <BankLockSharedState state={state} />
    )}
  </section>
);
