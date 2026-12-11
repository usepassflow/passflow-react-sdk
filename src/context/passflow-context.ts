import type { AppSettings, Passflow, PassflowPasswordPolicySettings } from '@passflow/core';
import { createContext, type Dispatch } from 'react';
import { handOffScopesUpdate } from '@/utils/hand-off';

/**
 * What the app that sent the user to the hosted login asked for. `scopes` decide what goes back to it (`openid` gives
 * an ID token, `offline` or `offline_access` a refresh token); unset, they are filled from the app's configuration.
 * `state` is echoed back to the app.
 */
export type HandOff = { scopes?: string[]; state?: string };

export type PassflowState = {
  appSettings: AppSettings | null;
  passwordPolicy: PassflowPasswordPolicySettings | null;
  url?: string;
  appId?: string;
  scopes?: string[];
  createTenantForNewUser?: boolean;
  parseQueryParams?: boolean;
  isDiscoveringAppId?: boolean;
  /** The app's settings are being read. Shared, so every consumer sees the same load whichever one started it. */
  isLoadingSettings?: boolean;
  hasSettingsError?: boolean;
  /** Why the settings read failed, written with `hasSettingsError`. */
  settingsErrorMessage?: string;
  handOff?: HandOff;
};

export type PassflowAction =
  /** Merged into the state: a dispatch carries only the fields it changes. */
  | { type: 'SET_PASSFLOW_STATE'; payload: Partial<PassflowState> }
  /** Scopes found in the app's configuration, applied under a hand-off against the current state. */
  | { type: 'SET_FOUND_SCOPES'; found: string[] | undefined }
  /** Applies `action` only while `appId` is still the current app: a settings read answers for the app it started for. */
  | { type: 'FOR_APP'; appId: string | undefined; action: PassflowAction };

/**
 * Where an OIDC parent's sign-in stands: `none` without a parent; `deciding` while its silent session exchange runs;
 * `sign-in-form` once the exchange fell back to the sign-in form and the parent's metadata allows prompting the user;
 * `form-only` when the form shows but the metadata is unknown or asks for `prompt=none`, so nothing opens by itself.
 */
export type OIDCParentState = 'none' | 'deciding' | 'sign-in-form' | 'form-only';

export type PassflowContextType = {
  state: PassflowState;
  dispatch: Dispatch<PassflowAction>;
  passflow: Passflow;
  /** `false` keeps the redirect for every Google click: the page's origin is not one the Google client allows. */
  googleNative?: boolean;
  /**
   * The page loaded as a landing (a second-factor token, tokens or a `?code=` in its URL), read before core cleaned
   * the URL. Fixed for the provider's life.
   */
  landed?: boolean;
  oidcParent?: OIDCParentState;
};

export const initialState: PassflowState = {
  appSettings: null,
  passwordPolicy: null,
  url: undefined,
  appId: undefined,
  scopes: undefined,
  createTenantForNewUser: undefined,
  parseQueryParams: true,
  isDiscoveringAppId: false,
  isLoadingSettings: false,
  hasSettingsError: false,
  settingsErrorMessage: '',
  handOff: undefined,
};

export const PassflowContext = createContext<PassflowContextType | undefined>(undefined);

export const passflowReducer = (state: PassflowState, action: PassflowAction): PassflowState => {
  switch (action.type) {
    case 'SET_PASSFLOW_STATE':
      return { ...state, ...action.payload };
    case 'SET_FOUND_SCOPES': {
      const update = handOffScopesUpdate(state, action.found);
      return Object.keys(update).length ? { ...state, ...update } : state;
    }
    case 'FOR_APP':
      return action.appId === state.appId ? passflowReducer(state, action.action) : state;
    default:
      return state;
  }
};
