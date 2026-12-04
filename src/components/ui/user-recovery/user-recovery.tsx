import type { FC } from 'react';
import { Button } from '../button';
import { LoginAlert } from '../login-screen';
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
      actions: readonly UserRecoveryActionView[];
      onAction: (action: UserRecoveryActionKind) => void;
    }
  | {
      kind: 'confirm';
      message: string;
      confirmLabel: string;
      cancelLabel: string;
      /** The confirmed action is in flight: the confirm button spins, cancel is disabled. */
      busy?: boolean;
      /** `warning` for an action that removes or bypasses a factor. */
      tone: 'warning' | 'default';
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
      /** Replaces the copy label once the caller confirms the code reached the clipboard. */
      copiedLabel: string;
      /** The code is on the clipboard: set by the caller after the copy resolved. */
      copied?: boolean;
      /** The copy failed (clipboard denied or missing): a short note under the buttons. */
      copyError?: string | null;
      doneLabel: string;
      onCopy: () => void;
      onDone: () => void;
    }
  | { kind: 'step_up'; message: string; detail?: string; backLabel: string; onBack: () => void }
  | { kind: 'failed'; message: string; retryLabel: string; backLabel: string; onRetry: () => void; onBack: () => void };

export type UserRecoveryViewProps = {
  state: UserRecoveryViewState;
  /** The visible heading. */
  title: string;
  testId?: string;
};

type CodeState = Extract<UserRecoveryViewState, { kind: 'code' }>;

const CodeShownOnce: FC<{ state: CodeState }> = ({ state }) => (
  <>
    <LoginAlert tone='info' message={state.message} />
    <output className='passflow-user-recovery__code' aria-label={state.codeLabel}>
      {state.code}
    </output>
    <LoginAlert tone='info' message={state.detail} />
    <div className='passflow-user-recovery__buttons'>
      <Button size='big' variant='secondary' type='button' onClick={state.onCopy}>
        {state.copied ? state.copiedLabel : state.copyLabel}
      </Button>
      <Button size='big' variant='primary' type='button' onClick={state.onDone}>
        {state.doneLabel}
      </Button>
    </div>
    <LoginAlert message={state.copyError} />
  </>
);

/**
 * Lets an administrator help a user who lost their second factor: send a reset
 * link, clear the second factors, or issue a one-time bypass code. Every action
 * goes through a confirmation step.
 *
 * It draws one typed state and owns no copy and no data: the caller maps its
 * recovery phase to `state` and handles the callbacks.
 */
export const UserRecoveryView: FC<UserRecoveryViewProps> = ({ state, title, testId = 'user-recovery' }) => (
  <section className='passflow-user-recovery' data-testid={testId} data-state={state.kind} aria-label={title}>
    <h2 className='passflow-user-recovery__title'>{title}</h2>

    {state.kind === 'actions' ? (
      <ul className='passflow-user-recovery__actions' aria-label={state.label}>
        {state.actions.map((item) => (
          <li key={item.action} className='passflow-user-recovery__action'>
            <Button
              size='big'
              variant='option'
              type='button'
              description={item.description}
              disabled={item.disabled}
              data-testid={`user-recovery-action-${item.action}`}
              onClick={() => state.onAction(item.action)}
            >
              {item.label}
            </Button>
          </li>
        ))}
      </ul>
    ) : null}

    {state.kind === 'confirm' ? (
      <>
        <LoginAlert tone='info' message={state.message} />
        <div className='passflow-user-recovery__buttons'>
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
        </div>
      </>
    ) : null}

    {state.kind === 'done' ? (
      <>
        <LoginAlert tone='info' message={state.message} />
        <LoginAlert tone='info' message={state.detail} />
        <Button size='big' variant='primary' type='button' onClick={state.onDone}>
          {state.doneLabel}
        </Button>
      </>
    ) : null}

    {state.kind === 'code' ? <CodeShownOnce state={state} /> : null}

    {state.kind === 'step_up' ? (
      <>
        <LoginAlert message={state.message} />
        <LoginAlert tone='info' message={state.detail} />
        <Button size='big' variant='secondary' type='button' onClick={state.onBack}>
          {state.backLabel}
        </Button>
      </>
    ) : null}

    {state.kind === 'failed' ? (
      <>
        <LoginAlert message={state.message} />
        <div className='passflow-user-recovery__buttons'>
          <Button size='big' variant='secondary' type='button' onClick={state.onRetry}>
            {state.retryLabel}
          </Button>
          <Button size='big' variant='clean' type='button' onClick={state.onBack}>
            {state.backLabel}
          </Button>
        </div>
      </>
    ) : null}
  </section>
);
