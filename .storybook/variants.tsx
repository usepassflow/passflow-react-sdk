import type { Decorator } from '@storybook/react-vite';
import type { ReactNode } from 'react';

/** The font a login screen gives its content, for a component shown without one. */
export const withProductFont: Decorator = (Story) => (
  <div className='storybook-product-font'>
    <Story />
  </div>
);

/** Every variant of a component on one page, each in a region named after its story. */
export const Variants = ({ items }: { items: Record<string, ReactNode> }) => (
  <div className='storybook-variants'>
    {Object.entries(items).map(([name, node]) => (
      <section key={name} aria-label={name}>
        <p className='storybook-variant-name'>{name}</p>
        {node}
      </section>
    ))}
  </div>
);
