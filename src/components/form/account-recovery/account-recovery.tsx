import { type FC, useContext, useEffect, useLayoutEffect, useState } from 'react';
import { ErrorComponent } from '@/components/error';
import { announceUrlChange } from '@/components/flow/passflow/flow-router';
import { LoginScreen } from '@/components/ui';
import { NavigationContext, routes, useSearchSource } from '@/context';
import { withError } from '@/hocs';
import { withHydration } from '@/hocs/with-hydration';
import { type AccountRecoveryPhase, useAccountRecovery } from '@/hooks/use-account-recovery';
import { useAntiBot } from '@/hooks/use-anti-bot';
import { useAppSettings } from '@/hooks/use-app-settings';
import { useLeaveStep } from '@/hooks/use-leave-step';
import { useLoginChrome } from '@/hooks/use-login-chrome';
import { freshSignInSearch, readParentChallengeIdFromURL, withPromptLogin } from '@/utils';
import { pageWithoutRecoveryLink, readRecoveryLink, withoutRecoveryLink } from '@/utils/recovery-link';
import { withSignInWhenSsoOnly } from '../sso-only';
import { type AccountRecoveryContext, getAccountRecoveryScreen, withKnownFactors } from './screen-state';

import '@/styles/index.css';

export type AccountRecoveryFormProps = {
  /** Default: this page's host name. */
  relyingPartyId?: string;
  signInPath?: string;
};

type FlowProps = AccountRecoveryFormProps & {
  /**
   * The login form of this page, when the one at `signInPath` may not accept a passkey made here. Then a passkey is
   * offered only where no password can be set, and the login after it is here.
   */
  passkeySignInPath?: string;
};

/** The steps with a request that the anti-bot check covers. */
const CHECKED_STEPS: AccountRecoveryPhase['kind'][] = ['who', 'how', 'email-code', 'admin-only'];

/** The administrator's link, read on the first render and then taken out of the address. */
const useRecoveryLink = () => {
  const searchSource = useSearchSource();
  const [link] = useState(() => readRecoveryLink(searchSource.read(), window.location.hash));

  useLayoutEffect(() => {
    const search = searchSource.read();
    const rest = withoutRecoveryLink(search);
    if (rest !== search) searchSource.write(rest, { replace: true });
    // Where the forms do not read it: a fragment, or the hash route of the app's own router.
    const page = window.location.pathname + window.location.search + window.location.hash;
    const kept = pageWithoutRecoveryLink(page);
    if (kept === page) return;
    window.history.replaceState(window.history.state, '', kept);
    announceUrlChange();
  }, [searchSource]);

  // A link opened on this page changes only the fragment: load the page again, so the link is read.
  useEffect(() => {
    const openLink = () => {
      if (readRecoveryLink('', window.location.hash)) window.location.reload();
    };
    window.addEventListener('hashchange', openLink);
    return () => window.removeEventListener('hashchange', openLink);
  }, []);

  return link;
};

/** Changes when another code is asked for, and when a step is left. */
const codeStepOf = (phase: AccountRecoveryPhase): string =>
  phase.kind === 'second-factor-code' ? `${phase.factor.method} ${phase.sent?.challenge_id}` : phase.kind;

const AccountRecoveryScreen: FC<FlowProps> = ({ relyingPartyId, signInPath = routes.signin.path, passkeySignInPath }) => {
  const link = useRecoveryLink();
  const recovery = useAccountRecovery({ relyingPartyId, link });
  const { appSettings, passwordPolicy, isError, error } = useAppSettings();
  const antiBot = useAntiBot(appSettings);
  const chrome = useLoginChrome();
  const searchSource = useSearchSource();
  const { gate } = useContext(NavigationContext);
  const [field, setField] = useState<AccountRecoveryContext['field']>();
  const [picked, setPicked] = useState<AccountRecoveryContext['picked']>();
  const [typed, setTyped] = useState({ step: '', code: '' });

  const phase = withKnownFactors(recovery.phase);
  const addedPasskey = phase.kind === 'done' && phase.result.set_up === 'passkey';
  const leaveStep = useLeaveStep(addedPasskey && passkeySignInPath ? passkeySignInPath : signInPath);

  // A typed code is forgotten with its step. The token of the link is back each time its step opens.
  const step = codeStepOf(phase);
  if (typed.step !== step) setTyped({ step, code: phase.kind === 'token' ? (phase.token ?? '') : '' });

  if (isError) throw new Error(error);
  if (!appSettings) return null;

  const goToLogin = () => {
    recovery.cancel();
    // A session from before the recovery must not skip the form.
    gate?.signInAgain();
    const search = freshSignInSearch(searchSource.read());
    // Nor may a live session finish the open request, when the form is a new page load.
    leaveStep(readParentChallengeIdFromURL() ? withPromptLogin(search) : search);
  };

  const { title, subtitle, state } = getAccountRecoveryScreen(
    { ...recovery, phase },
    {
      appSettings,
      passwordPolicy,
      code: typed.code,
      onCodeChange: (code) => setTyped({ step, code }),
      field,
      onField: setField,
      picked,
      onPick: setPicked,
      onLeave: goToLogin,
      isPasskeyForThisPageOnly: passkeySignInPath !== undefined,
    },
  );

  return (
    <LoginScreen
      chrome={{ ...chrome, title, subtitle }}
      state={state}
      antiBot={CHECKED_STEPS.includes(phase.kind) ? antiBot : undefined}
    />
  );
};

const Guarded = withSignInWhenSsoOnly(AccountRecoveryScreen);

export const AccountRecoveryForm: FC<AccountRecoveryFormProps> = withHydration(Guarded);

/** The page in our own flow. */
export const FlowAccountRecovery = withError(Guarded, ErrorComponent);

export const AccountRecovery: FC<AccountRecoveryFormProps> = FlowAccountRecovery;
