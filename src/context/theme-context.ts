import {
  type AriaAttributes,
  createContext,
  type FC,
  type InputHTMLAttributes,
  type MouseEventHandler,
  type ReactNode,
  type RefAttributes,
} from 'react';

// Not `ComponentType`: with the React 18 types, its `propTypes` refuse a component made with `forwardRef`.
type Part<Props> = (props: Props) => ReturnType<FC>;

/** What a button of the app gets in place of ours. */
export type PassflowButtonProps = {
  type: 'button' | 'submit' | 'reset';
  /** `primary` is the main action of a screen, `link` an action inside running text. */
  variant: 'primary' | 'secondary' | 'link';
  children: ReactNode;
  disabled: boolean;
  /** The action this button started is running. Show it: a press does nothing until it ends. */
  loading: boolean;
  onClick?: MouseEventHandler<HTMLButtonElement>;
} & AriaAttributes;

/** What a text field of the app gets in place of ours. It must pass `ref` to its `<input>`: the forms focus and read it. */
export type PassflowTextFieldProps = InputHTMLAttributes<HTMLInputElement> &
  RefAttributes<HTMLInputElement> & {
    id: string;
    /** What was typed was refused. */
    invalid: boolean;
  };

/** The look of our screens and components. What is not set comes from the admin panel, else it is our default. */
export type PassflowTheme = {
  /** CSS colours, the same in the light and the dark mode. */
  colors?: Partial<
    Record<
      | 'primary'
      | 'text'
      | 'secondaryText'
      | 'background'
      | 'card'
      | 'inputBackground'
      | 'inputBorder'
      | 'buttonText'
      | 'divider',
      string
    >
  >;
  /** The corners of buttons, fields and panels, as a CSS length. */
  radius?: string;
  /**
   * Components of the app in place of ours. Define them outside a render, or a field loses what was typed. The buttons
   * of a provider, of a list and with only an icon stay ours, and so do password, phone, code and select fields.
   */
  components?: { Button?: Part<PassflowButtonProps>; TextField?: Part<PassflowTextFieldProps> };
};

/** The `theme` prop of the provider. */
export const ThemeContext = createContext<PassflowTheme | undefined>(undefined);
