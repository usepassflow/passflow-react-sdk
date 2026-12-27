/** One labelled value of a held change, e.g. `Asked by` / `a@x.test`. */
export type BankLockDetailRow = { label: string; value: string };

/** An action offered on a held change. `busy` shows the spinner on its button and locks the other actions. */
export type BankLockViewAction = { label: string; onClick: () => void; busy?: boolean };

/** A link to another page. */
export type BankLockViewLink = { label: string; href: string };

/** A spinner and one line: a read in flight, or a security key being touched. */
export type BankLockLoadingState = { kind: 'loading'; message: string };

/** The read failed. A retry is offered only when `retry` is given. */
export type BankLockFailedState = {
  kind: 'failed';
  message: string;
  retry?: { label: string; onClick: () => void };
  /** Shown last, e.g. back to the held change. */
  link?: BankLockViewLink;
};

/** A question before an action that cannot be undone. Keyboard focus starts on the confirm button. */
export type BankLockConfirmState = {
  kind: 'confirm';
  /** The question; it names the group. */
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  /** The confirmed action is in flight: the confirm button spins, cancel is disabled. */
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/** The action cannot be done on this page. `link` points at the page where it can. */
export type BankLockOriginState = {
  kind: 'origin';
  message: string;
  link?: BankLockViewLink;
  backLabel: string;
  onBack: () => void;
};

export type BankLockRequestViewState =
  | BankLockLoadingState
  | BankLockFailedState
  | {
      kind: 'request';
      /** The request's state in words, e.g. `Waiting for signatures`. */
      status: string;
      /** A row with an empty value is not passed. */
      rows: readonly BankLockDetailRow[];
      /** What the change does, as preformatted text. */
      change: { label: string; text: string };
      /** The payload hash, drawn exactly as given. */
      hash: { label: string; value: string };
      /** The result of the last action, e.g. `Signed.` */
      note?: string | null;
      error?: string | null;
      /** Shown under the error, e.g. to the page that adds the missing key. */
      link?: BankLockViewLink;
      /** Absent means not offered. */
      sign?: BankLockViewAction;
      veto?: BankLockViewAction;
      /** Cancels the request: "Withdraw" for the one who asked, "Reject" for an approver. */
      withdraw?: BankLockViewAction;
    }
  | {
      kind: 'sign';
      message: string;
      /** The hash the security key will sign, drawn exactly as given. */
      hash: { label: string; value: string };
      confirmLabel: string;
      cancelLabel: string;
      /** The security key is being used: the confirm button spins, cancel is disabled, `busyMessage` shows. */
      busy?: boolean;
      busyMessage: string;
      onConfirm: () => void;
      onCancel: () => void;
    }
  | BankLockConfirmState
  | BankLockOriginState;

export type BankLockRequestViewProps = {
  state: BankLockRequestViewState;
  /** The visible heading; it also names the section. */
  title: string;
  /**
   * Only for the SDK's own pages, whose title is the heading. Leave it out in your app: it removes the heading, and the
   * title then only names the section.
   */
  framed?: boolean;
  testId?: string;
};

export type BankLockKeyRow = {
  id: string;
  name: string;
  /** Already formatted, e.g. `Last used Dec 3, 2026, 10:00 AM`. */
  detail: string;
};

export type BankLockKeysViewState =
  | BankLockLoadingState
  | BankLockFailedState
  | {
      kind: 'keys';
      /** Names the list for assistive technology. */
      label: string;
      /** Shown in place of the list when `keys` is empty. */
      emptyMessage: string;
      keys: readonly BankLockKeyRow[];
      removeLabel: string;
      /** The label of the optional name field. */
      nameLabel: string;
      addLabel: string;
      /** The result of the last action, e.g. `Key added.` */
      note?: string | null;
      /** The last action added a key: the name field is emptied. Until then it keeps its text. */
      added?: boolean;
      error?: string | null;
      /** Shown last, e.g. back to the held change. */
      link?: BankLockViewLink;
      /** Receives the name field's text as typed, untrimmed. */
      onAdd: (name: string) => void;
      /** Asks for confirmation: the caller shows the `confirm` state. */
      onRemove: (id: string) => void;
    }
  | BankLockConfirmState
  | BankLockOriginState;

export type BankLockKeysViewProps = {
  state: BankLockKeysViewState;
  /** The visible heading; it also names the section. */
  title: string;
  /**
   * Only for the SDK's own pages, whose title is the heading. Leave it out in your app: it removes the heading, and the
   * title then only names the section.
   */
  framed?: boolean;
  testId?: string;
};
