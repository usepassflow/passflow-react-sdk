import type { FC } from 'react';
import { AntiBotCheck, type AntiBotCheckProps } from '../anti-bot';
import './style.css';

export type ContinuingStatusProps = {
  /** The app the user is being taken to; without it, or with only spaces, the line stays generic. */
  appName?: string;
  /** A human check the hand-over must pass, drawn under the line. Absent: no check. */
  antiBot?: AntiBotCheckProps;
};

/**
 * The full-page line shown while a session is handed over to the app that asked for it. Only the line is the live
 * region; a human check the server asks for draws below it.
 */
export const ContinuingStatus: FC<ContinuingStatusProps> = ({ appName, antiBot }) => (
  <div className='passflow-continuing-status'>
    <p className='passflow-continuing-status-line' role='status'>
      {appName?.trim() ? `Continuing to ${appName.trim()}…` : 'Continuing…'}
    </p>
    {antiBot ? <AntiBotCheck {...antiBot} /> : null}
  </div>
);
