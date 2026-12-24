import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LoginScreenProps } from '@/components/ui';
import { FlowExitContext, InAppAddressContext } from '@/context';
import { ErrorComponent } from '..';

const screen = vi.hoisted(() => ({ props: undefined as LoginScreenProps | undefined, navigate: vi.fn() }));

vi.mock('@/components/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui')>()),
  LoginScreen: (props: LoginScreenProps) => {
    screen.props = props;
    return null;
  },
}));

vi.mock('@/hooks', () => ({
  useNavigation: () => ({ navigate: screen.navigate }),
  useAppSettings: () => ({ currentStyles: null, loginAppTheme: null }),
}));

const goBack = () => {
  const state = screen.props?.state;
  if (state?.kind !== 'general-error') throw new Error('expected the general error state');
  state.onAction?.();
};

describe('ErrorComponent go back', () => {
  afterEach(() => {
    cleanup();
    screen.navigate.mockReset();
  });

  it("goes to the path of the flow's own full address", () => {
    const address = `${window.location.origin}/dashboard`;
    render(
      <InAppAddressContext.Provider value={{ address, path: '/dashboard' }}>
        <ErrorComponent goBackRedirectTo={address} />
      </InAppAddressContext.Provider>,
    );

    goBack();

    expect(screen.navigate).toHaveBeenCalledWith({ to: '/dashboard' });
  });

  it('goes to a path on this origin as it is', () => {
    render(<ErrorComponent goBackRedirectTo='/account' />);

    goBack();

    expect(screen.navigate).toHaveBeenCalledWith({ to: '/account' });
  });

  it('leaves the error the way the flow around it does', () => {
    const leaveFlow = vi.fn();
    render(
      <FlowExitContext.Provider value={leaveFlow}>
        <ErrorComponent goBackRedirectTo='/account' />
      </FlowExitContext.Provider>,
    );

    goBack();

    expect(leaveFlow).toHaveBeenCalledOnce();
    expect(screen.navigate).not.toHaveBeenCalled();
  });

  it('never follows a full address outside a flow that names it', () => {
    render(<ErrorComponent goBackRedirectTo='https://elsewhere.example/dashboard' />);

    goBack();

    expect(screen.navigate).toHaveBeenCalledWith({ to: '/' });
  });
});
