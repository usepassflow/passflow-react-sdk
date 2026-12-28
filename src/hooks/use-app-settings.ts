import type { AppSettings, LoginWebAppStyle, LoginWebAppTheme, PassflowPasswordPolicySettings } from '@passflow/core';
import { type Dispatch, useContext } from 'react';
import { initialState, type PassflowAction, PassflowContext, type PassflowState, ThemeContext } from '@/context';
import { setupErrorMessageFrom } from '@/utils/auth-error';
import { withScope } from '@/utils/hand-off';
import { applyLoginThemeStyles, type CompatibleLoginWebAppStyle, withTheme } from '@/utils/login-theme';
import { useIsomorphicLayoutEffect } from './use-isomorphic-layout-effect';

export type UseAppSettingsProps = () => {
  appSettings: AppSettings | null;
  passwordPolicy: PassflowPasswordPolicySettings | null;
  isLoading: boolean;
  isError: boolean;
  error: string;
  reset: () => void;
  currentTheme: string;
  currentStyles: LoginWebAppStyle | null;
  /**
   * The sign-in scopes: the app's own, else the server's. `undefined` when neither sets any; core then uses its
   * instance's scopes (its `DEFAULT_SCOPES` unless the app configured others).
   */
  scopes?: string[];
  createTenantForNewUser: boolean;
  loginAppTheme?: LoginWebAppTheme;
};

const hasPasswordStrategy = (strategies: AppSettings['auth_strategies']): boolean => {
  return strategies?.some((strategy) => strategy.type === 'internal' && strategy.strategy?.challenge === 'password') ?? false;
};

/**
 * The settings read in flight for each provider (by its dispatch), and the app it is for: several components on one
 * page read one app's settings once.
 */
const fetchingFor = new WeakMap<Dispatch<PassflowAction>, { appId: string | undefined }>();

/**
 * Reads the app's settings into the provider's state once, for every component that needs them. The load status and
 * error live in the provider's state too, so every caller reports the same load. Outside a provider it does nothing.
 */
