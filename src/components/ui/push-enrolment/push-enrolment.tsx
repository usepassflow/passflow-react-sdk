import { type FC, useId } from 'react';
import { pushEnrolmentMessages as copy } from '@/push/messages/enrolment';
import { Button } from '../button';
import { Icon } from '../icon';
import { LoginAlert } from '../login-screen';
import { Spinner } from '../spinner';
import './push-enrolment.css';

/** What the sign-in approvals card shows. Each kind owns its words; `error` carries its own message. */
export type PushEnrolmentViewState =
  | { kind: 'checking' }
  | { kind: 'unsupported' }
  | { kind: 'unavailable' }
  | { kind: 'idle'; onTurnOn: () => void }
  | { kind: 'working' }
  | { kind: 'permission-denied'; onRetry: () => void }
  | { kind: 'step-up'; onConfirm: () => void }
  /** `onTurnOnAgain` subscribes and registers this browser again, for when the server no longer knows it. */
  | { kind: 'enrolled'; onTurnOnAgain: () => void }
  | { kind: 'device-limit' }
  | { kind: 'error'; message: string; onRetry?: () => void };

export type PushEnrolmentViewProps = { state: PushEnrolmentViewState; testId?: string };

const Body: FC<{ state: PushEnrolmentViewState }> = ({ state }) => {
  switch (state.kind) {
    case 'checking':
      return (
        <div className='passflow-push-enrolment__checking'>
          <Spinner />
          <LoginAlert tone='info' message={copy.checking} />
        </div>
      );
    case 'unsupported':
      return <LoginAlert tone='info' message={copy.unsupported} />;
    case 'unavailable':
      return <LoginAlert tone='info' message={copy.unavailable} />;
    case 'device-limit':
      return <LoginAlert tone='info' message={copy.deviceLimit} />;
    case 'idle':
      return (
        <>
          <p className='passflow-push-enrolment__text'>{copy.idle}</p>
          <Button size='big' variant='primary' type='button' onClick={state.onTurnOn}>
            {copy.turnOn}
          </Button>
        </>
      );
    case 'working':
      return (
        <>
          <p className='passflow-push-enrolment__text'>{copy.idle}</p>
          <Button size='big' variant='primary' type='button' loading>
            {copy.turningOn}
          </Button>
        </>
      );
    case 'permission-denied':
      return (
        <>
          <LoginAlert message={copy.permissionDenied} />
          <Button size='big' variant='secondary' type='button' onClick={state.onRetry}>
            {copy.tryAgain}
          </Button>
        </>
      );
    case 'step-up':
      return (
        <>
          <p className='passflow-push-enrolment__text'>{copy.stepUp}</p>
          <Button size='big' variant='primary' type='button' onClick={state.onConfirm}>
            {copy.confirm}
          </Button>
        </>
      );
    case 'enrolled':
      return (
        <>
          <div className='passflow-push-enrolment__success' role='status'>
            <Icon size='small' id='check' type='general' decorative matchTextColor />
            <span>{copy.enrolled}</span>
          </div>
          <Button size='big' variant='secondary' type='button' onClick={state.onTurnOnAgain}>
            {copy.turnOnAgain}
          </Button>
        </>
      );
    case 'error':
      return (
        <>
          <LoginAlert message={state.message} />
          {state.onRetry ? (
            <Button size='big' variant='secondary' type='button' onClick={state.onRetry}>
              {copy.tryAgain}
            </Button>
          ) : null}
        </>
      );
  }
};

/**
 * The sign-in approvals card on a signed-in page: lets the user turn on push approvals in this browser.
 *
 * It draws one typed state and loads nothing: the caller maps the browser's and the server's answers to `state` and
 * handles the callbacks.
 */
export const PushEnrolmentView: FC<PushEnrolmentViewProps> = ({ state, testId = 'push-enrolment' }) => {
  const headingId = useId();
  return (
    <section
      className='passflow-push-enrolment'
      aria-labelledby={headingId}
      aria-busy={state.kind === 'working' || undefined}
      data-testid={testId}
      data-state={state.kind}
    >
      <h2 id={headingId} className='passflow-push-enrolment__heading'>
        {copy.heading}
      </h2>
      <Body state={state} />
    </section>
  );
};
