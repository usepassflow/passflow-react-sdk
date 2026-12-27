import { applyLoginThemeStyles, getLoginThemeCssVariables } from '../login-theme';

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
