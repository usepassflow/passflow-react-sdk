import type { FC } from 'react';
import { Button } from '../button';
import { Icon } from '../icon';
import '@/styles/index.css';
import type { Providers } from '@passflow/core';
import { cn } from '@/utils';
import { providerLabel } from './provider-label';

type TProvidersBox = {
  providers: Providers[];
  onClick: (provider: Providers) => void;
  className?: string;
  disabled?: boolean;
  /** A sign-in with this provider is in flight: its button shows the spinner and every other button is disabled. */
  pending?: Providers;
};

export const ProvidersBox: FC<TProvidersBox> = ({ providers, onClick, className = '', disabled = false, pending }) => {
  const styles = {
    'passflow-providers-box--grid': providers.length > 1,
  };
  // With more than two providers the buttons show icons alone, so the button carries the provider's name.
  const iconsOnly = providers.length > 2;

  return (
    <div className={cn('passflow-providers-box', styles, className)}>
      {providers.map((provider) => {
        const isPending = pending === provider;
        return (
          <Button
            onClick={() => onClick(provider)}
            size='big'
            variant='provider'
            type='button'
            key={provider}
            withIcon
            loading={isPending}
            disabled={(disabled || pending !== undefined) && !isPending}
            aria-label={iconsOnly ? providerLabel(provider) : undefined}
            className='passflow-provider-item'
          >
            {isPending ? null : <Icon size='small' type='providers' id={provider} decorative />}
            {iconsOnly ? null : <p className='passflow-provider-text'>{providerLabel(provider)}</p>}
          </Button>
        );
      })}
    </div>
  );
};
