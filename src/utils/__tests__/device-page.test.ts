import { describe, expect, it } from 'vitest';
import { devicePageBase, isDevicePagePath } from '../device-page';

describe('the device page path', () => {
  it.each([
    ['/oidc/device', true, '/oidc/device'],
    ['/oidc/device/', true, '/oidc/device'],
    ['/oidc/device//', true, '/oidc/device'],
    ['/x/oidc/device', true, '/x/oidc/device'],
    ['/x/y/oidc/device/', true, '/x/y/oidc/device'],
    ['/oidc/devices', false, '/oidc/device'],
    ['/oidc/device/info', false, '/oidc/device'],
    ['/xoidc/device', false, '/oidc/device'],
    ['/', false, '/oidc/device'],
    // Requests built on this path would go to another host.
    ['//evil.example/oidc/device', true, '/oidc/device'],
  ])('%s: device page %s, requests under %s', (pathname, isDevicePage, base) => {
    expect(isDevicePagePath(pathname)).toBe(isDevicePage);
    expect(devicePageBase(pathname)).toBe(base);
  });

  it('uses the root path when there is no path', () => {
    expect(devicePageBase()).toBe('/oidc/device');
  });
});
