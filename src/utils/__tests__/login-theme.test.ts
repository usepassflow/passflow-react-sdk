import { applyLoginTheme, applyLoginThemeStyles, getLoginThemeCssVariables, withTheme } from '../login-theme';

describe('the theme prop over the admin panel style', () => {
  const style = { primary_color: '#0C59DD', content_color: '#1E1E1E', card_color: '#F8F9FB', logo_url: 'logo.svg' };

  it('wins for each colour it names, and leaves the rest', () => {
    const variables = getLoginThemeCssVariables(
      withTheme(style, { colors: { primary: '#5b21b6', text: '#111111', card: ' ' }, radius: '12px' }),
    );
    expect(variables['--passflow-primary-color']).toBe('#5b21b6');
    expect(variables['--passflow-text-color']).toBe('#111111');
    expect(variables['--passflow-card-color']).toBe('#F8F9FB');
    expect(variables['--passflow-background-color']).toBeNull();
    expect(variables['--passflow-radius']).toBe('12px');
  });

  it('writes every colour it can name', () => {
    const colors = {
      primary: '#000001',
      text: '#000002',
      secondaryText: '#000003',
      background: '#000004',
      card: '#000005',
      inputBackground: '#000006',
      inputBorder: '#000007',
      buttonText: '#000008',
      divider: '#000009',
    };
    expect(getLoginThemeCssVariables(withTheme({}, { colors }))).toMatchObject({
      '--passflow-primary-color': '#000001',
      '--passflow-text-color': '#000002',
      '--passflow-secondary-text-color': '#000003',
      '--passflow-background-color': '#000004',
      '--passflow-card-color': '#000005',
      '--passflow-input-background-color': '#000006',
      '--passflow-input-border-color': '#000007',
      '--passflow-button-text-color': '#000008',
      '--passflow-divider-color': '#000009',
    });
  });

  it('without it nothing changes: the style is the same object and the radius is not touched', () => {
    expect(withTheme(style)).toBe(style);
    const root = document.createElement('div');
    root.style.setProperty('--passflow-radius', '9px');
    applyLoginThemeStyles(root, style);
    expect(root.style.getPropertyValue('--passflow-radius')).toBe('9px');
  });

  it('applies on either side of the login theme, and with none', () => {
    const root = document.createElement('div');
    const theme = { colors: { primary: '#5b21b6' } };
    const loginTheme = { color_scheme: 'dark', light_style: style, dark_style: { ...style, card_color: '#1b2733' } } as never;
    applyLoginTheme(root, loginTheme, theme);
    expect(root.style.getPropertyValue('--passflow-primary-color')).toBe('#5b21b6');
    expect(root.style.getPropertyValue('--passflow-card-color')).toBe('#1b2733');
    expect(root.style.getPropertyValue('--passflow-color-scheme')).toBe('dark');
    applyLoginTheme(root, undefined, theme);
    expect(root.style.getPropertyValue('--passflow-primary-color')).toBe('#5b21b6');
    expect(root.style.getPropertyValue('--passflow-card-color')).toBe('');
    expect(root.style.getPropertyValue('--passflow-color-scheme')).toBe('');
  });
});

describe('login theme compatibility', () => {
  it('maps legacy content_color without manufacturing missing values', () => {
    const variables = getLoginThemeCssVariables({
      primary_color: '#0C59DD',
      content_color: '#1E1E1E',
      background_color: '#FFFFFF',
      card_color: '#F8F9FB',
      logo_url: '',
    });

    expect(variables['--passflow-primary-color']).toBe('#0C59DD');
    expect(variables['--passflow-text-color']).toBe('#1E1E1E');
    expect(variables['--passflow-background-color']).toBe('#FFFFFF');
    expect(variables['--passflow-branding-background-color']).toBe('#F8F9FB');
    expect(variables['--passflow-button-text-color']).toBeNull();
    expect(variables['--passflow-passkey-button-background-color']).toBeNull();
    expect(variables['--passflow-federated_button_background_color']).toBeNull();
  });

  it('clears an explicitly empty background image without inventing one when the field is missing', () => {
    expect(getLoginThemeCssVariables({ background_image: '' })['--passflow-background-image']).toBe('none');
    expect(getLoginThemeCssVariables({ background_image: ' hero.png ' })['--passflow-background-image']).toBe('url(hero.png)');
    expect(getLoginThemeCssVariables({})['--passflow-background-image']).toBeNull();
  });

  it('writes the chosen scheme for the buttons, and removes it with the look', () => {
    const root = document.createElement('div');
    const scheme = () => root.style.getPropertyValue('--passflow-color-scheme');

    applyLoginThemeStyles(root, {}, 'dark');
    expect(scheme()).toBe('dark');
    applyLoginThemeStyles(root, {}, 'light');
    expect(scheme()).toBe('light');
    applyLoginThemeStyles(root, {}, undefined);
    expect(scheme()).toBe('');
    // The page around the kit keeps its own scheme.
    expect(root.style.colorScheme ?? '').toBe('');
  });

  it.each([
    ['dark side, dark card', 'dark', '#1b2733', 'var(--passflow-warning-light)'],
    ['dark side, white card', 'dark', '#ffffff', ''],
    ['light side, dark card', 'light', '#123', 'var(--passflow-warning-light)'],
    ['no card colour', 'dark', undefined, ''],
    ['a card colour it cannot read', 'dark', 'black', ''],
    ['a mid-tone card, where the default red reads better', 'dark', '#9aa5b1', ''],
  ] as const)('chooses the red text by the card: %s', (_name, scheme, card_color, red) => {
    const root = document.createElement('div');
    root.style.setProperty('--passflow-theme-warning', 'left from the theme before');
    applyLoginThemeStyles(root, { card_color }, scheme);
    expect(root.style.getPropertyValue('--passflow-theme-warning')).toBe(red);
    // The light red is too pale behind a button's label and on a white surface, so both keep the default red.
    expect(root.style.getPropertyValue('--passflow-theme-warning-fill')).toBe(red && 'var(--passflow-warning-default)');
  });

  it('removes missing inline values so stylesheet defaults remain active', () => {
    const root = document.createElement('div');
    root.style.setProperty('--passflow-button-text-color', 'undefined');
    root.style.setProperty('--passflow-passkey-button-background-color', 'undefined');

    applyLoginThemeStyles(root, {
      primary_color: '#0C59DD',
      content_color: '#1E1E1E',
    });

    expect(root.style.getPropertyValue('--passflow-primary-color')).toBe('#0C59DD');
    expect(root.style.getPropertyValue('--passflow-text-color')).toBe('#1E1E1E');
    expect(root.style.getPropertyValue('--passflow-button-text-color')).toBe('');
    expect(root.style.getPropertyValue('--passflow-passkey-button-background-color')).toBe('');
  });
});
