import { type FC, type FormEvent, type PropsWithChildren, useId, useState } from 'react';
import { Button } from '../button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../dialog';
import { FieldText } from '../fields/field-text';
import { Icon } from '../icon';
import { LoginAlert } from '../login-screen/shared';
import { Popover, PopoverAnchor, PopoverContent } from '../popover';
import { Spinner } from '../spinner';
import { VisuallyHidden } from '../visually-hidden';
import './key-list.css';

export type KeyListRow = {
  id: string;
  /** Already resolved: the key's name, or `Passkey` / `Security key` when it has none. */
  name: string;
  /** Already formatted, e.g. `Created December 3, 2026`. */
  created: string;
  /** Already formatted, e.g. `Last used December 5, 2026`. */
  lastUsed: string;
};

/** The open rename dialog for one key. */
export type KeyListRename = {
  id: string;
  /** The dialog's title, e.g. `Rename passkey`. */
  title: string;
  /** The field's label, e.g. `Name`. */
  label: string;
  /** The field starts with this name. */
  initialName: string;
  saveLabel: string;
  cancelLabel: string;
  /** Called with the trimmed name. Save is disabled while the field is empty. */
  onSave: (name: string) => void;
  onCancel: () => void;
};

export type KeyListLabels = {
  /** The row menu button's name, followed by the key's name. */
  actions: string;
  rename: string;
  remove: string;
};

export type KeyListProps = {
  /** The section's heading (h3). Absent when the page title already names the only list. */
  heading?: string;
  /** Names the list for assistive technology. */
  label: string;
  icon: 'passkey' | 'key';
  keys: readonly KeyListRow[];
  /** Shown instead of the list when `keys` is empty and there is no error. */
  emptyMessage: string;
  addLabel: string;
  labels: KeyListLabels;
  /** The first read of the list: a spinner in place of the list and the add button. */
  loading?: boolean;
  /** An action is in flight: every action is disabled and the list stays. */
  busy?: boolean;
  error?: string | null;
  rename?: KeyListRename | null;
  onAdd: () => void;
  onRename: (id: string) => void;
  onRemove: (id: string) => void;
  testId?: string;
};

/** The row menu: a button that opens Rename and Remove. */
const RowMenu: FC<
  { row: KeyListRow; labels: KeyListLabels; disabled: boolean } & Pick<KeyListProps, 'onRename' | 'onRemove'>
> = ({ row, labels, disabled, onRename, onRemove }) => {
  const [open, setOpen] = useState(false);
  const pick = (action: (id: string) => void) => {
    setOpen(false);
    action(row.id);
  };

  return (
    <Popover open={open && !disabled} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <span className='passflow-key-list__menu-anchor'>
          <Button
            size='small'
            variant='clean'
            type='button'
            asIcon
            withRipple={false}
            disabled={disabled}
            aria-label={`${labels.actions} ${row.name}`}
            aria-haspopup='true'
            aria-expanded={open && !disabled}
            onClick={() => setOpen((value) => !value)}
          >
            <Icon type='general' id='dots-vertical' size='small' decorative />
          </Button>
        </span>
      </PopoverAnchor>
      <PopoverContent align='end' className='passflow-key-list__menu'>
        <Button
          size='small'
          variant='clean'
          type='button'
          withRipple={false}
          className='passflow-key-list__menu-item'
          onClick={() => pick(onRename)}
        >
          {labels.rename} <VisuallyHidden>{row.name}</VisuallyHidden>
        </Button>
        <Button
          size='small'
          variant='clean'
          type='button'
          withRipple={false}
          className='passflow-key-list__menu-item passflow-key-list__menu-item--remove'
          onClick={() => pick(onRemove)}
        >
          {labels.remove} <VisuallyHidden>{row.name}</VisuallyHidden>
        </Button>
      </PopoverContent>
    </Popover>
  );
};

