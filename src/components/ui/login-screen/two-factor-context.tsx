import type { FC } from 'react';
import { Switch } from '../switch';
import type { LoginTwoFactorTrustDevice } from './types';
import './login-screen.css';

type LoginTwoFactorContextProps = {
  trustDevice?: LoginTwoFactorTrustDevice;
  /** A line under the trust switch. `noteId` lets a field point at it. */
  note?: string;
  noteId?: string;
  disabled: boolean;
};

/**
 * The trust switch and its note, centred above a second-factor step like the switch above the sign-in form.
 * Renders nothing when the step has neither.
 */
export const LoginTwoFactorContext: FC<LoginTwoFactorContextProps> = ({ trustDevice, note, noteId, disabled }) =>
  trustDevice || note ? (
    <div className='passflow-login-screen-context'>
      {trustDevice ? (
        <Switch
          label={trustDevice.label}
          checked={trustDevice.checked}
          disabled={disabled}
          onChange={(event) => trustDevice.onChange(event.target.checked)}
        />
      ) : null}
      {note ? (
        <p id={noteId} className='passflow-login-screen-hint'>
          {note}
        </p>
      ) : null}
    </div>
  ) : null;
