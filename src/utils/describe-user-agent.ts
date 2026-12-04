export type UserAgentDescription = { name: string; platform: string };

// Order matters: Edge, Opera and Samsung Internet also say "Chrome", and Chrome also says "Safari".
const BROWSERS: readonly [RegExp, string][] = [
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\/|Chromium\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];

// Order matters: iOS and iPadOS say "like Mac OS X", Android says "Linux", ChromeOS says "X11".
const PLATFORMS: readonly [RegExp, string][] = [
  [/iPhone|iPad|iPod/, 'iOS'],
  [/Android/, 'Android'],
  [/CrOS/, 'ChromeOS'],
  [/Windows/, 'Windows'],
  [/Mac OS X|Macintosh/, 'macOS'],
  [/Linux/, 'Linux'],
];

const match = (ua: string, rules: readonly [RegExp, string][], fallback: string): string =>
  rules.find(([pattern]) => pattern.test(ua))?.[1] ?? fallback;

/** The browser and operating system a user agent string names, for a device list. */
export const describeUserAgent = (ua?: string): UserAgentDescription => ({
  name: match(ua ?? '', BROWSERS, 'Unknown browser'),
  platform: match(ua ?? '', PLATFORMS, 'Unknown platform'),
});
