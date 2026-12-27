import { type FC, useId } from 'react';
import { pushEnrolmentMessages as copy } from '@/push/messages/enrolment';
import { cn } from '@/utils';
import { Button } from '../button';
import { Icon } from '../icon';
import { LoginAlert } from '../login-screen';
import { LoginActionStack } from '../login-screen/shared';
import { Spinner } from '../spinner';
import { VisuallyHidden } from '../visually-hidden';
import './push-enrolment.css';

/** A browser with sign-in approvals on, as the device-limit list shows it. */
export type PushEnrolmentBrowser = {
  id: string;
  /** The browser, e.g. `Chrome`. */
  name: string;
  /** The operating system, e.g. `macOS`. */
  platform: string;
  /** Already formatted, e.g. `Last seen Dec 3, 2026`; tells two browsers of the same kind apart. */
  lastSeen: string;
};

/**
 * What the sign-in approvals card shows. Each kind owns its words; `error` carries its own message, and the `error` of
 * `enrolled` and `device-limit` says why turning approvals off failed.
 */
export type PushEnrolmentViewState =
  | { kind: 'checking' }
  | { kind: 'unsupported' }
  | { kind: 'unavailable' }
  /** `replacesOtherApp` says above the button that turning on stops approvals for anyone else who uses this browser. */
  | { kind: 'idle'; onTurnOn: () => void; replacesOtherApp?: boolean }
  | { kind: 'working' }
  | { kind: 'permission-denied'; onRetry: () => void }
  | { kind: 'step-up'; onConfirm: () => void }
  /**
   * `onTurnOnAgain` subscribes and registers this browser again, for when the server no longer knows it. `onTurnOff`
   * turns approvals off in this browser, and its button shows only when it is given; `turningOff` spins that button and
   * disables the other.
   */
  | { kind: 'enrolled'; onTurnOnAgain: () => void; onTurnOff?: () => void; turningOff?: boolean; error?: string | null }
  /**
   * Approvals are on in as many browsers as allowed. `browsers` lists them, each with a turn-off action, when
   * `onTurnOff` is given; `turningOff` is the one being turned off: its action says so, and every action is disabled.
   */
  | {
      kind: 'device-limit';
      browsers?: readonly PushEnrolmentBrowser[];
      onTurnOff?: (id: string) => void;
      turningOff?: string | null;
      error?: string | null;
    }
  | { kind: 'error'; message: string; onRetry?: () => void };

export type PushEnrolmentViewProps = {
  state: PushEnrolmentViewState;
  /** Only for the SDK's own page, whose title is the heading. Leave it out in your app: it removes the heading. */
  framed?: boolean;
  testId?: string;
};

