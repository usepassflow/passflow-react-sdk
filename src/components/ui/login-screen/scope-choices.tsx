import { type FC, useId } from 'react';
import { Switch } from '../switch';
import type { LoginClaim, LoginConsentScope, LoginScopeChoicesProps } from './types';

/**
 * The claims under one scope. The list has no accessible name of its own: a name would replace its items in the
 * switch's description.
 */
export const LoginClaimList: FC<{ id: string; scope: string; claims: LoginClaim[] }> = ({ id, scope, claims }) => (
  <ul id={id} className='passflow-consent-claims' data-testid={`consent-claims-${scope}`}>
    {claims.map(({ entry, label }) => (
      <li key={entry} className='passflow-consent-claim'>
        {label}
      </li>
    ))}
  </ul>
);

/**
 * One scope row: a plain line when required, otherwise a row-layout Switch whose track shares one column with every
 * other track. Its claims are listed under it while it is on (granted or required); a switched-off scope hides them.
 * A claim never has a switch of its own.
 */
export const LoginScopeLine: FC<{ item: LoginConsentScope; disabled: boolean; onToggleScope: (scope: string) => void }> = ({
  item,
  disabled,
  onToggleScope,
}) => {
  const id = useId();
  const listId = `${id}-claims`;
  const list =
    (item.required || item.granted) && item.claims?.length ? (
      <LoginClaimList id={listId} scope={item.scope} claims={item.claims} />
    ) : null;

  if (item.required) {
    return (
      <div className='passflow-consent-scope-text'>
        <span className='passflow-consent-scope-label'>{item.label}</span>
        {item.description ? <span className='passflow-consent-scope-description'>{item.description}</span> : null}
        {list}
      </div>
    );
  }

  return (
    <div className='passflow-consent-scope-line'>
      <Switch
        id={id}
        layout='row'
        label={item.label}
        description={item.description}
        checked={item.granted}
        disabled={disabled}
        describedBy={list ? listId : undefined}
        onChange={() => onToggleScope(item.scope)}
      />
      {list}
    </div>
  );
};

/** "This service will receive": the claims released whatever the switches say. Renders nothing when empty. */
export const LoginClaimReceives: FC<{ claims: LoginClaim[] }> = ({ claims }) => {
  const headingId = useId();
  if (!claims.length) return null;

  return (
    <div className='passflow-consent-scopes'>
      <div className='passflow-consent-scope passflow-consent-receives' data-testid='consent-receives'>
        <h2 id={headingId} className='passflow-consent-receives-heading'>
          This service will receive
        </h2>
        <ul className='passflow-consent-claims' aria-labelledby={headingId}>
          {claims.map(({ entry, label }) => (
            <li key={entry} className='passflow-consent-claim'>
              {label}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};

/**
 * Why the approving buttons are disabled. The screen that owns those buttons owns the id and describes them by it.
 * Keep it rendered and switch `shown`: a screen reader announces only a text that arrives in a region already there.
 */
export const LoginNoScopeHint: FC<{ id: string; shown: boolean }> = ({ id, shown }) => (
  <p id={id} className='passflow-login-screen-hint' role='status' data-testid='scope-none-hint'>
    {shown ? 'Turn on at least one permission to continue.' : null}
  </p>
);

/**
 * The device screens' scopes: the "Access it will get" label, one switch row per scope with its claims, the claims
 * released whatever the switches say, and the hint, empty until no scope is on. With `scopes: []` only the receives list
 * renders.
 */
export const LoginScopeChoices: FC<LoginScopeChoicesProps> = ({
  scopes,
  receives,
  noScopeOn = false,
  noScopeHintId,
  disabled = false,
  onToggleScope,
}) => {
  const labelId = useId();
  const fallbackHintId = useId();

  return (
    <div className='passflow-consent-resources' data-testid='access-scopes'>
      {scopes.length ? (
        <>
          <p id={labelId} className='passflow-login-screen-text'>
            Access it will get
          </p>
          <div className='passflow-consent-scopes'>
            <ul className='passflow-consent-scope passflow-consent-scope-rows' aria-labelledby={labelId}>
              {scopes.map((item) => (
                <li key={item.scope} className='passflow-consent-resource-scope' data-testid={`access-scope-${item.scope}`}>
                  <LoginScopeLine item={item} disabled={disabled} onToggleScope={onToggleScope} />
                </li>
              ))}
            </ul>
          </div>
        </>
      ) : null}
      <LoginClaimReceives claims={receives ?? []} />
      <LoginNoScopeHint id={noScopeHintId ?? fallbackHintId} shown={noScopeOn} />
    </div>
  );
};
