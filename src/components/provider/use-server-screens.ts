import type { AppSettings, Passflow } from '@passflow/core';
import { useEffect, useState } from 'react';
import { refusesHostedSignIn, type ServerScreens, serverScreensOf } from '@/utils/server-screens';

const LATE_AFTER_MS = 10_000;

/**
 * Reads where the server has the app's sign-in screens, once for each app. Core shares that read with the hosted
 * sign-in. Settings that cannot be read count as those of an older server, which does not say. Core sets no time limit, so
 * `isLate` tells when the answer is overdue. It still counts when it comes.
 */
export const useServerScreens = (
  isOn: boolean,
  passflow: Passflow,
  appId: string | undefined,
  isDiscoveringAppId: boolean,
  isBff: boolean,
): { isKnown: boolean; isLate: boolean; screens?: ServerScreens; canStartSignIn: boolean } => {
  // Kept by app, not by instance: the provider replaces its instance when the app's scopes arrive.
  const [answer, setAnswer] = useState<{ appId: string; settings?: AppSettings }>();
  const [lateAppId, setLateAppId] = useState<string>();
  const isAnswered = answer !== undefined && answer.appId === appId;

  useEffect(() => {
    if (!isOn || !appId || isAnswered) return;
    let isCurrent = true;
    const keep = (settings?: AppSettings) => {
      if (isCurrent) setAnswer({ appId, settings });
    };
    passflow.getAppSettings().then(keep, () => keep());
    const timer = setTimeout(() => setLateAppId(appId), LATE_AFTER_MS);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [isOn, passflow, appId, isAnswered]);

  // With no app ID there is nothing to read.
  const isKnown = !isOn || isAnswered || (!appId && !isDiscoveringAppId);
  const isLate = !isKnown && appId !== undefined && lateAppId === appId;
  const settings = isOn && isAnswered ? answer.settings : undefined;
  return { isKnown, isLate, screens: serverScreensOf(settings), canStartSignIn: !refusesHostedSignIn(settings, isBff) };
};
