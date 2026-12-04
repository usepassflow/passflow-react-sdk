import { describe, expect, it } from 'vitest';
import { describeUserAgent } from '@/utils/describe-user-agent';

// REQ-TD-2: each device shows a name (browser) and platform (OS) derived from its user agent.
const cases: Array<[string, string, { name: string; platform: string }]> = [
  [
    'Chrome on macOS',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    { name: 'Chrome', platform: 'macOS' },
  ],
  [
    'Safari on iOS (iPhone)',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    { name: 'Safari', platform: 'iOS' },
  ],
  [
    'Safari on macOS',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
    { name: 'Safari', platform: 'macOS' },
  ],
  [
    'Edge on Windows',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
    { name: 'Edge', platform: 'Windows' },
  ],
  [
    'Chrome on Windows',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    { name: 'Chrome', platform: 'Windows' },
  ],
  [
    'Firefox on Linux',
    'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
    { name: 'Firefox', platform: 'Linux' },
  ],
  [
    'Samsung Internet on Android',
    'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
    { name: 'Samsung Internet', platform: 'Android' },
  ],
  [
    'Chrome on Android',
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    { name: 'Chrome', platform: 'Android' },
  ],
  [
    'Opera on Windows',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0',
    { name: 'Opera', platform: 'Windows' },
  ],
  [
    'Chrome on ChromeOS',
    'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    { name: 'Chrome', platform: 'ChromeOS' },
  ],
];

describe('describeUserAgent', () => {
  for (const [label, ua, expected] of cases) {
    it(`names ${label}`, () => {
      expect(describeUserAgent(ua)).toEqual(expected);
    });
  }

  it('names an iPad as Safari on iOS or iPadOS', () => {
    const result = describeUserAgent(
      'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    );
    expect(result.name).toBe('Safari');
    expect(['iOS', 'iPadOS']).toContain(result.platform);
  });

  it('falls back when there is no user agent', () => {
    expect(describeUserAgent(undefined)).toEqual({ name: 'Unknown browser', platform: 'Unknown platform' });
    expect(describeUserAgent()).toEqual({ name: 'Unknown browser', platform: 'Unknown platform' });
    expect(describeUserAgent('')).toEqual({ name: 'Unknown browser', platform: 'Unknown platform' });
  });

  it('falls back on garbage', () => {
    expect(describeUserAgent('curl/8.4.0')).toEqual({ name: 'Unknown browser', platform: 'Unknown platform' });
    expect(describeUserAgent('Mozilla/5.0')).toEqual({ name: 'Unknown browser', platform: 'Unknown platform' });
    expect(describeUserAgent('%%%%%%%')).toEqual({ name: 'Unknown browser', platform: 'Unknown platform' });
  });
});
