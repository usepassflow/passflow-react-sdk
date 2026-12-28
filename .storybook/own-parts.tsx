import { forwardRef } from 'react';
import type { PassflowButtonProps, PassflowTextFieldProps, PassflowTheme } from '../src/context/theme-context';

/** A button and a text field as an app would write them, for a component shown inside a `theme`. */
const OwnButton = ({ variant, loading, disabled, children, ...props }: PassflowButtonProps) => (
  <button className={`storybook-own-button storybook-own-button--${variant}`} disabled={disabled || loading} {...props}>
    {children}
  </button>
);

const OwnTextField = forwardRef<HTMLInputElement, Omit<PassflowTextFieldProps, 'ref'>>(({ invalid, ...props }, ref) => (
  <input ref={ref} className='storybook-own-field' data-invalid={invalid} {...props} />
));

export const ownParts: PassflowTheme = { components: { Button: OwnButton, TextField: OwnTextField } };
