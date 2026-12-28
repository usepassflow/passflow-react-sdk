import type { FC, PropsWithChildren } from 'react';
import { cn, logoAlt } from '@/utils';
import { Icon } from '../icon';
import type { LoginTwoFactorCodeAccount } from './types';
import '@/styles/index.css';
import './login-screen.css';

export type LoginScreenShellProps = PropsWithChildren & {
  iconId?: string;
  title?: string;
  /** Put on the heading as its `data-testid`. */
  titleTestId?: string;
  subtitle?: string;
  /** The account the screen is for: a line under the subtitle. */
  account?: LoginTwoFactorCodeAccount;
  className?: string;
  customCss?: string;
  customLogo?: string;
  customLogoAlt?: string;
  removeBranding?: boolean;
};

export const LoginScreenShell: FC<LoginScreenShellProps> = ({
  iconId = 'logo',
  title = '',
  titleTestId,
  subtitle = '',
  account,
  className = '',
  children,
  customCss,
  customLogo,
  customLogoAlt = logoAlt(),
  removeBranding = false,
}) => (
  <div id='passflow-wrapper' className={cn('passflow-wrapper', { 'passflow-wrapper--branded': !removeBranding })}>
    {/*
     * The app's custom CSS (login theme `custom_css`), rendered inline as the
     * last layer so it overrides the kit's styles. Only when there is some.
     */}
    {customCss ? (
      <style className='psfw-custom-styles' data-passflow-style-layer='custom'>
        {customCss}
      </style>
    ) : null}
    {/* As much space as the footer takes, so the branding line does not push the content off the window's centre. */}
    {!removeBranding ? <div className='passflow-form-spacer' aria-hidden='true' /> : null}
    <main className={cn('passflow-form-main-wrapper', className)}>
      <div className='passflow-form-main-container'>
        {customLogo ? (
          <img src={customLogo} alt={customLogoAlt} className='passflow-form-main-container-logo' />
        ) : (
          <Icon id={iconId} size='large' type='general' decorative />
        )}
        {title || account ? (
          <div className='passflow-form-header'>
            {title ? (
              <h1 className='passflow-form-title' data-testid={titleTestId}>
                {title}
              </h1>
            ) : null}
            {title && subtitle ? <span className='passflow-form-subtitle'>{subtitle}</span> : null}
            {account ? (
              <p className='passflow-form-account'>
                {account.prompt} <strong className='passflow-login-screen-app-name'>{account.hint}</strong>
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
      {children}
    </main>
    {!removeBranding ? (
      <footer className='passflow-form-footer'>
        <div className='passflow-branding'>
          <p className='passflow-branding-text'>
            Powered by <span className='passflow-branding-text-secondary passflow-secondary-font'>Passflow</span>
          </p>
        </div>
      </footer>
    ) : null}
  </div>
);