const DeviceLimit: FC<{ state: Extract<PushEnrolmentViewState, { kind: 'device-limit' }> }> = ({ state }) => {
  const { browsers = [], onTurnOff, turningOff = null, error = null } = state;
  return (
    <>
      <LoginAlert tone='info' message={copy.deviceLimit} />
      {onTurnOff && browsers.length > 0 ? (
        <ul className='passflow-push-enrolment__browsers' aria-label={copy.browsersLabel}>
          {browsers.map((browser) => {
            return (
              <li key={browser.id} className='passflow-push-enrolment__browser' data-testid={`push-browser-${browser.id}`}>
                <span className='passflow-push-enrolment__browser-details'>
                  <span className='passflow-push-enrolment__browser-name'>{browser.name}</span>
                  <span className='passflow-push-enrolment__browser-meta'>
                    {browser.platform} · {browser.lastSeen}
                  </span>
                </span>
                <span className='passflow-push-enrolment__browser-action'>
                  <Button
                    size='small'
                    variant='link'
                    type='button'
                    disabled={turningOff !== null}
                    onClick={() => onTurnOff(browser.id)}
                  >
                    {turningOff === browser.id ? copy.turningOff : copy.turnOff}{' '}
                    <VisuallyHidden>{`${browser.name}, ${browser.platform}, ${browser.lastSeen}`}</VisuallyHidden>
                  </Button>
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
      <LoginAlert message={error} />
    </>
  );
};

const Body: FC<{ state: PushEnrolmentViewState }> = ({ state }) => {
  switch (state.kind) {
    case 'checking':
      return (
        <div className='passflow-push-enrolment__checking'>
          <Spinner />
          <p className='passflow-push-enrolment__text' role='status'>
            {copy.checking}
          </p>
        </div>
      );
    case 'unsupported':
      return <LoginAlert tone='info' message={copy.unsupported} />;
    case 'unavailable':
      return <LoginAlert tone='info' message={copy.unavailable} />;
    case 'device-limit':
      return <DeviceLimit state={state} />;
    case 'idle':
      return (
        <>
          <p className='passflow-push-enrolment__text'>{copy.idle}</p>
          {state.replacesOtherApp ? <LoginAlert tone='info' message={copy.replacesOtherApp} /> : null}
          <LoginActionStack>
            <Button size='big' variant='primary' type='button' onClick={state.onTurnOn}>
              {copy.turnOn}
            </Button>
          </LoginActionStack>
        </>
      );
    case 'working':
      return (
        <>
          <p className='passflow-push-enrolment__text'>{copy.idle}</p>
          <LoginActionStack>
            <Button size='big' variant='primary' type='button' loading>
              {copy.turningOn}
            </Button>
          </LoginActionStack>
        </>
      );
    case 'permission-denied':
      return (
        <>
          <LoginAlert message={copy.permissionDenied} />
          <LoginActionStack>
            <Button size='big' variant='primary' type='button' onClick={state.onRetry}>
              {copy.tryAgain}
            </Button>
          </LoginActionStack>
        </>
      );
    case 'step-up':
      return (
        <>
          <p className='passflow-push-enrolment__text'>{copy.stepUp}</p>
          <LoginActionStack>
            <Button size='big' variant='primary' type='button' onClick={state.onConfirm}>
              {copy.confirm}
            </Button>
          </LoginActionStack>
        </>
      );
    case 'enrolled':
      return (
        <>
          <div className='passflow-push-enrolment__success' role='status'>
            <Icon size='small' id='check' type='general' decorative matchTextColor />
            <span>{copy.enrolled}</span>
          </div>
          <LoginAlert message={state.error} />
          <LoginActionStack>
            <div className='passflow-push-enrolment__text-actions'>
              <Button size='big' variant='clean' type='button' disabled={state.turningOff} onClick={state.onTurnOnAgain}>
                {copy.turnOnAgain}
              </Button>
              {state.onTurnOff ? (
                <Button size='big' variant='clean' type='button' loading={state.turningOff} onClick={state.onTurnOff}>
                  {state.turningOff ? copy.turningOff : copy.turnOff}
                </Button>
              ) : null}
            </div>
          </LoginActionStack>
        </>
      );
    case 'error':
      return (
        <>
          <LoginAlert message={state.message} />
          {state.onRetry ? (
            <LoginActionStack>
              <Button size='big' variant='primary' type='button' onClick={state.onRetry}>
                {copy.tryAgain}
              </Button>
            </LoginActionStack>
          ) : null}
        </>
      );
  }
};

/**
 * The sign-in approvals card on a signed-in page: lets the user turn push approvals on or off in this browser, and turn
 * them off in another browser when the limit is reached.
 *
 * It draws one typed state and loads nothing: the caller maps the browser's and the server's answers to `state` and
 * handles the callbacks.
 */
export const PushEnrolmentView: FC<PushEnrolmentViewProps> = ({ state, framed = false, testId = 'push-enrolment' }) => {
  const headingId = useId();
  return (
    <section
      className={cn('passflow-push-enrolment', { 'passflow-form-container passflow-push-enrolment--framed': framed })}
      aria-labelledby={framed ? undefined : headingId}
      aria-label={framed ? copy.heading : undefined}
      aria-busy={state.kind === 'working' || undefined}
      data-testid={testId}
      data-state={state.kind}
    >
      {framed ? null : (
        <h2 id={headingId} className='passflow-push-enrolment__heading'>
          {copy.heading}
        </h2>
      )}
      <Body state={state} />
    </section>
  );
};
