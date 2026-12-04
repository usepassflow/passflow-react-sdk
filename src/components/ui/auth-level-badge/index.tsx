import type { CSSProperties, FC } from 'react';
import { AUTH_LEVEL_MAX, type AuthLevelValue, authLevelFromAcr } from './auth-level';
import './auth-level-badge.css';

export {
  type AuthLevel,
  type AuthLevelName,
  type AuthLevelValue,
  authLevelFromAcr,
} from './auth-level';

export type AuthLevelBadgeSize = 'small' | 'large';

type AuthLevelBadgeCommonProps = {
  /** `small` sits inline beside a line of text; `large` heads a profile or security page. Default `small`. */
  size?: AuthLevelBadgeSize;
  /** Show the level's name beside the bars. Default `true`. Hidden, the badge keeps its accessible name. */
  showName?: boolean;
};

export type AuthLevelBadgeProps = AuthLevelBadgeCommonProps &
  (
    | {
        /** A level already known, for example from `useAuthLevel().value`. */
        level: AuthLevelValue;
        acr?: never;
      }
    | {
        /** The raw claim from a token; mapped with `authLevelFromAcr`. */
        acr: string | undefined;
        level?: never;
      }
  );

const ACCESSIBLE_NAME_PREFIX = 'Sign-in strength: ';

/** One bar per level above None; bar n is n / count of the tallest. */
const BARS = Array.from({ length: AUTH_LEVEL_MAX }, (_, index) => index + 1);

/**
 * The strength of a sign-in as ascending bars, the first N filled, with the level's name.
 *
 * The whole badge is one image named after the level; the bars and the visible name are
 * presentational inside it, so a screen reader hears the level once whether or not the name
 * is shown. It paints no background: it sits on the surface of whatever holds it.
 */
export const AuthLevelBadge: FC<AuthLevelBadgeProps> = ({ size = 'small', showName = true, ...props }) => {
  // A typed level goes through the same rule as a claim, so a number outside the scale cannot index past it.
  const level = props.level === undefined ? authLevelFromAcr(props.acr) : authLevelFromAcr(String(props.level));

  return (
    <span
      className={`passflow-auth-level-badge passflow-auth-level-badge--${size}`}
      role='img'
      aria-label={`${ACCESSIBLE_NAME_PREFIX}${level.name}`}
    >
      <span
        className='passflow-auth-level-badge__bars'
        style={{ '--passflow-auth-level-bar-count': AUTH_LEVEL_MAX } as CSSProperties}
      >
        {BARS.map((bar) => (
          <span
            key={bar}
            className='passflow-auth-level-badge__bar'
            data-filled={String(bar <= level.value)}
            style={{ '--passflow-auth-level-bar-step': bar } as CSSProperties}
          />
        ))}
      </span>
      {showName && <span className='passflow-auth-level-badge__name'>{level.name}</span>}
    </span>
  );
};
