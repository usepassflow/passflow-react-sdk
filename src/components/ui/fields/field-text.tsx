/* eslint-disable react/jsx-props-no-spreading */
import { forwardRef, type InputHTMLAttributes, useContext } from 'react';
import '@/styles/index.css';
import { ThemeContext } from '@/context/theme-context';
import { cn } from '@/utils';

type TFieldText = InputHTMLAttributes<HTMLInputElement> & {
  id: string;
  isError?: boolean;
  className?: string;
  disabled?: boolean;
};

export const FieldText = forwardRef<HTMLInputElement, TFieldText>(
  ({ id, isError = false, className = '', disabled = false, ...rest }, ref) => {
    const OwnField = useContext(ThemeContext)?.components?.TextField;
    if (OwnField) {
      return (
        // No theme inside: the app's field may be built from this one.
        <ThemeContext.Provider value={undefined}>
          <OwnField type='text' {...rest} ref={ref} id={id} disabled={disabled} invalid={isError} />
        </ThemeContext.Provider>
      );
    }

    const styles = {
      'passflow-field--error': isError,
    };

    return (
      <input
        ref={ref}
        id={id}
        type='text'
        className={cn('passflow-field-input passflow-field--focused', styles, className)}
        disabled={disabled}
        {...rest}
      />
    );
  },
);
