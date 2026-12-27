import type { CSSProperties } from 'react';
import { cn } from '@/utils';
import { CountryFlag } from '../country-flag';
import '@/styles/index.css';
import './style.css';

import browserChrome from '@/assets/icons/general/browser-chrome.svg';
import caretDown from '@/assets/icons/general/caret-down.svg';
import check from '@/assets/icons/general/check.svg';
import close from '@/assets/icons/general/close.svg';
import dotsVertical from '@/assets/icons/general/dots-vertical.svg';
import edit from '@/assets/icons/general/edit.svg';
import eyeOff from '@/assets/icons/general/eye-off.svg';
import eyeOn from '@/assets/icons/general/eye-on.svg';
import infoCircle from '@/assets/icons/general/info-circle.svg';
import key from '@/assets/icons/general/key.svg';
import label from '@/assets/icons/general/label.svg';
import logo from '@/assets/icons/general/logo.svg';
import logoRed from '@/assets/icons/general/logo-red.svg';
import mail from '@/assets/icons/general/mail.svg';
import onePassword from '@/assets/icons/general/one-password.svg';
import passkey from '@/assets/icons/general/passkey.svg';
import phone from '@/assets/icons/general/phone.svg';
import search from '@/assets/icons/general/search.svg';
import trash from '@/assets/icons/general/trash.svg';
import user from '@/assets/icons/general/user.svg';
import warning from '@/assets/icons/general/warning.svg';
import apple from '@/assets/icons/providers/apple.svg';
import atlassian from '@/assets/icons/providers/atlassian.svg';
import bitbucket from '@/assets/icons/providers/bitbucket.svg';
import discord from '@/assets/icons/providers/discord.svg';
import dropbox from '@/assets/icons/providers/dropbox.svg';
import facebook from '@/assets/icons/providers/facebook.svg';
import github from '@/assets/icons/providers/github.svg';
import gitlab from '@/assets/icons/providers/gitlab.svg';
import google from '@/assets/icons/providers/google.svg';
import hubspot from '@/assets/icons/providers/hubspot.svg';
import linear from '@/assets/icons/providers/linear.svg';
import linkedin from '@/assets/icons/providers/linkedin.svg';
import microsoft from '@/assets/icons/providers/microsoft.svg';
import notion from '@/assets/icons/providers/notion.svg';
import slack from '@/assets/icons/providers/slack.svg';
import tiktok from '@/assets/icons/providers/tiktok.svg';
import twitch from '@/assets/icons/providers/twitch.svg';
import twitter from '@/assets/icons/providers/twitter.svg';
import xero from '@/assets/icons/providers/xero.svg';

type TIcon = {
  type: 'general' | 'providers' | 'flags';
  id: string;
  size: 'small' | 'medium' | 'big' | 'large';
  className?: string;
  decorative?: boolean;
  matchTextColor?: boolean;
};

/** Black logos with no other colour: as an image they vanish on a dark background, so they take the text colour. */
const singleColorProviders = ['apple', 'github', 'oidc', 'twitter'];

type IconMaskStyle = CSSProperties & {
  '--passflow-icon-mask': string;
};

export const Icon = ({ type, id, size, className = '', decorative = false, matchTextColor = false }: TIcon) => {
  const styles = {
    'passflow-icon--small': size === 'small',
    'passflow-icon--medium': size === 'medium',
    'passflow-icon--big': size === 'big',
    'passflow-icon--large': size === 'large',
  };

  const icons: Record<'providers' | 'general', Record<string, string>> = {
    general: {
      logo,
      'logo-red': logoRed,
      warning,
      'info-circle': infoCircle,
      mail,
      edit,
      'eye-on': eyeOn,
      'eye-off': eyeOff,
      search,
      'caret-down': caretDown,
      label,
      close,
      check,
      key,
      phone,
      'one-password': onePassword,
      'browser-chrome': browserChrome,
      passkey,
      'dots-vertical': dotsVertical,
      trash,
    },
    providers: {
      google,
      gitlab,
      apple,
      atlassian,
      bitbucket,
      discord,
      dropbox,
      facebook,
      github,
      hubspot,
      linear,
      linkedin,
      linledin: linkedin,
      microsoft,
      notion,
      // The server's own OpenID Connect provider has no logo.
      oidc: user,
      slack,
      tiktok,
      twitch,
      twitter,
      xero,
    },
  };

  if ((matchTextColor && type === 'general') || (type === 'providers' && singleColorProviders.includes(id))) {
    const style: IconMaskStyle = {
      '--passflow-icon-mask': `url("${icons[type][id]}")`,
    };

    return (
      <span
        className={cn('passflow-icon passflow-icon--match-text', styles, className)}
        style={style}
        role={decorative ? undefined : 'img'}
        aria-label={decorative ? undefined : id}
        aria-hidden={decorative || undefined}
      />
    );
  }

  if (type !== 'flags') {
    return <img className={cn('passflow-icon', styles, className)} src={icons[type][id]} alt={decorative ? '' : id} />;
  }

  return (
    <div className={cn('passflow-icon', styles, className)}>
      <CountryFlag iso2={id} />
    </div>
  );
};
