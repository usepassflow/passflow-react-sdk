import { vi } from 'vitest';
import { jwt, type Network } from './federated-harness';

export const nativeStart = '/auth/federated/native/start/google';
export const nativeComplete = '/auth/federated/native/complete/google';
export const googleSettings = (net: Network) => ({
  ...net.settingsData,
  auth_strategies: [...net.settingsData.auth_strategies, { type: 'fim', strategy: { fim_type: 'google' } }],
  google: {
    client_id: 'test-client',
    token_delivery: 'json_body',
    fedcm_active_config_url: 'https://accounts.google.com/gsi/fedcm.json',
    fedcm_passive_config_url: 'https://accounts.google.com/gsi/fedcm/passive.json',
  },
});
type Options = { signal?: AbortSignal; identity: { mode: string; providers: { params?: unknown }[] } };
export function installPicker(net: Network, hold = false) {
  net.endpoints.set(nativeStart, { data: { nonce: 'nonce-1', challenge_id: 'native-1', expires_in: 600 } });
  vi.stubGlobal('IdentityCredential', class {});
  vi.stubGlobal('isSecureContext', true);
  const calls: string[] = [];
  const originals = new Map<string, PropertyDescriptor | undefined>();
  function set(name: string, value: unknown) {
    originals.set(name, Object.getOwnPropertyDescriptor(navigator, name));
    Object.defineProperty(navigator, name, { configurable: true, value });
  }
  set('userActivation', { isActive: true });
  // The native picker is offered only from Chromium 132 on.
  set('userAgentData', { brands: [{ brand: 'Chromium', version: '132' }] });
  set('credentials', {
    get: async ({ signal, identity }: Options) => {
      const { mode, providers } = identity;
      void providers[0].params;
      const abort = () => new DOMException('Aborted', 'AbortError');
      if (signal?.aborted) throw abort();
      calls.push(mode);
      if (hold) {
        await new Promise<never>((_, reject) => signal?.addEventListener('abort', () => reject(abort()), { once: true }));
      }
      return { token: jwt({ nonce: 'nonce-1' }), isAutoSelected: false };
    },
  });
  return {
    calls,
    restore() {
      for (const [name, descriptor] of originals) {
        if (descriptor) Object.defineProperty(navigator, name, descriptor);
        else Reflect.deleteProperty(navigator, name);
      }
    },
  };
}
