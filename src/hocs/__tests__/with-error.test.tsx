import { render, screen } from '@testing-library/react';
import type { FC } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { initialState, PassflowContext, type PassflowContextType } from '../../context/passflow-context';
import { withError } from '../with-error';

// Mock component to wrap
const MockComponent: FC<{ redirectUrl?: string; successAuthRedirect?: string }> = () => <div>Mock Component Content</div>;

// Mock error component
const MockErrorComponent: FC<{ goBackRedirectTo: string; error?: string }> = ({ goBackRedirectTo, error }) => (
  <div data-testid='error-component'>
    <p>Error: {error}</p>
    <p>Redirect to: {goBackRedirectTo}</p>
  </div>
);

describe('withError HOC', () => {
  beforeEach(() => {
    // Mock window.location
    Object.defineProperty(window, 'location', {
      value: {
        pathname: '/auth',
      },
      writable: true,
    });
  });

  const createMockContext = (overrides: Partial<PassflowContextType['state']> = {}): PassflowContextType => ({
    state: {
      ...initialState,
      ...overrides,
    },
    dispatch: vi.fn(),
    passflow: {} as any,
  });

  describe('when context is valid', () => {
    it('renders the wrapped component when appId and url are present', () => {
      const WrappedComponent = withError(MockComponent, MockErrorComponent);
      const mockContext = createMockContext({
        appId: 'test-app',
        url: 'https://api.example.com',
      });

      render(
        <PassflowContext.Provider value={mockContext}>
          <WrappedComponent />
        </PassflowContext.Provider>,
      );

      expect(screen.getByText('Mock Component Content')).toBeInTheDocument();
    });

    it('passes props to wrapped component', () => {
      const ComponentWithProps: FC<{ redirectUrl?: string; customProp?: string }> = ({ customProp }) => <div>{customProp}</div>;
      const WrappedComponent = withError(ComponentWithProps, MockErrorComponent);
      const mockContext = createMockContext({
        appId: 'test-app',
        url: 'https://api.example.com',
      });

      render(
        <PassflowContext.Provider value={mockContext}>
          <WrappedComponent customProp='test value' />
        </PassflowContext.Provider>,
      );

      expect(screen.getByText('test value')).toBeInTheDocument();
    });
  });

  describe('when context is invalid', () => {
    it('renders error component when appId is missing', () => {
      const WrappedComponent = withError(MockComponent, MockErrorComponent);
      const mockContext = createMockContext({
        appId: undefined,
        url: 'https://api.example.com',
      });

      render(
        <PassflowContext.Provider value={mockContext}>
          <WrappedComponent />
        </PassflowContext.Provider>,
      );

      expect(screen.getByTestId('error-component')).toBeInTheDocument();
      expect(screen.getByText('Error: Missing appId')).toBeInTheDocument();
    });

    it('renders wrapped component when url is missing but appId is present', () => {
      // URL defaults to current origin if not provided, so only appId is required
      const WrappedComponent = withError(MockComponent, MockErrorComponent);
      const mockContext = createMockContext({
        appId: 'test-app',
        url: undefined,
      });

      render(
        <PassflowContext.Provider value={mockContext}>
          <WrappedComponent />
        </PassflowContext.Provider>,
      );

      // With appId present, component should render (url defaults to origin)
      expect(screen.getByText('Mock Component Content')).toBeInTheDocument();
    });

    it('renders error component when both appId and url are missing', () => {
      const WrappedComponent = withError(MockComponent, MockErrorComponent);
      const mockContext = createMockContext({
        appId: undefined,
        url: undefined,
      });

      render(
        <PassflowContext.Provider value={mockContext}>
          <WrappedComponent />
        </PassflowContext.Provider>,
      );

      expect(screen.getByTestId('error-component')).toBeInTheDocument();
    });
  });

  describe('redirectUrl handling', () => {
    it.each([
      ['redirectUrl', { redirectUrl: '/dashboard' }],
      ['the deprecated successAuthRedirect', { successAuthRedirect: '/dashboard' }],
      ['redirectUrl over successAuthRedirect', { redirectUrl: '/dashboard', successAuthRedirect: '/old' }],
    ])('passes %s to error component', (_name, props) => {
      const WrappedComponent = withError(MockComponent, MockErrorComponent);
      const mockContext = createMockContext({
        appId: undefined,
        url: undefined,
      });

      render(
        <PassflowContext.Provider value={mockContext}>
          <WrappedComponent {...props} />
        </PassflowContext.Provider>,
      );

      expect(screen.getByText('Redirect to: /dashboard')).toBeInTheDocument();
    });

    it('defaults to "/" when redirectUrl is not provided', () => {
      const WrappedComponent = withError(MockComponent, MockErrorComponent);
      const mockContext = createMockContext({
        appId: undefined,
        url: undefined,
      });

      render(
        <PassflowContext.Provider value={mockContext}>
          <WrappedComponent />
        </PassflowContext.Provider>,
      );

      expect(screen.getByText('Redirect to: /')).toBeInTheDocument();
    });
  });

  describe('excluded routes', () => {
    it('allows verify-challenge-otp route without context validation', () => {
      Object.defineProperty(window, 'location', {
        value: { pathname: '/auth/verify-challenge-otp' },
        writable: true,
      });

      const WrappedComponent = withError(MockComponent, MockErrorComponent);
      const mockContext = createMockContext({
        appId: undefined,
        url: undefined,
      });

      render(
        <PassflowContext.Provider value={mockContext}>
          <WrappedComponent />
        </PassflowContext.Provider>,
      );

      expect(screen.getByText('Mock Component Content')).toBeInTheDocument();
    });

    it('allows password/reset route without context validation', () => {
      Object.defineProperty(window, 'location', {
        value: { pathname: '/auth/password/reset' },
        writable: true,
      });

      const WrappedComponent = withError(MockComponent, MockErrorComponent);
      const mockContext = createMockContext({
        appId: undefined,
        url: undefined,
      });

      render(
        <PassflowContext.Provider value={mockContext}>
          <WrappedComponent />
        </PassflowContext.Provider>,
      );

      expect(screen.getByText('Mock Component Content')).toBeInTheDocument();
    });
  });

  describe('error boundary', () => {
    it('catches errors thrown by wrapped component', () => {
      const ThrowingComponent: FC<{ redirectUrl?: string }> = () => {
        throw new Error('Test error from component');
      };

      const WrappedComponent = withError(ThrowingComponent, MockErrorComponent);
      const mockContext = createMockContext({
        appId: 'test-app',
        url: 'https://api.example.com',
      });

      // Suppress console.error for this test
      const originalError = console.error;
      console.error = vi.fn();

      render(
        <PassflowContext.Provider value={mockContext}>
          <WrappedComponent redirectUrl='/home' />
        </PassflowContext.Provider>,
      );

      console.error = originalError;

      expect(screen.getByTestId('error-component')).toBeInTheDocument();
      expect(screen.getByText('Error: Test error from component')).toBeInTheDocument();
      expect(screen.getByText('Redirect to: /home')).toBeInTheDocument();
    });

    it('uses default redirect when error occurs without redirectUrl', () => {
      const ThrowingComponent: FC<{ redirectUrl?: string }> = () => {
        throw new Error('Component error');
      };

      const WrappedComponent = withError(ThrowingComponent, MockErrorComponent);
      const mockContext = createMockContext({
        appId: 'test-app',
        url: 'https://api.example.com',
      });

      // Suppress console.error for this test
      const originalError = console.error;
      console.error = vi.fn();

      render(
        <PassflowContext.Provider value={mockContext}>
          <WrappedComponent />
        </PassflowContext.Provider>,
      );

      console.error = originalError;

      expect(screen.getByText('Redirect to: /')).toBeInTheDocument();
    });

    it.each([
      ['an excluded route', '/auth/verify-challenge-otp'],
      ['a normal route', '/auth'],
    ])('keeps the same error screen node when the wrapper renders again on %s', (_name, pathname) => {
      Object.defineProperty(window, 'location', { value: { pathname }, writable: true });
      const ThrowingComponent: FC<{ redirectUrl?: string }> = () => {
        throw new Error('Component error');
      };
      const WrappedComponent = withError(ThrowingComponent, MockErrorComponent);
      const mockContext = createMockContext({ appId: 'test-app' });
      const tree = (redirectUrl: string) => (
        <PassflowContext.Provider value={mockContext}>
          <WrappedComponent redirectUrl={redirectUrl} />
        </PassflowContext.Provider>
      );

      // Suppress console.error for this test
      const originalError = console.error;
      console.error = vi.fn();

      const { rerender } = render(tree('/first'));
      const errorScreen = screen.getByTestId('error-component');
      rerender(tree('/second'));

      console.error = originalError;

      // The new target shows that the wrapper did render again.
      expect(screen.getByText('Redirect to: /second')).toBeInTheDocument();
      expect(screen.getByTestId('error-component')).toBe(errorScreen);
    });
  });
});
