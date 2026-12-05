import { type FC, Fragment, useEffect, useId, useRef } from 'react';
import { Button } from '../button';
import { LoginAlert } from '../login-screen';
import { LoginActionStack } from '../login-screen/shared';
import { Spinner } from '../spinner';
import { VisuallyHidden } from '../visually-hidden';
import './trusted-devices.css';

export type TrustedDeviceRow = {
  id: string;
  /** The browser, e.g. `Chrome`. */
  name: string;
  /** The operating system, e.g. `macOS`. */
  platform: string;
  /** Already formatted, e.g. `Last seen Dec 3, 2026`. */
  lastSeen: string;
  /** Drawn as a text label; never a score. */
  trusted: boolean;
  /** The device this page runs on. */
  current?: boolean;
  /** Sign-in approvals (push) are on for the device. */
  pushApproval?: boolean;
};

/**
 * Turning sign-in approvals off on one device: its key and trust stay. The device this page runs on gets the label but
 * no action: the sign-in approvals card turns this browser off, since it also drops the browser's own subscription.
 */
export type TrustedDevicesPush = {
  /** The label on a device with approvals on, e.g. `Sign-in approvals`. */
  badge: string;
  /** The action on a device with approvals on, e.g. `Turn off approvals`. */
  turnOff: string;
  /** Asks for confirmation: the caller sets `confirm` with `action: 'push'`. */
  onTurnOff: (id: string) => void;
  /** The device whose approvals are being turned off: its confirm button shows the spinner, every row action is disabled. */
  busy?: string | null;
};

export type TrustedDevicesConfirm = {
  /** The device id the confirmation is for, or `'all'`. */
  target: string;
  /** What is confirmed: a revoke (the default) or turning the device's sign-in approvals off. */
  action?: 'revoke' | 'push';
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
};

export type TrustedDevicesLabels = {
  trusted: string;
  notTrusted: string;
  current: string;
  revoke: string;
  revokeAll: string;
};

export type TrustedDevicesState =
  | { kind: 'loading'; message: string }
  | { kind: 'failed'; message: string; retryLabel: string; onRetry: () => void }
  | { kind: 'empty'; message: string }
  | {
      kind: 'ready';
      /** Names the list for assistive technology. */
      label: string;
      devices: readonly TrustedDeviceRow[];
      labels: TrustedDevicesLabels;
      /** The device (or `'all'`) being revoked: its confirm button shows the spinner, every row action is disabled. */
      busy?: string | 'all' | null;
      /** An open confirmation for one device or for all of them. */
      confirm?: TrustedDevicesConfirm | null;
      error?: string | null;
      /** Asks for confirmation: the caller sets `confirm`. */
      onRevoke: (id: string) => void;
      /** Asks for confirmation: the caller sets `confirm`. */
      onRevokeAll: () => void;
      /** Shows which devices have sign-in approvals on, each with an action to turn them off. */
      push?: TrustedDevicesPush;
    };

export type TrustedDevicesViewProps = {
  state: TrustedDevicesState;
  /** The visible heading; it also names the section. */
  title: string;
  testId?: string;
};

type ReadyState = Extract<TrustedDevicesState, { kind: 'ready' }>;

/**
 * The open confirmation: its message names the group, and keyboard focus moves
 * to the confirm button when it appears. While the action runs the confirm
 * button shows the spinner and cancel is disabled.
 */
const Confirm: FC<{ confirm: TrustedDevicesConfirm; busy: boolean }> = ({ confirm, busy }) => {
  const messageId = useId();
  const groupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    groupRef.current?.querySelector('button')?.focus();
  }, []);

  return (
    <div
      ref={groupRef}
      role='group'
      aria-labelledby={messageId}
      className='passflow-trusted-devices__confirm'
      data-testid='trusted-devices-confirm'
    >
      <LoginAlert id={messageId} tone='info' message={confirm.message} />
      <LoginActionStack>
        <Button size='big' variant='warning' type='button' loading={busy} onClick={confirm.onConfirm}>
          {confirm.confirmLabel}
        </Button>
        <Button size='big' variant='clean' type='button' disabled={busy} onClick={confirm.onCancel}>
          {confirm.cancelLabel}
        </Button>
      </LoginActionStack>
    </div>
  );
};

type StatusLabel = { tone: 'trusted' | 'not-trusted' | 'current' | 'push'; text: string };

