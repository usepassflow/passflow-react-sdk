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
import { freshSignInSearch } from '@/utils';
import { readRecoveryLink, withoutRecoveryLink } from '@/utils/recovery-link';
import { withSignInWhenSsoOnly } from '../sso-only';
import { type AccountRecoveryContext, getAccountRecoveryScreen } from './screen-state';

import '@/styles/index.css';

export type AccountRecoveryFormProps = {
  /** Default: this page's host name. */
  relyingPartyId?: string;
  signInPath?: string;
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
    if (!readRecoveryLink('', window.location.hash)) return;
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    announceUrlChange();
  }, [searchSource]);

  // A link opened on this page changes only the fragment: load the page again, so the link is read.
  useEffect(() => {
    const openLink = () => {
      const { hash } = window.location;
      if (readRecoveryLink(hash.split('?')[1] ?? '', hash)) window.location.reload();
    };
    window.addEventListener('hashchange', openLink);
    return () => window.removeEventListener('hashchange', openLink);
  }, []);

  return link;
};

/** Changes when another code is asked for, so a typed one is not kept for it. */
const codeStepOf = (phase: AccountRecoveryPhase): string =>
  phase.kind === 'second-factor-code' ? `${phase.factor.method} ${phase.sent?.challenge_id}` : phase.kind;

const AccountRecoveryScreen: FC<AccountRecoveryFormProps> = ({ relyingPartyId, signInPath = routes.signin.path }) => {
  const link = useRecoveryLink();
  const recovery = useAccountRecovery({ relyingPartyId, link });
  const { appSettings, passwordPolicy, isError, error } = useAppSettings();
  const antiBot = useAntiBot(appSettings);
  const chrome = useLoginChrome();
  const searchSource = useSearchSource();
  const { gate } = useContext(NavigationContext);
  const leaveStep = useLeaveStep(signInPath);
  const [field, setField] = useState<AccountRecoveryContext['field']>();
  const [picked, setPicked] = useState<AccountRecoveryContext['picked']>();
  const [typed, setTyped] = useState({ step: '', code: '' });

  if (isError) throw new Error(error);
  if (!appSettings) return null;

  const { phase } = recovery;
  const step = codeStepOf(phase);
  const linkCode = phase.kind === 'token' ? (phase.token ?? '') : '';

  const goToLogin = () => {
    recovery.cancel();
    // A session from before the recovery must not skip the form.
    gate?.signInAgain();
    leaveStep(freshSignInSearch(searchSource.read()));
  };

  const { title, subtitle, state } = getAccountRecoveryScreen(recovery, {
    appSettings,
    passwordPolicy,
    code: typed.step === step ? typed.code : linkCode,
    onCodeChange: (code) => setTyped({ step, code }),
    field,
    onField: setField,
    picked,
    onPick: setPicked,
    onLeave: goToLogin,
  });

  return (
    <LoginScreen
      chrome={{ ...chrome, title, subtitle }}
      state={state}
      antiBot={CHECKED_STEPS.includes(phase.kind) ? antiBot : undefined}
    />
  );
};

const Guarded = withSignInWhenSsoOnly(AccountRecoveryScreen);

export const AccountRecoveryForm = withHydration(Guarded);

export const AccountRecovery = withError(Guarded, ErrorComponent);
