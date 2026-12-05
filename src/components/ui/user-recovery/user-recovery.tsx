import type { FC } from 'react';
import { Button } from '../button';
import { LoginActionStack, LoginAlert, LoginSuccess } from '../login-screen/shared';
import './user-recovery.css';

export type UserRecoveryActionKind = 'reset_link' | 'clear' | 'bypass_code';

export type UserRecoveryActionView = {
  action: UserRecoveryActionKind;
  label: string;
  description: string;
  disabled?: boolean;
};

export type UserRecoveryViewState =
  | {
      kind: 'actions';
      /** Names the list of actions for assistive technology. */
      label: string;
      /** One line above the list. */
      note?: string;
      /** The action in flight: every row is locked until it ends. */
      busy?: UserRecoveryActionKind | null;
      actions: readonly UserRecoveryActionView[];
      onAction: (action: UserRecoveryActionKind) => void;
    }
  | {
      kind: 'confirm';
      /** The question. */
      message: string;
      /** What the action removes or changes, under the question. */
      warning?: string;
      confirmLabel: string;
      cancelLabel: string;
      /** The confirmed action is in flight: the confirm button spins, cancel is disabled. */
      busy?: boolean;
      /** `warning` draws a red confirm button, for an action that destroys something. Defaults to `default`. */
      tone?: 'warning' | 'default';
      onConfirm: () => void;
      onCancel: () => void;
    }
  | { kind: 'done'; message: string; detail?: string; doneLabel: string; onDone: () => void }
  | {
      kind: 'code';
      message: string;
      /** Shown once: the caller drops it on `onDone`. */
      code: string;
      /** Names the code block for assistive technology. */
      codeLabel: string;
      detail: string;
      copyLabel: string;
      /** The status line under the copy link once the caller confirms the code reached the clipboard. */
      copiedLabel: string;
      /** The code is on the clipboard: set by the caller after the copy resolved. */
      copied?: boolean;
      /** The copy failed (clipboard denied or missing): the status line under the copy link says so. */
      copyError?: string | null;
      doneLabel: string;
      onCopy: () => void;
      onDone: () => void;
    }
  | { kind: 'step_up'; message: string; detail?: string; backLabel: string; onBack: () => void }
  | {
      kind: 'failed';
      message: string;
      /** A retry is offered only when both `retryLabel` and `onRetry` are given. */
      retryLabel?: string;
      backLabel: string;
      onRetry?: () => void;
      onBack: () => void;
    };

export type UserRecoveryViewProps = {
  state: UserRecoveryViewState;
  /** The visible heading. */
  title: string;
  testId?: string;
};

type ActionsState = Extract<UserRecoveryViewState, { kind: 'actions' }>;
type CodeState = Extract<UserRecoveryViewState, { kind: 'code' }>;

const ActionList: FC<{ state: ActionsState }> = ({ state }) => {
  const locked = state.busy != null;

  return (
    <>
      {state.note ? <p className='passflow-user-recovery__note'>{state.note}</p> : null}
      <ul className='passflow-user-recovery__actions' aria-label={state.label} aria-busy={locked || undefined}>
        {state.actions.map((item) => (
          <li key={item.action} className='passflow-user-recovery__action'>
            <Button
              size='big'
              variant='option'
              type='button'
              description={item.description}
              disabled={item.disabled || locked}
              aria-busy={state.busy === item.action || undefined}
              data-testid={`user-recovery-action-${item.action}`}
              onClick={() => state.onAction(item.action)}
            >
              {item.label}
            </Button>
          </li>
        ))}
      </ul>
    </>
  );
};

const CodeShownOnce: FC<{ state: CodeState }> = ({ state }) => {
  const copyStatus = state.copyError || (state.copied ? state.copiedLabel : null);

  return (
    <>
      <p className='passflow-user-recovery__text'>{state.message}</p>
      <output className='passflow-user-recovery__code' aria-label={state.codeLabel}>
        {state.code}
      </output>
      <p className='passflow-user-recovery__detail'>{state.detail}</p>
      <div className='passflow-user-recovery__copy'>
        <Button size='small' variant='link' type='button' onClick={state.onCopy}>
          {state.copyLabel}
        </Button>
        {/* Always rendered, so the line has its place before a copy and the text is announced when it arrives. */}
        <p
          className='passflow-user-recovery__copy-status'
          role='status'
          data-tone={state.copyError ? 'error' : 'info'}
          data-testid='user-recovery-copy-status'
        >
          {copyStatus}
        </p>
      </div>
      <LoginActionStack>
        <Button size='big' variant='primary' type='button' onClick={state.onDone}>
          {state.doneLabel}
        </Button>
      </LoginActionStack>
    </>
  );
};

/**
 * Lets an administrator help a user who lost their second factor: email a reset
 * link, reset two-factor, or create a one-time code.
 *
 * The view asks for no confirmation by itself: `onAction` reports the chosen
 * row, and the caller shows the `confirm` state before it runs the action. A
 * caller that runs an action straight from the list marks the row with `busy`.
 *
 * It draws one typed state and owns no copy and no data: the caller maps its
 * recovery phase to `state` and handles the callbacks.
 */
export const UserRecoveryView: FC<UserRecoveryViewProps> = ({ state, title, testId = 'user-recovery' }) => (
  <section className='passflow-user-recovery' data-testid={testId} data-state={state.kind} aria-label={title}>
    <h2 className='passflow-user-recovery__title'>{title}</h2>

    {state.kind === 'actions' ? <ActionList state={state} /> : null}

    {state.kind === 'confirm' ? (
      <>
        <p className='passflow-user-recovery__text'>{state.message}</p>
        <LoginAlert tone='info' message={state.warning} />
        <LoginActionStack>
          <Button
            size='big'
            variant={state.tone === 'warning' ? 'warning' : 'primary'}
            type='button'
            loading={state.busy}
            autoFocus
            onClick={state.onConfirm}
          >
            {state.confirmLabel}
          </Button>
          <Button size='big' variant='clean' type='button' disabled={state.busy} onClick={state.onCancel}>
            {state.cancelLabel}
          </Button>
        </LoginActionStack>
      </>
    ) : null}

    {state.kind === 'done' ? (
      <>
        <LoginSuccess message={state.message} />
        {state.detail ? <p className='passflow-user-recovery__detail'>{state.detail}</p> : null}
        <LoginActionStack>
          <Button size='big' variant='primary' type='button' onClick={state.onDone}>
            {state.doneLabel}
          </Button>
        </LoginActionStack>
      </>
    ) : null}

    {state.kind === 'code' ? <CodeShownOnce state={state} /> : null}

    {state.kind === 'step_up' ? (
      <>
        <LoginAlert message={state.message} />
        {state.detail ? <p className='passflow-user-recovery__detail'>{state.detail}</p> : null}
        <LoginActionStack>
          <Button size='big' variant='clean' type='button' onClick={state.onBack}>
            {state.backLabel}
          </Button>
        </LoginActionStack>
      </>
    ) : null}

    {state.kind === 'failed' ? (
      <>
        <LoginAlert message={state.message} />
        <LoginActionStack>
          {state.retryLabel && state.onRetry ? (
            <Button size='big' variant='primary' type='button' onClick={state.onRetry}>
              {state.retryLabel}
            </Button>
          ) : null}
          <Button size='big' variant='clean' type='button' onClick={state.onBack}>
            {state.backLabel}
          </Button>
        </LoginActionStack>
      </>
    ) : null}
  </section>
);
