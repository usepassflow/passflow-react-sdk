import { FINGERPRINT_EVENT_HEADER_KEY, STYTCH_TELEMETRY_HEADER_KEY } from '@passflow/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { importUrl } from '@/utils/import-url';
import {
  fingerprintAgentUrl,
  forgetRiskAgents,
  RISK_ID_TIMEOUT_MS,
  riskIdFor,
  riskIdHeaders,
  STYTCH_TELEMETRY_SCRIPT_SRC,
  warmRiskAgents,
} from '@/utils/risk-ids';

// The vendor agents are loaded from their CDNs at runtime. The module import is the boundary for
// Fingerprint, a script tag and its global for Stytch: both are stubbed, nothing reaches the network.
vi.mock('@/utils/import-url', () => ({ importUrl: vi.fn() }));
const imported = vi.mocked(importUrl);

type TelemetryWindow = Window & { GetTelemetryID?: (options: { publicToken: string }) => Promise<string> };
const win = window as TelemetryWindow;

const fingerprint = (publicKey = 'fp-public-key', region = 'eu') =>
  ({ provider: 'fingerprint', publicKey, region, operation: 'sign-in' }) as const;
const stytch = (publicToken = 'stytch-public-token') => ({ provider: 'stytch', publicToken, operation: 'sign-up' }) as const;

/** A Fingerprint v4 module whose agent hands out a new event id for every get(). */
const fingerprintModule = (get?: () => Promise<{ event_id?: string }>) => {
  let count = 0;
  const agent = { get: vi.fn(get ?? (async () => ({ event_id: `fp-event-${++count}` }))) };
  const start = vi.fn(() => agent);
  return { module: { start }, start, agent };
};

const stytchScripts = () => document.querySelectorAll(`script[src="${STYTCH_TELEMETRY_SCRIPT_SRC}"]`);

