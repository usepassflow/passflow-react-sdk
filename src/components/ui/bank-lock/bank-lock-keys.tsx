import { type FC, type FormEvent, useId, useState } from 'react';
import { cn } from '@/utils';
import { Button } from '../button';
import { FieldText } from '../fields';
import { LoginAlert } from '../login-screen';
import { LoginActionStack, LoginSuccess } from '../login-screen/shared';
import { VisuallyHidden } from '../visually-hidden';
import { BankLockLink, BankLockSharedState } from './bank-lock-request';
import type { BankLockKeysViewProps, BankLockKeysViewState } from './types';
import './bank-lock.css';

export type { BankLockKeyRow, BankLockKeysViewProps, BankLockKeysViewState } from './types';

type StateOf<Kind extends BankLockKeysViewState['kind']> = Extract<BankLockKeysViewState, { kind: Kind }>;

const Keys: FC<{ state: StateOf<'keys'> }> = ({ state }) => (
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
    <LoginActionStack>
      <Button size='big' variant='primary' type='button' onClick={state.onAdd}>
        {state.addLabel}
      </Button>
    </LoginActionStack>
    {state.link ? <BankLockLink link={state.link} /> : null}
  </>
);

const Name: FC<{ state: StateOf<'name'> }> = ({ state }) => {
  const nameId = useId();
  const [name, setName] = useState(state.name);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    state.onContinue(name);
  };

  return (
    <form className='passflow-bank-lock__add' onSubmit={submit}>
      <div className='passflow-bank-lock__field'>
        <label htmlFor={nameId} className='passflow-field-label'>
          {state.nameLabel}
        </label>
        <FieldText id={nameId} autoComplete='off' autoFocus value={name} onChange={(event) => setName(event.target.value)} />
      </div>
      <LoginAlert message={state.error} />
      <LoginActionStack>
        <Button size='big' variant='primary' type='submit'>
          {state.continueLabel}
        </Button>
        <Button size='big' variant='clean' type='button' onClick={state.onCancel}>
          {state.cancelLabel}
        </Button>
      </LoginActionStack>
    </form>
  );
};

const Added: FC<{ state: StateOf<'added'> }> = ({ state }) => (
  <>
    <LoginSuccess message={state.message} />
    <LoginActionStack>
      <Button size='big' variant='primary' type='button' autoFocus onClick={state.onDone}>
        {state.doneLabel}
      </Button>
    </LoginActionStack>
    {state.link ? <BankLockLink link={state.link} /> : null}
  </>
);

/**
 * The security keys a signed-in user can sign held changes with, one thing per screen: the list, the name of a new key,
 * the added key, and the question before a removal.
 *
 * The view moves to no screen by itself: `onAdd` and `onRemove` report the press, and the caller shows the `name` or
 * the `confirm` state. The name field's text lives here and reaches the caller in `onContinue`.
 *
 * It draws one typed state and owns no copy and no data. In an app's own page,
 * `bankLockKeysScreen` makes `state` from what `useBankLockKeys` returns.
 */
export const BankLockKeysView: FC<BankLockKeysViewProps> = ({ state, title, framed = false, testId = 'bank-lock-keys' }) => (
  <section
    className={cn('passflow-bank-lock', { 'passflow-form-container passflow-bank-lock--framed': framed })}
    data-testid={testId}
    data-state={state.kind}
    aria-label={title}
  >
    {framed ? null : <h2 className='passflow-bank-lock__title'>{title}</h2>}
    {state.kind === 'keys' ? (
      <Keys state={state} />
    ) : state.kind === 'name' ? (
      <Name state={state} />
    ) : state.kind === 'added' ? (
      <Added state={state} />
    ) : (
      <BankLockSharedState state={state} />
    )}
  </section>
);
