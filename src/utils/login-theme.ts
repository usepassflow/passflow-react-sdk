import type { LoginWebAppStyle, LoginWebAppTheme } from '@passflow/core';
import type { PassflowTheme } from '@/context/theme-context';

export type CompatibleLoginWebAppStyle = Partial<LoginWebAppStyle> & {
  /** Legacy field used by themes created before text_color was introduced. */
  content_color?: string;
  /** Not in the admin panel: only the `theme` prop sets it. */
  radius?: string;
};

const COLOR_FIELDS = {
  primary: 'primary_color',
  text: 'text_color',
  secondaryText: 'secondary_text_color',
  background: 'background_color',
  card: 'card_color',
  inputBackground: 'input_background_color',
  inputBorder: 'input_border_color',
  buttonText: 'button_text_color',
  divider: 'divider_color',
} as const satisfies Record<keyof NonNullable<PassflowTheme['colors']>, keyof LoginWebAppStyle>;

const nonEmpty = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);

const getBackgroundImage = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;

  const image = nonEmpty(value);
  return image ? `url(${image})` : 'none';
};

/** The admin panel's style with the `theme` prop over it, colour by colour. */
export const withTheme = (style: CompatibleLoginWebAppStyle, theme?: PassflowTheme): CompatibleLoginWebAppStyle => {
  if (!theme) return style;
  const themed: CompatibleLoginWebAppStyle = { ...style, ...('radius' in theme && { radius: theme.radius }) };
  for (const [name, field] of Object.entries(COLOR_FIELDS)) {
    const color = nonEmpty(theme.colors?.[name as keyof typeof COLOR_FIELDS]);
    if (color) themed[field] = color;
  }
  return themed;
};

export const getLoginThemeCssVariables = (style: CompatibleLoginWebAppStyle): Record<string, string | null> => ({
  '--passflow-primary-color': nonEmpty(style.primary_color),
  '--passflow-text-color': nonEmpty(style.text_color) ?? nonEmpty(style.content_color),
  '--passflow-secondary-text-color': nonEmpty(style.secondary_text_color),
  '--passflow-background-color': nonEmpty(style.background_color),
  '--passflow-background-image': getBackgroundImage(style.background_image),
  '--passflow-card-color': nonEmpty(style.card_color),
  '--passflow-branding-background-color': nonEmpty(style.card_color),
  '--passflow-input-background-color': nonEmpty(style.input_background_color),
  '--passflow-input-border-color': nonEmpty(style.input_border_color),
  '--passflow-button-text-color': nonEmpty(style.button_text_color),
  '--passflow-passkey-button-text-color': nonEmpty(style.passkey_button_text_color),
  '--passflow-passkey-button-background-color': nonEmpty(style.passkey_button_background_color),
  '--passflow-divider-color': nonEmpty(style.divider_color),
  '--passflow-federated_button_background_color': nonEmpty(style.federated_button_background_color),
  '--passflow-federated_button_text_color': nonEmpty(style.federated_button_text_color),
  // Without the `theme` prop a radius the page itself set stays.
  ...('radius' in style && { '--passflow-radius': nonEmpty(style.radius) }),
});

/** Whether the light red reads better than the default red on `card`. A colour that is not #rgb or #rrggbb counts as light. */
const needsLightRed = (card: string | null): boolean => {
  const hex = card?.replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3');
  if (!hex || !/^#[\da-f]{6}$/i.test(hex)) return false;
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  // WCAG luminance. At 0.195 both reds (#b42318 and #f97066) have the same contrast with the card.
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.195;
};

/** Whether the login theme shows its dark side now: its own choice, else the browser's. */
export const isDarkTheme = ({ color_scheme }: LoginWebAppTheme): boolean => {
  if (color_scheme === 'dark' || color_scheme === 'light') return color_scheme === 'dark';
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
};

/** `scheme` is the side of the theme `style` came from: the kit's buttons follow it (see src/styles/index.css). */
export const applyLoginThemeStyles = (
  root: HTMLElement,
  style: CompatibleLoginWebAppStyle,
  scheme?: 'light' | 'dark',
): void => {
  const lightRed = needsLightRed(nonEmpty(style.card_color));
  const variables = {
    ...getLoginThemeCssVariables(style),
    '--passflow-color-scheme': scheme ?? null,
    // The theme has no setting for the red text. The card decides, not `scheme`: a dark side can have a white card.
    '--passflow-theme-warning': lightRed ? 'var(--passflow-warning-light)' : null,
    '--passflow-theme-warning-icon': lightRed ? 'var(--passflow-warning-light-filter)' : null,
    '--passflow-theme-warning-fill': lightRed ? 'var(--passflow-warning-default)' : null,
  };
  for (const [property, value] of Object.entries(variables)) {
    if (value === null) root.style.removeProperty(property);
    else root.style.setProperty(property, value);
  }
};

/** Writes the side of the login theme that shows now, with the `theme` prop over it. */
export const applyLoginTheme = (root: HTMLElement, loginTheme: LoginWebAppTheme | undefined, theme?: PassflowTheme): void => {
  const scheme = loginTheme && (isDarkTheme(loginTheme) ? 'dark' : 'light');
  const style = scheme === 'dark' ? loginTheme?.dark_style : loginTheme?.light_style;
  applyLoginThemeStyles(root, withTheme(style ?? {}, theme), scheme || undefined);
};
