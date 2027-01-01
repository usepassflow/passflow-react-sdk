import {
  type Invitation,
  type InviteLinkResponse,
  isBankLockHeld,
  PassflowError,
  type PassflowTenantResponse,
} from '@passflow/core';
import { useCallback, useRef, useState } from 'react';
import { serverErrorIdFrom } from '@/utils/auth-error';
import { roleNamesOf, rootGroupIdOf, rootMembersOf } from '@/utils/tenant-members';
import { isUpgradeFailure } from '@/utils/upgrade-failure';
import { useIsomorphicLayoutEffect } from './use-isomorphic-layout-effect';
import { usePassflow } from './use-passflow';

/** Why a call failed: the error's id, and the server's text for the user. `message` is null when there is no such text. */
export type TenantMembersFailure = { id: string | null; message: string | null };

/** What the last action did. */
export type TenantMembersDone =
  | { kind: 'invited' | 'resent'; email: string }
  /** The link of an invitation, as the server answered it. */
  | { kind: 'link'; answer: InviteLinkResponse }
  /** `held`: the tenant's bank lock holds the change until approvers sign it, so nothing changed yet. */
  | { kind: 'role_changed' | 'removed' | 'cancelled' | 'held' };

/** Where the list of a tenant's members stands. */
export type TenantMembersPhase =
  | { kind: 'loading' }
  /** The signed-in user may not manage this tenant's members, or is not in the tenant. */
  | { kind: 'refused' }
  | { kind: 'load_failed'; failure: TenantMembersFailure }
  /** The lists are shown. `done` is what the last action did, `failure` why it was refused. */
  | { kind: 'ready'; done?: TenantMembersDone; failure?: TenantMembersFailure }
  | { kind: 'inviting' }
  | { kind: 'resending' | 'getting_link'; invitationId: string }
  | { kind: 'change_role'; userId: string; busy: boolean }
  | { kind: 'confirm_remove'; userId: string; busy: boolean }
  | { kind: 'confirm_cancel'; invitationId: string; busy: boolean };

export type UseTenantMembersResult = {
  /** The tenant with its groups, members and roles, as the server sent it; null until it is read, and once refused. */
  tenant: PassflowTenantResponse | null;
  /**
   * The open invitations, at most 100. A server before v0.195.5 leaves some out: of several for one email, and of several
   * without an email, it sends only the newest. The older ones work until they expire.
   */
  invitations: Invitation[];
  /** The server has more to list than `invitations`. */
  hasMoreInvitations: boolean;
  phase: TenantMembersPhase;
  /** Reads the lists again. */
  reload: () => void;
  /**
   * Emails an invitation. With an empty `email` nothing is sent, and `done` carries the link. `callback` is where the
   * invited person ends: an address registered for the app, or the server refuses the invitation.
   */
  invite: (email: string, role?: string, callback?: string) => Promise<void>;
  /** Emails an open invitation again, with a new link. The old link stops working. */
  resend: (invitationId: string) => Promise<void>;
  /** Asks for the link of an open invitation. */
  getLink: (invitationId: string) => Promise<void>;
  /** Opens the choice of a member's new role. */
  askChangeRole: (userId: string) => void;
  /** Gives the chosen member this one role, by its name, in place of all roles in the root group. Signs them out. */
  changeRole: (role: string) => Promise<void>;
  /** Opens the confirmation of a member's removal. */
  askRemove: (userId: string) => void;
  /** Opens the confirmation of an invitation's cancellation. */
  askCancel: (invitationId: string) => void;
  /** Runs what `askRemove` or `askCancel` asked about. */
  confirm: () => Promise<void>;
  /** Back to the lists, dropping `done` and `failure`. */
  back: () => void;
};

type State = Pick<UseTenantMembersResult, 'tenant' | 'invitations' | 'hasMoreInvitations' | 'phase'> & { tenantId: string };

/** The lists are empty until the tenant is read. */
const unread = (tenantId: string, phase: TenantMembersPhase): State => ({
  tenantId,
  tenant: null,
  invitations: [],
  hasMoreInvitations: false,
  phase,
});

const INVITATIONS_LIMIT = 100;

/** The server's answer to a user who may not manage the tenant, member or not. */
const REFUSED_ERROR_ID = 'error.storage.tenant.user.has.no.permission';

const failureFrom = (error: unknown): TenantMembersFailure => {
  const id = serverErrorIdFrom(error);
  // The text of a server fault or a 401 is written for developers. Core gives an answer without an error body an id of its own.
  const isRefusal =
    error instanceof PassflowError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 401 &&
    !error.id.startsWith('error.http.');
  return { id: typeof id === 'string' ? id : null, message: isRefusal ? error.message : null };
};

/**
 * The members and open invitations of one tenant, and the actions on them. The server decides who may do what: a
 * refused action puts the server's text in `phase.failure`. Every action reads the lists again, also a failed one: the
 * server may have changed something before it failed.
 *
 * The lists belong to the user who was signed in when they were read. Mount the component again when that user changes.
 */
