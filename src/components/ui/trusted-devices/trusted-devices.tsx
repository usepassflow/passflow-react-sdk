import { type FC, useEffect, useId, useRef } from 'react';
import { Button } from '../button';
import { LoginAlert } from '../login-screen';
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
  /** Drawn as a text badge; never a score. */
  trusted: boolean;
  /** The device this page runs on. */
  current?: boolean;
};

export type TrustedDevicesConfirm = {
  /** The device id the confirmation is for, or `'all'`. */
  target: string;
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
      /** The device (or `'all'`) being revoked: its action shows the spinner, every other action is disabled. */
      busy?: string | 'all' | null;
      /** An open confirmation for one device or for all of them. */
      confirm?: TrustedDevicesConfirm | null;
      error?: string | null;
      /** Asks for confirmation: the caller sets `confirm`. */
      onRevoke: (id: string) => void;
      /** Asks for confirmation: the caller sets `confirm`. */
      onRevokeAll: () => void;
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
 * to the confirm button when it appears. While the revoke runs the confirm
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
      <div className='passflow-trusted-devices__confirm-actions'>
        <Button size='medium' variant='warning' type='button' loading={busy} onClick={confirm.onConfirm}>
          {confirm.confirmLabel}
        </Button>
        <Button size='medium' variant='clean' type='button' disabled={busy} onClick={confirm.onCancel}>
          {confirm.cancelLabel}
        </Button>
      </div>
    </div>
  );
};

const Badge: FC<{ tone: 'trusted' | 'not-trusted' | 'current'; children: string }> = ({ tone, children }) => (
  <span className={`passflow-trusted-devices__badge passflow-trusted-devices__badge--${tone}`}>{children}</span>
);

const Devices: FC<{ state: ReadyState }> = ({ state }) => {
  const { label, devices, labels, busy = null, confirm = null, onRevoke, onRevokeAll } = state;
  // Any revoke in flight or any open confirmation locks every other action.
  const locked = busy !== null || confirm !== null;
  const confirmBusy = confirm !== null && busy === confirm.target;
  const allLoading = busy === 'all' && confirm?.target !== 'all';

  return (
    <>
      <ul className='passflow-trusted-devices__list' aria-label={label}>
        {devices.map((device) => {
          const loading = busy === device.id && confirm?.target !== device.id;
          return (
            <li key={device.id} className='passflow-trusted-devices__item' data-testid={`trusted-device-${device.id}`}>
              <div className='passflow-trusted-devices__row'>
                <div className='passflow-trusted-devices__details'>
                  <span className='passflow-trusted-devices__name'>{device.name}</span>
                  <span className='passflow-trusted-devices__meta'>
                    {device.platform} · {device.lastSeen}
                  </span>
                  <span className='passflow-trusted-devices__badges'>
                    <Badge tone={device.trusted ? 'trusted' : 'not-trusted'}>
                      {device.trusted ? labels.trusted : labels.notTrusted}
                    </Badge>
                    {device.current ? <Badge tone='current'>{labels.current}</Badge> : null}
                  </span>
                </div>
                <Button
                  size='medium'
                  variant='secondary'
                  type='button'
                  loading={loading}
                  disabled={locked && !loading}
                  onClick={() => onRevoke(device.id)}
                >
                  {labels.revoke} <VisuallyHidden>{`${device.name}, ${device.platform}`}</VisuallyHidden>
                </Button>
              </div>
              {confirm?.target === device.id ? <Confirm confirm={confirm} busy={confirmBusy} /> : null}
            </li>
          );
        })}
      </ul>
      {confirm?.target === 'all' ? (
        <Confirm confirm={confirm} busy={confirmBusy} />
      ) : (
        <Button
          size='big'
          variant='warning'
          type='button'
          loading={allLoading}
          disabled={locked && !allLoading}
          onClick={onRevokeAll}
        >
          {labels.revokeAll}
        </Button>
      )}
    </>
  );
};

/**
 * The devices a signed-in user trusted to skip the second factor, each with a
 * revoke action, and a revoke-all action under the list. Every revoke is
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
        <LoginAlert tone='info' message={state.message} />
      </>
    ) : null}

    {state.kind === 'empty' ? <LoginAlert tone='info' message={state.message} /> : null}

    {state.kind === 'failed' ? (
      <>
        <LoginAlert message={state.message} />
        <Button size='big' variant='secondary' type='button' onClick={state.onRetry}>
          {state.retryLabel}
        </Button>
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
