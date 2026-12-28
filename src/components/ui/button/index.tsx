/* eslint-disable react/button-has-type */
/* eslint-disable react/jsx-props-no-spreading */
import {
  type ButtonHTMLAttributes,
  type CSSProperties,
  type FC,
  type JSX,
  type MouseEvent,
  type PropsWithChildren,
  useContext,
  useEffect,
  useState,
} from 'react';
import { type PassflowButtonProps, ThemeContext } from '@/context/theme-context';
import { cn } from '@/utils';
import '@/styles/index.css';

type RippleProps = {
  size: number;
  x: number;
  y: number;
};

export const Ripple: FC<RippleProps> = ({ size, x, y }) => {
  const style: CSSProperties = {
    width: size,
    height: size,
    left: x,
    top: y,
  };

  return <span className='passflow-ripple passflow-ripple-effect' style={style} />;
};

type TButton = PropsWithChildren &
  ButtonHTMLAttributes<HTMLButtonElement> & {
    size: 'small' | 'medium' | 'big';
    /**
     * `link` is an action set in running text: no box, link colour, no ripple. `danger` is `warning` under the name an
     * app's own button gets, so that one can pass it on to this button.
     */
    variant: 'primary' | 'secondary' | 'outlined' | 'warning' | 'danger' | 'clean' | 'provider' | 'dark' | 'option' | 'link';
    type: 'button' | 'submit' | 'reset';
    withIcon?: boolean;
    asIcon?: boolean;
    className?: string;
    withRipple?: boolean;
    /**
     * The `option` variant's second line — the hint under the label. Rendered
     * only by that variant, which owns the two-line geometry. It is part of the
     * button's accessible name ("label hint"), because it is visible text.
     */
    description?: string;
    /**
     * Toggle state for the `option` variant: mirrored to `aria-pressed` and
     * styled by the variant itself, so no call site has to describe what
     * "selected" looks like.
     */
    pressed?: boolean;
    /**
     * The action this button started is in flight: a spinner leads the label, and
     * the button looks disabled and ignores presses. It is `aria-disabled`, not
     * natively disabled, so it keeps focus.
     */
    loading?: boolean;
  };

/** The looks an app's own button draws. The others are parts of a layout of ours. */
const REPLACED_BY: Partial<Record<TButton['variant'], PassflowButtonProps['variant']>> = {
  primary: 'primary',
  secondary: 'secondary',
  outlined: 'secondary',
  dark: 'secondary',
  warning: 'danger',
  danger: 'danger',
  link: 'link',
};

export const Button: FC<TButton> = ({
  size,
  variant,
  type,
  onClick,
  withIcon = false,
  asIcon = false,
  className = '',
  children,
  withRipple = true,
  description,
  pressed,
  loading = false,
  ...rest
}) => {
  const [ripples, setRipples] = useState<JSX.Element[]>();
  const OwnButton = useContext(ThemeContext)?.components?.Button;
  const ownVariant = asIcon ? undefined : REPLACED_BY[variant];

  const styles = {
    'passflow-button passflow-button--big': size === 'big',
    'passflow-button passflow-button--medium': size === 'medium',
    'passflow-button passflow-button--small': size === 'small',
    'passflow-button--primary': variant === 'primary',
    'passflow-button--secondary': variant === 'secondary',
    'passflow-button--outlined': variant === 'outlined',
    'passflow-button--warning': variant === 'warning' || variant === 'danger',
    'passflow-button--clean': variant === 'clean',
    'passflow-button--provider': variant === 'provider',
    'passflow-button--dark': variant === 'dark',
    'passflow-button--option': variant === 'option',
    'passflow-button--link': variant === 'link',
    'passflow-button--with-icon': withIcon,
    'passflow-button--as-icon': asIcon,
    'passflow-button--loading': loading,
  };

  // `aria-disabled` is the focusable disabled state: the button keeps focus (so a
  // control that locks itself after a press, like a resend countdown, does not drop
  // the keyboard user), looks disabled, and ignores presses.
  const ariaDisabled = rest['aria-disabled'] === true || rest['aria-disabled'] === 'true';

  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (ariaDisabled || loading) {
      e.preventDefault();
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const rippleSize = Math.max(rect.width, rect.height);
    const x = e.clientX - rect.left - rippleSize / 2;
    const y = e.clientY - rect.top - rippleSize / 2;

    const newRipple = <Ripple key={Date.now()} size={rippleSize} x={x} y={y} />;

    setRipples((prev) => (prev ? [...prev, newRipple] : [newRipple]));

    onClick?.(e);
  };

  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (ripples) {
      timer = setTimeout(() => {
        setRipples(undefined);
      }, 1000);
    }
    return () => clearTimeout(timer);
  }, [ripples]);

  if (OwnButton && ownVariant) {
    const press = (e: MouseEvent<HTMLButtonElement>) => {
      if (ariaDisabled || loading) e.preventDefault();
      else onClick?.(e);
    };
    return (
      // No theme inside: the app's button may be built from this one.
      <ThemeContext.Provider value={undefined}>
        <OwnButton
          {...rest}
          type={type}
          variant={ownVariant}
          disabled={rest.disabled ?? false}
          loading={loading}
          onClick={press}
        >
          {children}
        </OwnButton>
      </ThemeContext.Provider>
    );
  }

  return (
    <button
      className={cn(styles, className)}
      type={type}
      aria-pressed={pressed}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
      onClick={handleClick}
      {...rest}
    >
      {loading ? <span className='passflow-button__spinner' aria-hidden='true' /> : null}
      {variant === 'option' ? (
        // WCAG 2.5.3 (Label in Name): the button is named from its content, so
        // both visible lines are in the name ("label hint") and a voice user can
        // say what they see. The space keeps the two lines separate words in
        // that name; the column flex layout does not render it.
        <>
          <span className='passflow-button__option-label'>{children}</span>
          {description ? (
            <>
              {' '}
              <span className='passflow-button__option-hint'>{description}</span>
            </>
          ) : null}
        </>
      ) : (
        children
      )}
      {withRipple && variant !== 'link' && (
        <div aria-hidden className='passflow-ripple-container'>
          {ripples}
        </div>
      )}
    </button>
  );
};