export const useTenantMembers = (tenantId: string): UseTenantMembersResult => {
  const passflow = usePassflow();
  const [state, setState] = useState(() => unread(tenantId, { kind: 'loading' }));
  // In the first render of another tenant the state is still that of the one before.
  const { tenant, invitations, hasMoreInvitations, phase } =
    state.tenantId === tenantId ? state : unread(tenantId, { kind: 'loading' });
  const setPhase = useCallback((next: TenantMembersPhase) => setState((last) => ({ ...last, phase: next })), []);

  // The visit whose answers still count. Another tenant or an unmount starts or ends one, and late answers are dropped.
  const visit = useRef<object | null>(null);

  const read = useCallback(
    async (next: TenantMembersPhase) => {
      const current = visit.current;
      const readInvitations = async () => {
        const page = { tenantID: tenantId, limit: INVITATIONS_LIMIT };
        let open = await passflow.getInvitations(page);
        // The server can answer an empty page while more follow.
        while (visit.current === current && !open.invites?.length && open.nextPageSkip) {
          open = await passflow.getInvitations({ ...page, skip: open.nextPageSkip });
        }
        return open;
      };
      try {
        const [details, open] = await Promise.all([passflow.tenant.getTenantDetails(tenantId), readInvitations()]);
        if (visit.current !== current) return;
        setState({
          tenantId,
          tenant: details,
          // The server can answer null for an empty list.
          invitations: open.invites ?? [],
          hasMoreInvitations: Boolean(open.nextPageSkip),
          phase: next,
        });
      } catch (error) {
        if (visit.current !== current) return;
        const failure = failureFrom(error);
        if (failure.id === REFUSED_ERROR_ID) setState(unread(tenantId, { kind: 'refused' }));
        else setPhase({ kind: 'load_failed', failure });
      }
    },
    [passflow, tenantId, setPhase],
  );

  const reload = useCallback(() => {
    setPhase({ kind: 'loading' });
    void read({ kind: 'ready' });
  }, [read, setPhase]);

  useIsomorphicLayoutEffect(() => {
    visit.current = {};
    setState(unread(tenantId, { kind: 'loading' }));
    void read({ kind: 'ready' });
    return () => {
      visit.current = null;
    };
  }, [read, tenantId]);

  const run = async <T>(busy: TenantMembersPhase, call: () => Promise<T>, done: (answer: T) => TenantMembersDone) => {
    const current = visit.current;
    setPhase(busy);
    try {
      const answer = await call();
      if (visit.current !== current) return;
      await read({ kind: 'ready', done: isBankLockHeld(answer) ? { kind: 'held' } : done(answer) });
    } catch (error) {
      const failure = isUpgradeFailure(error) ? undefined : failureFrom(error);
      if (visit.current === current) await read({ kind: 'ready', failure });
    }
  };

  const invite = (typed: string, role?: string, callback?: string) => {
    const email = typed.trim();
    return run(
      { kind: 'inviting' },
      () =>
        passflow.requestInviteLink({
          tenant: tenantId,
          ...(email && { email }),
          role,
          ...(callback && { callback }),
          send_to_email: email !== '',
        }),
      (answer) => {
        if (email) return { kind: 'invited', email };
        const { link } = answer;
        // `run` shows this as a failed action: without an email the link is all there is to show.
        if (!link) throw new Error('The answer carries no invitation link');
        return { kind: 'link', answer: { ...answer, link } };
      },
    );
  };

  const resend = (invitationId: string) =>
    run(
      { kind: 'resending', invitationId },
      () => passflow.resendInvitation(invitationId),
      () => ({ kind: 'resent', email: invitations.find(({ id }) => id === invitationId)?.email ?? '' }),
    );

  const getLink = (invitationId: string) =>
    run(
      { kind: 'getting_link', invitationId },
      () => passflow.getInvitationLink(invitationId),
      (answer) => ({ kind: 'link', answer }),
    );

  const back = () => setPhase({ kind: 'ready' });

  const changeRole = async (role: string) => {
    const groupId = rootGroupIdOf(tenant);
    if (phase.kind !== 'change_role' || !groupId) return;
    const { userId } = phase;
    const roles = roleNamesOf(rootMembersOf(tenant).find(({ id }) => id === userId));
    // The same role again would only sign the member out.
    if (roles.length === 1 && roles[0] === role) return back();
    await run(
      { ...phase, busy: true },
      () => passflow.tenant.changeUserRoles(tenantId, groupId, userId, [role]),
      () => ({ kind: 'role_changed' }),
    );
  };

  const confirm = async () => {
    if (phase.kind === 'confirm_remove') {
      const { userId } = phase;
      await run(
        { ...phase, busy: true },
        () => passflow.tenant.deleteUserFromTenant(tenantId, userId),
        () => ({ kind: 'removed' }),
      );
    }
    if (phase.kind === 'confirm_cancel') {
      const { invitationId } = phase;
      await run(
        { ...phase, busy: true },
        () => passflow.deleteInvitation(invitationId),
        () => ({ kind: 'cancelled' }),
      );
    }
  };

  return {
    tenant,
    invitations,
    hasMoreInvitations,
    phase,
    reload,
    invite,
    resend,
    getLink,
    askChangeRole: (userId) => setPhase({ kind: 'change_role', userId, busy: false }),
    changeRole,
    askRemove: (userId) => setPhase({ kind: 'confirm_remove', userId, busy: false }),
    askCancel: (invitationId) => setPhase({ kind: 'confirm_cancel', invitationId, busy: false }),
    confirm,
    back,
  };
};