describe('risk provider ids', () => {
  beforeEach(() => {
    forgetRiskAgents();
    imported.mockReset();
    delete win.GetTelemetryID;
    for (const script of document.querySelectorAll('script')) script.remove();
  });

  afterEach(() => {
    vi.useRealTimers();
    delete win.GetTelemetryID;
  });

  describe('Fingerprint', () => {
    it('loads the v4 agent from the vendor CDN with the public key and starts it in the region', async () => {
      const { module, start } = fingerprintModule();
      imported.mockResolvedValue(module);

      await expect(riskIdFor(fingerprint('fp-public-key', 'eu'))).resolves.toBe('fp-event-1');

      expect(fingerprintAgentUrl('fp-public-key')).toBe('https://fpjscdn.net/v4/fp-public-key');
      expect(imported).toHaveBeenCalledWith('https://fpjscdn.net/v4/fp-public-key');
      expect(start).toHaveBeenCalledWith(expect.objectContaining({ region: 'eu' }));
    });

    it('starts the agent in the vendor default region when the region is empty', async () => {
      const { module, start } = fingerprintModule();
      imported.mockResolvedValue(module);

      await riskIdFor(fingerprint('fp-public-key', ''));

      const [options] = start.mock.calls[0] as unknown as [{ region?: string }];
      expect(options?.region).toBeUndefined();
    });

    it('returns a fresh event id for every call, loading the agent once', async () => {
      const { module, agent } = fingerprintModule();
      imported.mockResolvedValue(module);

      const first = await riskIdFor(fingerprint());
      const second = await riskIdFor(fingerprint());

      expect(first).toBe('fp-event-1');
      expect(second).toBe('fp-event-2');
      expect(agent.get).toHaveBeenCalledTimes(2);
      expect(imported).toHaveBeenCalledTimes(1);
    });

    it('rejects when the agent gives no event id', async () => {
      imported.mockResolvedValue(fingerprintModule(async () => ({})).module);
      await expect(riskIdFor(fingerprint())).rejects.toBeDefined();
    });

    it('rejects when the agent cannot be loaded, and loads it again on the next call', async () => {
      imported.mockRejectedValueOnce(new Error('blocked by the browser'));
      await expect(riskIdFor(fingerprint())).rejects.toBeDefined();

      imported.mockResolvedValue(fingerprintModule().module);
      await expect(riskIdFor(fingerprint())).resolves.toBe('fp-event-1');
      expect(imported).toHaveBeenCalledTimes(2);
    });

    it('rejects after the time cap when the agent never answers', async () => {
      vi.useFakeTimers();
      imported.mockResolvedValue(fingerprintModule(() => new Promise(() => undefined)).module);

      const outcome = riskIdFor(fingerprint()).then(
        () => 'resolved',
        () => 'rejected',
      );
      await vi.advanceTimersByTimeAsync(RISK_ID_TIMEOUT_MS - 10);
      expect(await Promise.race([outcome, Promise.resolve('pending')])).toBe('pending');

      await vi.advanceTimersByTimeAsync(20);
      await expect(outcome).resolves.toBe('rejected');
    });

    it('caps each id at three seconds', () => {
      expect(RISK_ID_TIMEOUT_MS).toBe(3_000);
    });
  });

  describe('Stytch', () => {
    it('loads the telemetry script once and asks GetTelemetryID with the public token for every call', async () => {
      let count = 0;
      const getTelemetryId = vi.fn(async () => `stytch-telemetry-${++count}`);

      const first = riskIdFor(stytch('stytch-public-token'));
      await vi.waitFor(() => expect(stytchScripts()).toHaveLength(1));
      win.GetTelemetryID = getTelemetryId;
      stytchScripts()[0]!.dispatchEvent(new Event('load'));

      await expect(first).resolves.toBe('stytch-telemetry-1');
      await expect(riskIdFor(stytch('stytch-public-token'))).resolves.toBe('stytch-telemetry-2');

      expect(stytchScripts()).toHaveLength(1);
      expect(getTelemetryId).toHaveBeenCalledTimes(2);
      expect(getTelemetryId).toHaveBeenCalledWith(expect.objectContaining({ publicToken: 'stytch-public-token' }));
    });

    it('adds no script when the global is already present', async () => {
      win.GetTelemetryID = vi.fn(async () => 'present-telemetry');

      await expect(riskIdFor(stytch())).resolves.toBe('present-telemetry');
      expect(stytchScripts()).toHaveLength(0);
    });

    it('rejects when the script fails to load', async () => {
      const outcome = riskIdFor(stytch());
      await vi.waitFor(() => expect(stytchScripts()).toHaveLength(1));
      stytchScripts()[0]!.dispatchEvent(new Event('error'));
      await expect(outcome).rejects.toBeDefined();
    });

    it('rejects after the time cap when GetTelemetryID never answers', async () => {
      vi.useFakeTimers();
      win.GetTelemetryID = () => new Promise(() => undefined);

      const outcome = riskIdFor(stytch()).then(
        () => 'resolved',
        () => 'rejected',
      );
      await vi.advanceTimersByTimeAsync(RISK_ID_TIMEOUT_MS + 10);
      await expect(outcome).resolves.toBe('rejected');
    });
  });

  describe('an app without attack protection', () => {
    it('loads nothing when warmed and sends no headers', async () => {
      warmRiskAgents(undefined);
      warmRiskAgents({});

      await expect(riskIdHeaders(undefined)).resolves.toEqual({});
      await expect(riskIdHeaders({})).resolves.toEqual({});
      expect(imported).not.toHaveBeenCalled();
      expect(stytchScripts()).toHaveLength(0);
    });
  });

  describe('the device page headers', () => {
    it('names each listed provider with a fresh id', async () => {
      imported.mockResolvedValue(fingerprintModule().module);
      win.GetTelemetryID = vi.fn(async () => 'stytch-telemetry');

      await expect(
        riskIdHeaders({ fingerprint: { public_key: 'fp-public-key', region: 'us' }, stytch: { public_token: 'stytch-token' } }),
      ).resolves.toEqual({ [FINGERPRINT_EVENT_HEADER_KEY]: 'fp-event-1', [STYTCH_TELEMETRY_HEADER_KEY]: 'stytch-telemetry' });
    });

    it('leaves out a provider that failed, and never rejects', async () => {
      imported.mockRejectedValue(new Error('blocked'));
      win.GetTelemetryID = vi.fn(async () => 'stytch-telemetry');

      await expect(
        riskIdHeaders({ fingerprint: { public_key: 'fp-public-key', region: 'us' }, stytch: { public_token: 'stytch-token' } }),
      ).resolves.toEqual({ [STYTCH_TELEMETRY_HEADER_KEY]: 'stytch-telemetry' });
    });

    it('starts loading the Fingerprint agent when warmed with settings that list it', async () => {
      imported.mockResolvedValue(fingerprintModule().module);
      warmRiskAgents({ fingerprint: { public_key: 'warm-key', region: 'ap' } });
      await vi.waitFor(() => expect(imported).toHaveBeenCalledWith('https://fpjscdn.net/v4/warm-key'));
    });
  });
});
