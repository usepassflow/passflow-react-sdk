import type { AppSettings } from '@passflow/core';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { initialState, PassflowContext, type PassflowContextType } from '@/context/passflow-context';
import { useDialogTheme } from '../use-dialog-theme';

const settings = {
  login_app_theme: { color_scheme: 'dark', light_style: {}, dark_style: { card_color: '#1b2733' } },
} as unknown as AppSettings;

const Dialog = () => <div data-testid='dialog' ref={useDialogTheme()} />;

const openDialog = (held: AppSettings | null) => {
  const getAppSettings = vi.fn().mockResolvedValue(settings);
  const context = {
    state: { ...initialState, appSettings: held },
    dispatch: () => undefined,
    passflow: { getAppSettings },
  } as unknown as PassflowContextType;
  render(
    <PassflowContext.Provider value={context}>
      <Dialog />
    </PassflowContext.Provider>,
  );
  return getAppSettings;
};

const card = () => screen.getByTestId('dialog').style.getPropertyValue('--passflow-card-color');

describe('useDialogTheme', () => {
  it('takes the theme from the settings the provider holds, with no read', () => {
    const getAppSettings = openDialog(settings);
    expect(card()).toBe('#1b2733');
    expect(getAppSettings).not.toHaveBeenCalled();
  });

  it('reads the settings when the provider holds none', async () => {
    const getAppSettings = openDialog(null);
    await waitFor(() => expect(card()).toBe('#1b2733'));
    expect(getAppSettings).toHaveBeenCalledTimes(1);
  });
});
