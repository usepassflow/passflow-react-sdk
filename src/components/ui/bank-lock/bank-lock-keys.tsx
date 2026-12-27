import { type FC, type FormEvent, useEffect, useId, useState } from 'react';
import { cn } from '@/utils';
import { Button } from '../button';
import { FieldText } from '../fields';
import { LoginAlert } from '../login-screen';
import { LoginActionStack } from '../login-screen/shared';
import { VisuallyHidden } from '../visually-hidden';
import { BankLockLink, BankLockSharedState } from './bank-lock-request';
import type { BankLockKeysViewProps, BankLockKeysViewState } from './types';
import './bank-lock.css';

export type { BankLockKeyRow, BankLockKeysViewProps, BankLockKeysViewState } from './types';

type KeysState = Extract<BankLockKeysViewState, { kind: 'keys' }>;

const Keys: FC<{ state: KeysState; name: string; onNameChange: (name: string) => void }> = ({ state, name, onNameChange }) => {
  const nameId = useId();

  const add = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    state.onAdd(name);
  };

  return (
    <>
      {state.keys.length > 0 ? (
        <ul className='passflow-bank-lock__list' aria-label={state.label}>
          {state.keys.map((key) => (
            <li key={key.id} className='passflow-bank-lock__item' data-testid={`bank-lock-key-${key.id}`}>
              <div className='passflow-bank-lock__key'>
                <span className='passflow-bank-lock__key-name'>{key.name}</span>
                <span className='passflow-bank-lock__key-detail'>{key.detail}</span>
              </div>
              <div className='passflow-bank-lock__key-action'>
                <Button size='small' variant='link' type='button' onClick={() => state.onRemove(key.id)}>
                  {state.removeLabel} <VisuallyHidden>{key.name}</VisuallyHidden>
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className='passflow-bank-lock__status' role='status'>
          {state.emptyMessage}
        </p>
      )}
      <LoginAlert tone='info' message={state.note} />
      <form className='passflow-bank-lock__add' onSubmit={add}>
        <div className='passflow-bank-lock__field'>
          <label htmlFor={nameId} className='passflow-field-label'>
            {state.nameLabel}
          </label>
          <FieldText id={nameId} autoComplete='off' value={name} onChange={(event) => onNameChange(event.target.value)} />
        </div>
        <LoginActionStack>
          <Button size='big' variant='primary' type='submit'>
            {state.addLabel}
          </Button>
        </LoginActionStack>
      </form>
      <LoginAlert message={state.error} />
      {state.link ? <BankLockLink link={state.link} /> : null}
    </>
  );
};

/**
 * The security keys a signed-in user can sign held changes with: each with a
 * remove link, and a field to add one under an optional name.
 *
 * The view asks for no confirmation by itself: `onRemove` reports the key, and
 * the caller shows the `confirm` state before it removes it. The name field's
 * text lives here and reaches the caller in `onAdd`. It stays through every
 * state until `added` says that a key was added.
 *
 * It draws one typed state and owns no copy and no data. In an app's own page,
 * `bankLockKeysScreen` makes `state` from what `useBankLockKeys` returns.
 */
export const BankLockKeysView: FC<BankLockKeysViewProps> = ({ state, title, framed = false, testId = 'bank-lock-keys' }) => {
  const [name, setName] = useState('');
  const added = state.kind === 'keys' && state.added;
  useEffect(() => {
    if (added) setName('');
  }, [added]);

  return (
    <section
      className={cn('passflow-bank-lock', { 'passflow-form-container passflow-bank-lock--framed': framed })}
      data-testid={testId}
      data-state={state.kind}
      aria-label={title}
    >
      {framed ? null : <h2 className='passflow-bank-lock__title'>{title}</h2>}
      {state.kind === 'keys' ? (
        <Keys state={state} name={name} onNameChange={setName} />
      ) : (
        <BankLockSharedState state={state} />
      )}
    </section>
  );
};
