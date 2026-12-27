import type { FC, PropsWithChildren } from 'react';
import { createPortal } from 'react-dom';
import './style.css';

/**
 * A page of its own over the whole window. It is drawn in `document.body`, so the app's styles for its root element do
 * not reach it. Draws nothing on the server.
 */
export const WindowCover: FC<PropsWithChildren> = ({ children }) =>
  typeof document === 'undefined' ? null : createPortal(<div className='passflow-window-cover'>{children}</div>, document.body);
