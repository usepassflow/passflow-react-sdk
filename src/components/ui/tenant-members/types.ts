import type { BankLockConfirmState, BankLockFailedState, BankLockLoadingState } from '../bank-lock';

/** An action on one row. `busy` spins its button. */
export type TenantMembersAction = { label: string; onClick: () => void; busy?: boolean };

/** One member, or one open invitation. */
export type TenantMembersRow = {
  id: string;
  name: string;
  /** Under the name, already formatted, e.g. `grace@example.com · admin`. */
  detail: string;
  /** Empty when the viewer can do nothing here. */
  actions: readonly TenantMembersAction[];
};

/** The link of an invitation, to copy and send by hand. Keyboard focus moves to its copy button. */
export type TenantMembersLink = {
  message: string;
  url: string;
  copyLabel: string;
  /** How the copy went; null before it. */
  status: string | null;
  failed: boolean;
  onCopy: () => void;
};

export type TenantMembersViewState =
  | BankLockLoadingState
  | Omit<BankLockFailedState, 'link'>
  | BankLockConfirmState
  | {
      kind: 'members';
      /** An action is running: every control is locked. */
      busy: boolean;
      /** The heading over the members, e.g. with their number. */
      membersTitle: string;
      members: readonly TenantMembersRow[];
      /** The heading over the invitations. It also says when there are none. */
      invitationsTitle: string;
      invitations: readonly TenantMembersRow[];
      /** Under the invitations, e.g. which ones the list leaves out. */
      invitationsNote: string | null;
      invite: {
        title: string;
        emailLabel: string;
        /** What an empty email does. */
        emailHint: string;
        roleLabel: string;
        /** The roles on offer; with none there is no role field. */
        roles: readonly string[];
        /** The preselected role. Empty: inviting waits for a choice. */
        role: string;
        /** The role field's text while no role is chosen. */
        rolePlaceholder: string;
        submitLabel: string;
        busy: boolean;
        onSubmit: (email: string, role: string) => void;
      };
      /** The result of the last action. */
      note: string | null;
      error: string | null;
      link: TenantMembersLink | null;
    }
  | {
      /** The choice of a member's new role. Keyboard focus starts on the role field. */
      kind: 'role';
      /** Names the group. */
      title: string;
      /** What the change does. */
      message: string;
      roleLabel: string;
      roles: readonly string[];
      /** The role to change from. It is preselected, and confirming waits for another one. Empty: any role will do. */
      role: string;
      /** The field's text while no role is chosen. */
      rolePlaceholder: string;
      confirmLabel: string;
      cancelLabel: string;
      busy: boolean;
      onConfirm: (role: string) => void;
      onCancel: () => void;
    };

export type TenantMembersViewProps = {
  state: TenantMembersViewState;
  /** The visible heading; it also names the section. */
  title: string;
  /**
   * Only for the SDK's own page, whose title is the heading. Leave it out in your app: it removes the heading, and the
   * title then only names the section.
   */
  framed?: boolean;
  testId?: string;
};
