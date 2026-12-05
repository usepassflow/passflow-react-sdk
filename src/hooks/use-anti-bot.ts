import { type AppSettings, type Passflow, PassflowEvent, type PassflowSubscriber } from '@passflow/core';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { AntiBotCheckProps, AntiBotGetToken, AntiBotVendor } from '@/components/ui/anti-bot';
import { antiBotHostFor, type VendorCheck } from './anti-bot-host';
import { usePassflow } from './use-passflow';

/** The props for `AntiBotCheck`, or `undefined` when no human check is to be shown. */
export type UseAntiBotResult = AntiBotCheckProps | undefined;

type AntiBotAppSettings = Pick<AppSettings, 'bot_mode' | 'anti_bot'> | null | undefined;

// core sends no `AntiBotSolved` when a solve throws; the failed request's `Error` ends the status instead.
const SOLVING_EVENTS = [PassflowEvent.AntiBotSolving, PassflowEvent.AntiBotSolved, PassflowEvent.Error];

const noForcedCheck = () => undefined;

/**
 * The human check to render for this Passflow instance, as props for `AntiBotCheck`. The provider gives core the
 * function that answers token requests; this hook only says what to draw.
 *
 * - A check the server forced (a 403 that named a vendor with no widget on screen) wins over the app's own.
 * - A `human_only` app's own Turnstile, hCaptcha or reCAPTCHA: the widget, whose token source `onReady` hands over.
 * - The built-in check, on a `human_only` app or whenever core solves one for a forced check: its status.
 * - Otherwise `undefined`.
 */
export const useAntiBotFor = (passflow: Passflow, settings: AntiBotAppSettings): UseAntiBotResult => {
  const host = antiBotHostFor(passflow);
  const forced = useSyncExternalStore(host.subscribe, host.forced, noForcedCheck);

  const humanOnly = Boolean(settings) && (settings?.bot_mode ?? 'bot_friendly') === 'human_only';
  const ownProvider = settings?.anti_bot?.provider ?? 'builtin';
  const ownSiteKey = settings?.anti_bot?.site_key;
  const ownBuiltin = humanOnly && ownProvider === 'builtin';
  // A vendor without a site key renders nothing: core's provider error then surfaces on submit.
  const ownVendor: AntiBotVendor | undefined = humanOnly && ownProvider !== 'builtin' && ownSiteKey ? ownProvider : undefined;

  const provider = forced?.provider ?? ownVendor;
  const siteKey = forced ? forced.siteKey : ownSiteKey;

  const [solving, setSolving] = useState(false);

  useEffect(() => {
    const subscriber: PassflowSubscriber = {
      onAuthChange: (event, payload) => {
        if (event !== PassflowEvent.AntiBotSolving) setSolving(false);
        // core fires the pair for vendor tokens too; only the built-in solve has a status to show.
        else if ((payload as { provider?: string } | undefined)?.provider === 'builtin') setSolving(true);
      },
    };
    passflow.subscribe(subscriber, SOLVING_EVENTS);
    return () => {
      passflow.unsubscribe(subscriber, SOLVING_EVENTS);
      setSolving(false);
    };
  }, [passflow]);

  const registered = useRef<{ check: VendorCheck; getToken: AntiBotGetToken } | undefined>(undefined);
  const onReady = useCallback(
    (getToken: AntiBotGetToken | undefined) => {
      const previous = registered.current;
      registered.current = undefined;
      if (previous) host.unregister(previous.check, previous.getToken);
      if (!getToken || !provider || !siteKey) return;
      const check = { provider, siteKey };
      registered.current = { check, getToken };
      host.register(check, getToken);
    },
    [host, provider, siteKey],
  );

  return useMemo<UseAntiBotResult>(() => {
    if (provider && siteKey) return { provider, siteKey, onReady };
    if (ownBuiltin || solving) return { provider: 'builtin', solving };
    return undefined;
  }, [provider, siteKey, onReady, ownBuiltin, solving]);
};

/**
 * The human check a sign-in screen renders, as props for `AntiBotCheck`: the app's own check, or one the server forced.
 *
 * Takes the settings the screen already holds, so it adds no settings read of its own: the app's settings, or the
 * bot mode and check the device page's info names.
 */
export const useAntiBot = (appSettings: AntiBotAppSettings): UseAntiBotResult => useAntiBotFor(usePassflow(), appSettings);
