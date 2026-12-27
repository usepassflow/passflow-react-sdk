import { type FC, type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { cn } from '@/utils';
import { Button } from '../button';
import { FieldSelect, FieldText } from '../fields';
import { LoginAlert } from '../login-screen';
import { Spinner } from '../spinner';
import { VisuallyHidden } from '../visually-hidden';
import type { TenantMembersLink, TenantMembersRow, TenantMembersViewProps, TenantMembersViewState } from './types';
import './tenant-members.css';

type MembersState = Extract<TenantMembersViewState, { kind: 'members' }>;
type RoleState = Extract<TenantMembersViewState, { kind: 'role' }>;
type ConfirmState = Extract<TenantMembersViewState, { kind: 'confirm' }>;

const RoleField: FC<{
  label: string;
  roles: readonly string[];
  value: string;
  placeholder?: string;
  disabled: boolean;
  onChange: (role: string) => void;
}> = ({ label, roles, value, placeholder, disabled, onChange }) => {
  const id = useId();
  return (
    <div className='passflow-tenant-members__field'>
      <label htmlFor={id} className='passflow-field-label'>
        {label}
      </label>
      <FieldSelect
        id={id}
        options={roles.map((role) => ({ value: role, label: role }))}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={onChange}
      />
    </div>
  );
};

/** What is typed into the invite form. A null `role` is the preselected one. */
type InviteDraft = { email: string; role: string | null };
const emptyDraft: InviteDraft = { email: '', role: null };

const Invite: FC<{
  state: MembersState;
  heading: 'h2' | 'h3';
  draft: InviteDraft;
  onDraft: (draft: InviteDraft) => void;
}> = ({ state, heading: Heading, draft, onDraft }) => {
  const { invite, busy, error } = state;
  const id = useId();
  const { email } = draft;
  const role = draft.role ?? invite.role;
  const waitsForRole = invite.roles.length > 0 && !role;

  // A sent invitation resets the form. After a refusal it stays, to correct it.
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !invite.busy && !error) onDraft(emptyDraft);
    wasBusy.current = invite.busy;
  }, [invite.busy, error, onDraft]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    invite.onSubmit(email, role);
  };

  return (
    <form className='passflow-tenant-members__part' aria-labelledby={`${id}-title`} onSubmit={submit}>
      <Heading id={`${id}-title`} className='passflow-tenant-members__subtitle'>
        {invite.title}
      </Heading>
      <p id={`${id}-hint`} className='passflow-tenant-members__detail'>
        {invite.emailHint}
      </p>
      <div className='passflow-tenant-members__fields'>
        <div className='passflow-tenant-members__field'>
          <label htmlFor={`${id}-email`} className='passflow-field-label'>
            {invite.emailLabel}
          </label>
          {/* Read-only and not disabled while an action runs, so that it keeps keyboard focus. */}
          <FieldText
            id={`${id}-email`}
            type='email'
            autoComplete='off'
            aria-describedby={`${id}-hint`}
            readOnly={busy}
            value={email}
            onChange={(event) => onDraft({ ...draft, email: event.target.value })}
          />
        </div>
        {invite.roles.length > 0 ? (
          <RoleField
            label={invite.roleLabel}
            roles={invite.roles}
            value={role}
            placeholder={invite.rolePlaceholder}
            disabled={busy}
            onChange={(next) => onDraft({ ...draft, role: next })}
          />
        ) : null}
        <Button
          size='big'
          variant='primary'
          type='submit'
          loading={invite.busy}
          disabled={!invite.busy && (busy || waitsForRole)}
        >
          {invite.submitLabel}
        </Button>
      </div>
    </form>
  );
};

const InvitationLink: FC<{ link: TenantMembersLink; busy: boolean }> = ({ link, busy }) => {
  const messageId = useId();
  const blockRef = useRef<HTMLDivElement>(null);

  // Another link is a new result, so it takes focus again.
  useEffect(() => {
    blockRef.current?.querySelector('button')?.focus();
  }, [link.url]);

  return (
    <div ref={blockRef} className='passflow-tenant-members__link'>
      <p id={messageId} className='passflow-tenant-members__text'>
        {link.message}
      </p>
      <code className='passflow-tenant-members__url' data-testid='tenant-members-link'>
        {link.url}
      </code>
      <Button
        size='medium'
        variant='secondary'
        type='button'
        disabled={busy}
        aria-describedby={messageId}
        onClick={link.onCopy}
      >
        {link.copyLabel}
      </Button>
      {/* Always rendered, so the text is announced when it arrives and nothing below moves. */}
      <p className='passflow-tenant-members__copy-status' role='status' data-tone={link.failed ? 'error' : 'info'}>
        {link.status}
      </p>
    </div>
  );
};