/** The rename dialog. The field starts with the current name; Save needs a non-empty name. */
const RenameDialog: FC<{ rename: KeyListRename }> = ({ rename }) => {
  const inputId = useId();
  const [name, setName] = useState(rename.initialName);
  const trimmed = name.trim();

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (trimmed) rename.onSave(trimmed);
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) rename.onCancel();
      }}
    >
      <DialogContent className='passflow-key-list__dialog' data-testid='key-list-rename' aria-describedby={undefined}>
        <DialogHeader className='passflow-key-list__dialog-header'>
          <DialogTitle>{rename.title}</DialogTitle>
        </DialogHeader>
        <form className='passflow-key-list__dialog-form' onSubmit={submit}>
          <div className='passflow-form-field'>
            <div className='passflow-form-field__header'>
              <label htmlFor={inputId} className='passflow-field-label'>
                {rename.label}
              </label>
            </div>
            <FieldText id={inputId} name='name' value={name} autoComplete='off' onChange={(e) => setName(e.target.value)} />
          </div>
          <div className='passflow-key-list__dialog-actions'>
            <Button size='big' variant='primary' type='submit' disabled={!trimmed}>
              {rename.saveLabel}
            </Button>
            <Button size='big' variant='clean' type='button' onClick={rename.onCancel}>
              {rename.cancelLabel}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};

/**
 * The signed-in user's passkeys or security keys: one row per key with a menu to rename or remove it, an add button
 * under the list, and the rename dialog. It owns no copy and no data: the caller maps what it loaded to props and
 * handles the callbacks.
 */
export const KeyList: FC<KeyListProps> = ({
  heading,
  label,
  icon,
  keys,
  emptyMessage,
  addLabel,
  labels,
  loading = false,
  busy = false,
  error = null,
  rename = null,
  onAdd,
  onRename,
  onRemove,
  testId = 'key-list',
}) => {
  const headingId = useId();
  return (
    <section
      className='passflow-key-list'
      data-testid={testId}
      aria-labelledby={heading ? headingId : undefined}
      aria-label={heading ? undefined : label}
      aria-busy={busy || loading}
    >
      {heading ? (
        <h3 id={headingId} className='passflow-key-list__heading'>
          {heading}
        </h3>
      ) : null}
      {loading ? (
        <Spinner label={label} />
      ) : (
        <>
          {keys.length > 0 ? (
            <ul className='passflow-key-list__list' aria-label={label}>
              {keys.map((row) => (
                <li key={row.id} className='passflow-key-list__item' data-testid={`key-list-row-${row.id}`}>
                  <Icon type='general' id={icon} size='big' decorative />
                  <div className='passflow-key-list__details'>
                    <span className='passflow-key-list__name'>{row.name}</span>
                    <span className='passflow-key-list__meta'>{row.created}</span>
                    <span className='passflow-key-list__meta'>{row.lastUsed}</span>
                  </div>
                  <RowMenu row={row} labels={labels} disabled={busy} onRename={onRename} onRemove={onRemove} />
                </li>
              ))}
            </ul>
          ) : error ? null : (
            <p className='passflow-key-list__empty' role='status'>
              {emptyMessage}
            </p>
          )}
          <LoginAlert message={error} />
          <Button size='big' variant='outlined' type='button' disabled={busy} onClick={onAdd}>
            {addLabel}
          </Button>
        </>
      )}
      {rename ? <RenameDialog key={rename.id} rename={rename} /> : null}
    </section>
  );
};

export type KeyListActionProps = {
  /** The section's heading (h3). */
  heading: string;
  text: string;
  testId?: string;
} & ({ actionLabel: string; onAction: () => void } | { actionLabel?: undefined; onAction?: undefined });

/** A section beside the key lists with a text and at most one action, such as the person's recovery codes. */
export const KeyListAction: FC<KeyListActionProps> = ({ heading, text, actionLabel, onAction, testId = 'key-list-action' }) => {
  const headingId = useId();
  return (
    <section className='passflow-key-list' data-testid={testId} aria-labelledby={headingId}>
      <h3 id={headingId} className='passflow-key-list__heading'>
        {heading}
      </h3>
      <p className='passflow-key-list__text'>{text}</p>
      {onAction ? (
        <Button size='big' variant='outlined' type='button' onClick={onAction}>
          {actionLabel}
        </Button>
      ) : null}
    </section>
  );
};

/** Stacks several key lists on one page, with the gap between sections. */
export const KeyListStack: FC<PropsWithChildren> = ({ children }) => <div className='passflow-key-list-stack'>{children}</div>;