export const useLoadAppSettings = () => {
  const context = useContext(PassflowContext);
  const passflow = context?.passflow;
  const state = context?.state ?? initialState;
  const dispatch = context?.dispatch;

  useIsomorphicLayoutEffect(() => {
    if (!passflow || !dispatch) return;
    // The provider is still looking for the app id: settings read now would be the empty default.
    if (state.isDiscoveringAppId) return;
    const inFlight = fetchingFor.get(dispatch);
    if (state.appSettings || state.hasSettingsError || (inFlight && inFlight.appId === state.appId)) return;

    const read = { appId: state.appId };
    // Each answer is applied only while the app it was read for is still the current one.
    const forApp = (action: PassflowAction): void => dispatch({ type: 'FOR_APP', appId: read.appId, action });

    const fetchAllSettings = async (): Promise<void> => {
      fetchingFor.set(dispatch, read);
      dispatch({ type: 'SET_PASSFLOW_STATE', payload: { isLoadingSettings: true } });
      try {
        // `state` is this effect's snapshot: scopes this run's own discovery wrote are not in it.
        let discoveredOwnScopes = false;
        // If appId is not provided, try to discover it from /settings endpoint
        if (!passflow.appId) {
          dispatch({ type: 'SET_PASSFLOW_STATE', payload: { isDiscoveringAppId: true } });
          const discovered: Partial<PassflowState> = { isDiscoveringAppId: false };

          try {
            // Try relative path first (works with dev server proxy and same-origin production)
            // Then fall back to absolute URL if configured
            const urlsToTry = ['/settings'];
            if (passflow.url) {
              urlsToTry.push(`${passflow.url}/settings`);
            }

            let response: Response | null = null;
            for (const url of urlsToTry) {
              try {
                const r = await fetch(url);
                if (r.ok) {
                  response = r;
                  break;
                }
              } catch {}
            }

            if (response) {
              const settings = await response.json();

              // Support both response formats:
              // Production: { login_app: { app_id: "...", ... } }
              // Dev: { appId: "..." }
              const discoveredAppId = settings.login_app?.app_id || settings.appId;

              if (discoveredAppId) {
                passflow.setAppId(discoveredAppId);
                discovered.appId = discoveredAppId;
                read.appId = discoveredAppId;

                // The first non-empty list: an empty nested list does not hide a filled flat one.
                const discoveredScopes = [settings.login_app?.scopes, settings.scopes].find((list) => list?.length);
                if (state.handOff) dispatch({ type: 'SET_FOUND_SCOPES', found: discoveredScopes });
                else if (!state.scopes && discoveredScopes?.length) {
                  discovered.scopes = discoveredScopes;
                  discoveredOwnScopes = true;
                }

                const createTenant = settings.login_app?.create_tenant_for_new_user ?? settings.createTenantForNewUser;
                if (state.createTenantForNewUser === undefined && createTenant !== undefined) {
                  discovered.createTenantForNewUser = createTenant;
                }
              }
            }
          } catch (discoveryError) {
            console.warn('Failed to discover appId from /settings:', discoveryError);
            // Continue with the flow - we'll handle missing appId later
          }

          dispatch({ type: 'SET_PASSFLOW_STATE', payload: discovered });
        }

        // Discovery has finished. With no app id this is the bare default sign-in form, on empty settings.
        let appSettings = {} as AppSettings;
        if (passflow.appId) {
          appSettings = await passflow.getAppSettings();
        }

        // Each dispatch carries only what it changes, so nothing written meanwhile is overwritten.
        const finalStateUpdates: Partial<PassflowState> = { appSettings, isLoadingSettings: false };

        // Under a hand-off the reducer applies the found scopes to the current state: a value discovery wrote while
        // this request was open stays.
        const defaultScopes = appSettings.defaults?.scopes;
        if (state.handOff) forApp({ type: 'SET_FOUND_SCOPES', found: defaultScopes });
        else if (!state.scopes && !discoveredOwnScopes && defaultScopes?.length) {
          // A code exchange returns only what was asked for: the ID token needs `openid`, the refresh token `offline`.
          finalStateUpdates.scopes = appSettings.pkce_enabled
            ? withScope(withScope(defaultScopes, 'openid'), 'offline')
            : defaultScopes;
        }
        const defaultCreateTenant = appSettings.defaults?.create_tenant_for_new_user;
        if (state.createTenantForNewUser === undefined && defaultCreateTenant !== undefined) {
          finalStateUpdates.createTenantForNewUser = defaultCreateTenant;
        }

        let passwordPolicy = null;
        if (appSettings.auth_strategies && hasPasswordStrategy(appSettings.auth_strategies)) {
          passwordPolicy = await passflow.getPasswordPolicySettings();
        }
        finalStateUpdates.passwordPolicy = passwordPolicy;

        forApp({ type: 'SET_PASSFLOW_STATE', payload: finalStateUpdates });
      } catch (e) {
        // The error flag also stops an endless retry loop.
        forApp({
          type: 'SET_PASSFLOW_STATE',
          payload: {
            isLoadingSettings: false,
            hasSettingsError: true,
            settingsErrorMessage: setupErrorMessageFrom(e) ?? (e as Error).message,
          },
        });
      } finally {
        if (fetchingFor.get(dispatch) === read) fetchingFor.delete(dispatch);
      }
    };
    void fetchAllSettings();
  }, [dispatch, state.appId, state.appSettings, state.hasSettingsError, state.isDiscoveringAppId, passflow]);

  const reset = () => {
    // Clearing the error flag allows another read.
    dispatch?.({ type: 'SET_PASSFLOW_STATE', payload: { hasSettingsError: false, settingsErrorMessage: '' } });
  };

  return {
    isLoading: state.isLoadingSettings ?? false,
    isError: state.hasSettingsError ?? false,
    errorMessage: state.settingsErrorMessage ?? '',
    reset,
  };
};

export const useAppSettings: UseAppSettingsProps = () => {
  const context = useContext(PassflowContext);
  const theme = useContext(ThemeContext);
  const { isLoading, isError, errorMessage, reset } = useLoadAppSettings();

  if (!context) {
    throw new Error('useAppSetting must be used within an PassflowProvider');
  }

  const { state } = context;

  // `custom_css` is not written here: each screen passes `currentStyles.custom_css`
  // to its shell, which renders it inline.
  const applyThemeStyles = (style: CompatibleLoginWebAppStyle) => {
    applyLoginThemeStyles(document.documentElement, style, currentTheme === 'dark' ? 'dark' : 'light');
  };

  const getCurrentTheme = () => {
    const theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

    if (state.appSettings?.login_app_theme?.color_scheme === 'system') return theme;

    return state.appSettings?.login_app_theme?.color_scheme ?? theme;
  };

  const currentTheme = getCurrentTheme();

  const selectedStyle = state.appSettings?.login_app_theme
    ? currentTheme === 'dark'
      ? state.appSettings?.login_app_theme.dark_style
      : state.appSettings?.login_app_theme.light_style
    : null;

  if (selectedStyle) {
    applyThemeStyles(withTheme(selectedStyle, theme));
  }

  return {
    appSettings: state.appSettings,
    scopes: state.scopes,
    createTenantForNewUser: state.createTenantForNewUser ?? false,
    loginAppTheme: state.appSettings?.login_app_theme,
    passwordPolicy: state.passwordPolicy,
    currentStyles: selectedStyle,
    currentTheme: currentTheme,
    isLoading,
    isError,
    error: errorMessage,
    reset,
  } as const;
};
