import type { FC } from 'react';
import { Icon } from '../icon';
import '@/styles/index.css';
import './field-select.css';

export type FieldSelectProps = {
  id: string;
  options: readonly { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  /** Shown while `value` is empty. It cannot be chosen. */
  placeholder?: string;
  disabled?: boolean;
};

/** One choice from a short list. It is the browser's own select, so the keyboard and the phone's picker work as usual. */
export const FieldSelect: FC<FieldSelectProps> = ({ id, options, value, onChange, placeholder, disabled = false }) => (
  <div className='passflow-field-select'>
    <select
      id={id}
      className='passflow-field-input passflow-field--focused passflow-field-select__control'
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      {placeholder ? (
        <option value='' disabled hidden>
          {placeholder}
        </option>
      ) : null}
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
    <Icon size='small' id='caret-down' type='general' className='passflow-field-select__icon' decorative matchTextColor />
  </div>
);