const Rows: FC<{ rows: readonly TenantMembersRow[]; busy: boolean; labelledBy: string }> = ({ rows, busy, labelledBy }) => (
  <ul className='passflow-tenant-members__list' aria-labelledby={labelledBy}>
    {rows.map((row) => (
      <li key={row.id} className='passflow-tenant-members__row' data-testid={`tenant-members-row-${row.id}`}>
        <div className='passflow-tenant-members__who'>
          <span className='passflow-tenant-members__name'>{row.name}</span>
          <span className='passflow-tenant-members__detail'>{row.detail}</span>
        </div>
        {row.actions.length > 0 ? (
          <div className='passflow-tenant-members__actions'>
            {row.actions.map((action) => (
              <Button
                key={action.label}
                size='small'
                variant='link'
                type='button'
                loading={action.busy}
                disabled={busy && !action.busy}
                onClick={action.onClick}
              >
                {action.label} <VisuallyHidden>{`${row.name}, ${row.detail}`}</VisuallyHidden>
              </Button>
            ))}
          </div>
        ) : null}
      </li>
    ))}
  </ul>
);

/**
 * The result of the last action. It stays mounted, empty, while a question is asked, so that the status is there before
 * its text.
 */
const Result: FC<{ state: MembersState | null }> = ({ state }) => {
  const { note = null, error = null, link = null, busy = false } = state ?? {};
  const linkUrl = link?.url;
  const isEmpty = !note && !error && !link;
  const resultRef = useRef<HTMLDivElement>(null);

  // An action far down the list has its result up here. jsdom, where apps run their tests, cannot scroll.
  useEffect(() => {
    if (note || error || linkUrl) resultRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [note, error, linkUrl]);

  return (
    <div ref={resultRef} className={cn('passflow-tenant-members__part', { 'passflow-tenant-members__part--empty': isEmpty })}>
      <LoginAlert tone='info' align='start' standing message={note} />
      <LoginAlert align='start' message={error} />
      {link ? <InvitationLink link={link} busy={busy} /> : null}
    </div>
  );
};

const Lists: FC<{ state: MembersState; heading: 'h2' | 'h3' }> = ({ state, heading: Heading }) => {
  const membersId = useId();
  const invitationsId = useId();

  return (
    <>
      <div className='passflow-tenant-members__part'>
        <Heading id={membersId} className='passflow-tenant-members__subtitle'>
          {state.membersTitle}
        </Heading>
        <Rows rows={state.members} busy={state.busy} labelledBy={membersId} />
      </div>
      <div className='passflow-tenant-members__part'>
        <Heading id={invitationsId} className='passflow-tenant-members__subtitle'>
          {state.invitationsTitle}
        </Heading>
        {state.invitations.length > 0 ? <Rows rows={state.invitations} busy={state.busy} labelledBy={invitationsId} /> : null}
        {state.invitationsNote ? <p className='passflow-tenant-members__detail'>{state.invitationsNote}</p> : null}
      </div>
    </>
  );
};

const RoleChoice: FC<{ state: RoleState }> = ({ state }) => {
  const id = useId();
  const [role, setRole] = useState(state.role);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    formRef.current?.querySelector('select')?.focus();
  }, []);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    state.onConfirm(role);
  };

  return (
    <form
      ref={formRef}
      className='passflow-tenant-members__part'
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-message`}
      onSubmit={submit}
    >
      <p id={`${id}-title`} className='passflow-tenant-members__name'>
        {state.title}
      </p>
      <p id={`${id}-message`} className='passflow-tenant-members__text'>
        {state.message}
      </p>
      <RoleField
        label={state.roleLabel}
        roles={state.roles}
        value={role}
        placeholder={state.rolePlaceholder}
        disabled={state.busy}
        onChange={setRole}
      />
      <div className='passflow-tenant-members__answers'>
        {/* The same role again would only sign the member out. */}
        <Button size='big' variant='primary' type='submit' loading={state.busy} disabled={!state.busy && role === state.role}>
          {state.confirmLabel}
        </Button>
        <Button size='big' variant='clean' type='button' disabled={state.busy} onClick={state.onCancel}>
          {state.cancelLabel}
        </Button>
      </div>
    </form>
  );
};

/** The question names the group, and keyboard focus moves to the confirm button when it appears. */
const Confirm: FC<{ state: ConfirmState }> = ({ state }) => {
  const messageId = useId();
  const groupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    groupRef.current?.querySelector('button')?.focus();
  }, []);

  return (
    <div ref={groupRef} role='group' aria-labelledby={messageId} className='passflow-tenant-members__part'>
      <p id={messageId} className='passflow-tenant-members__text'>
        {state.message}
      </p>
      <div className='passflow-tenant-members__answers'>
        <Button size='big' variant='warning' type='button' loading={state.busy} onClick={state.onConfirm}>
          {state.confirmLabel}
        </Button>
        <Button size='big' variant='clean' type='button' disabled={state.busy} onClick={state.onCancel}>
          {state.cancelLabel}
        </Button>
      </div>
    </div>
  );
};

const Body: FC<{ state: TenantMembersViewState; heading: 'h2' | 'h3' }> = ({ state, heading }) => {
  switch (state.kind) {
    case 'loading':
      return (
        <div className='passflow-tenant-members__loading'>
          <Spinner />
          <p className='passflow-tenant-members__detail' role='status'>
            {state.message}
          </p>
        </div>
      );
    case 'failed':
      return (
        <div className='passflow-tenant-members__part'>
          <LoginAlert align='start' message={state.message} />
          {state.retry ? (
            <div className='passflow-tenant-members__answers'>
              <Button size='big' variant='primary' type='button' onClick={state.retry.onClick}>
                {state.retry.label}
              </Button>
            </div>
          ) : null}
        </div>
      );
    case 'members':
      return <Lists state={state} heading={heading} />;
    case 'role':
      return <RoleChoice state={state} />;
    case 'confirm':
      return <Confirm state={state} />;
  }
};

/**
 * The people in one tenant and the invitations still open, with a form that invites someone, by email or with a link to
 * send by hand. Each row offers only the actions it is given.
 *
 * The view asks for no confirmation by itself: a row reports its action, and the caller shows the `confirm` or `role`
 * state before it changes anything. It draws one typed state and owns no copy and no data.
 *
 * It takes the width it is given. Several can stand on one page.
 */
export const TenantMembersView: FC<TenantMembersViewProps> = ({ state, title, framed = false, testId = 'tenant-members' }) => {
  const sectionRef = useRef<HTMLElement>(null);

  const [draft, setDraft] = useState(emptyDraft);
  const members = state.kind === 'members' ? state : null;
  const heading = framed ? 'h2' : 'h3';

  // A pressed button can be gone with the state or the invitation it stood in. The keyboard then goes on from the top of
  // the card. After the first load nothing was pressed, so focus stays where it is.
  const shown = [state.kind, ...(members?.invitations ?? []).map(({ id }) => id)].join(' ');
  const previous = useRef({ kind: state.kind, shown });
  useEffect(() => {
    const isLost = document.activeElement === document.body;
    if (previous.current.shown !== shown && previous.current.kind !== 'loading' && isLost) sectionRef.current?.focus();
    previous.current = { kind: state.kind, shown };
  }, [state.kind, shown]);

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      className={cn('passflow-tenant-members', {
        'passflow-form-container passflow-tenant-members--framed': framed,
      })}
      data-testid={testId}
      data-state={state.kind}
      aria-label={title}
    >
      {framed ? null : <h2 className='passflow-tenant-members__title'>{title}</h2>}
      {members ? <Invite state={members} heading={heading} draft={draft} onDraft={setDraft} /> : null}
      {state.kind === 'loading' || state.kind === 'failed' ? null : <Result state={members} />}
      <Body state={state} heading={heading} />
    </section>
  );
};
