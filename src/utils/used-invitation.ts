const INVITE_TOKEN = /([?&])invite_token=[^&#]*&?/;

/** For the state of a new history entry: how many entries right before it hold the invitation. */
export const invitedEntriesBehind = (): number =>
  INVITE_TOKEN.test(window.location.href) ? (window.history.state?.passflowInvited ?? 0) + 1 : 0;

const dropToken = () => {
  const url = window.location.href.replace(INVITE_TOKEN, '$1').replace(/[?&](?=#|$)/, '');
  window.history.replaceState(window.history.state, '', url);
};

/**
 * Takes a used invitation out of the history before the page leaves, so Back does not open it again: goes back to the
 * first entry that holds it and drops the token there. The next address takes the place of the entries after it.
 * `replaces`: that address replaces the current entry instead of adding one, so an entry is added for it here.
 * Undefined when there is nothing to wait for.
 */
export const forgetUsedInvitation = (replaces: boolean): Promise<void> | undefined => {
  if (!INVITE_TOKEN.test(window.location.href)) return undefined;
  const behind: number = window.history.state?.passflowInvited ?? 0;
  if (!behind) {
    dropToken();
    return undefined;
  }
  return new Promise((resolve) => {
    const onBack = (event: PopStateEvent) => {
      clearTimeout(limit);
      // The routers do not hear of it: the last screen stays until the page leaves.
      event.stopImmediatePropagation();
      dropToken();
      if (replaces) window.history.pushState(window.history.state, '', window.location.href);
      resolve();
    };
    // The sign-in succeeded, so the page leaves also when the browser does not go back.
    const limit = setTimeout(() => {
      window.removeEventListener('popstate', onBack, true);
      dropToken();
      resolve();
    }, 1000);
    window.addEventListener('popstate', onBack, { capture: true, once: true });
    window.history.go(-behind);
  });
};