/** The device's status labels as one line of text, separated like the line above it. */
const StatusLine: FC<{ labels: readonly StatusLabel[] }> = ({ labels }) => (
  <span className='passflow-trusted-devices__badges'>
    {labels.map(({ tone, text }, index) => (
      <Fragment key={tone}>
        {index > 0 ? ' · ' : null}
        <span className={`passflow-trusted-devices__badge passflow-trusted-devices__badge--${tone}`}>{text}</span>
      </Fragment>
    ))}
  </span>
);

const Devices: FC<{ state: ReadyState }> = ({ state }) => {
  const { label, devices, labels, busy = null, confirm = null, onRevoke, onRevokeAll, push } = state;
  const pushBusy = push?.busy ?? null;
  // Any revoke or turn-off in flight, or any open confirmation, locks every other action.
  const locked = busy !== null || confirm !== null || pushBusy !== null;
  const confirmBusy = confirm !== null && (confirm.action === 'push' ? pushBusy : busy) === confirm.target;
  const allLoading = busy === 'all' && confirm?.target !== 'all';

  return (
    <>
      <ul className='passflow-trusted-devices__list' aria-label={label}>
        {devices.map((device) => {
          const statusLabels: StatusLabel[] = [
            device.trusted ? { tone: 'trusted', text: labels.trusted } : { tone: 'not-trusted', text: labels.notTrusted },
          ];
          if (device.current) statusLabels.push({ tone: 'current', text: labels.current });
          if (push && device.pushApproval) statusLabels.push({ tone: 'push', text: push.badge });
          return (
            <li key={device.id} className='passflow-trusted-devices__item' data-testid={`trusted-device-${device.id}`}>
              <div className='passflow-trusted-devices__row'>
                <div className='passflow-trusted-devices__details'>
                  <span className='passflow-trusted-devices__name'>{device.name}</span>
                  <span className='passflow-trusted-devices__meta'>
                    {device.platform} · {device.lastSeen}
                  </span>
                  <StatusLine labels={statusLabels} />
                </div>
                <div className='passflow-trusted-devices__actions'>
                  {push && device.pushApproval && !device.current ? (
                    <Button
                      size='small'
                      variant='link'
                      type='button'
                      disabled={locked}
                      onClick={() => push.onTurnOff(device.id)}
                    >
                      {push.turnOff} <VisuallyHidden>{`${device.name}, ${device.platform}`}</VisuallyHidden>
                    </Button>
                  ) : null}
                  <Button size='small' variant='link' type='button' disabled={locked} onClick={() => onRevoke(device.id)}>
                    {labels.revoke} <VisuallyHidden>{`${device.name}, ${device.platform}`}</VisuallyHidden>
                  </Button>
                </div>
              </div>
              {confirm?.target === device.id ? <Confirm confirm={confirm} busy={confirmBusy} /> : null}
            </li>
          );
        })}
      </ul>
      {confirm?.target === 'all' ? (
        <Confirm confirm={confirm} busy={confirmBusy} />
      ) : (
        <LoginActionStack>
          <Button
            size='big'
            variant='clean'
            type='button'
            loading={allLoading}
            disabled={locked && !allLoading}
            onClick={onRevokeAll}
          >
            {labels.revokeAll}
          </Button>
        </LoginActionStack>
      )}
    </>
  );
};

/**
 * The devices a signed-in user trusted to skip the second factor, each with a
 * revoke link, and a revoke-all action under the list. With `push`, another
 * device with sign-in approvals on also gets an action that turns only them off,
 * after a confirmation. Every revoke is
 * confirmed first, inline, under the row (or the list) it belongs to.
 *
 * It draws one typed state and owns no copy and no data: the caller maps what
 * it loaded to `state` and handles the callbacks.
 */
export const TrustedDevicesView: FC<TrustedDevicesViewProps> = ({ state, title, testId = 'trusted-devices' }) => (
  <section className='passflow-trusted-devices' data-testid={testId} data-state={state.kind} aria-label={title}>
    <h2 className='passflow-trusted-devices__title'>{title}</h2>
    {state.kind === 'loading' ? (
      <>
        <Spinner />
        <p className='passflow-trusted-devices__text' role='status'>
          {state.message}
        </p>
      </>
    ) : null}

    {state.kind === 'empty' ? (
      <p className='passflow-trusted-devices__text' role='status'>
        {state.message}
      </p>
    ) : null}

    {state.kind === 'failed' ? (
      <>
        <LoginAlert message={state.message} />
        <LoginActionStack>
          <Button size='big' variant='primary' type='button' onClick={state.onRetry}>
            {state.retryLabel}
          </Button>
        </LoginActionStack>
      </>
    ) : null}

    {state.kind === 'ready' ? (
      <>
        <Devices state={state} />
        <LoginAlert message={state.error} />
      </>
    ) : null}
  </section>
);
