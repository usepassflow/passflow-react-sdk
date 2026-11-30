import type { TwoFactorMethod } from '@passflow/core';
import { type FC, useState } from 'react';
import { Button } from '../button';
import { LoginAlert } from '../login-screen';
import { Spinner } from '../spinner';
import './two-factor-preferred-method.css';

export type TwoFactorPreferredMethodOption = { method: TwoFactorMethod; label: string; description?: string };

export type TwoFactorPreferredMethodState =
  | { kind: 'loading'; message: string }
  | { kind: 'failed'; message: string; retryLabel: string; onRetry: () => void }
  | { kind: 'empty'; message: string }
  | {
      kind: 'ready';
      /** Names the group for assistive technology. */
      label: string;
      /** The "no preference" row: pressed when `preferred` is null. */
      none: { label: string; description?: string };
      options: readonly TwoFactorPreferredMethodOption[];
      preferred: TwoFactorMethod | null;
      /** A write is in flight: no row can be activated. */
      busy?: boolean;
      error?: string | null;
      onSelect: (method: TwoFactorMethod | null) => void;
    };

export type TwoFactorPreferredMethodViewProps = { state: TwoFactorPreferredMethodState; testId?: string };

type ReadyState = Extract<TwoFactorPreferredMethodState, { kind: 'ready' }>;

type Row = { method: TwoFactorMethod | null; label: string; description?: string };

const ROW_TEST_ID = 'two-factor-preferred-method-option';

/**
 * The rows. Each is `Button variant='option'`, so the list contributes layout
 * only.
 *
 * During a write the row the user activated is `loading`: it ignores presses
 * but is not natively disabled, so keyboard focus stays on it. Every other row
 * is disabled. The list remembers which row was activated, because `busy` alone
 * does not say.
 */
const Options: FC<{ state: ReadyState }> = ({ state }) => {
  const { label, none, options, preferred, busy = false, onSelect } = state;
  // `undefined` until a row is activated; `null` is the "no preference" row.
  const [activated, setActivated] = useState<TwoFactorMethod | null | undefined>(undefined);

  const rows: Row[] = [{ method: null, ...none }, ...options];

  return (
    <ul className='passflow-two-factor-preferred-method__options' aria-label={label}>
      {rows.map((row) => {
        const saving = busy && row.method === activated;
        return (
          <li key={row.method ?? 'none'} className='passflow-two-factor-preferred-method__option'>
            <Button
              size='big'
              variant='option'
              type='button'
              loading={saving}
              disabled={busy && !saving}
              pressed={row.method === preferred}
              description={row.description}
              data-testid={`${ROW_TEST_ID}-${row.method ?? 'none'}`}
              onClick={() => {
                setActivated(row.method);
                onSelect(row.method);
              }}
            >
              {row.label}
            </Button>
          </li>
        );
      })}
    </ul>
  );
};

/**
 * Lets a signed-in user pick the second factor that sign-in offers first, or
 * leave the choice to sign-in.
 *
 * It draws one typed state and owns no copy and no data: the caller maps what
 * it loaded to `state` and handles `onSelect` and `onRetry`.
 */
export const TwoFactorPreferredMethodView: FC<TwoFactorPreferredMethodViewProps> = ({
  state,
  testId = 'two-factor-preferred-method',
}) => (
  <div className='passflow-two-factor-preferred-method' data-testid={testId} data-state={state.kind}>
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
        <Options state={state} />
        <LoginAlert message={state.error} />
      </>
    ) : null}
  </div>
);
