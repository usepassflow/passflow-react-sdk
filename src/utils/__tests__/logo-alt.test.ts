import { describe, expect, it } from 'vitest';
import { logoAlt } from '../logo-alt';

describe('logoAlt', () => {
  it.each([
    ['Acme', 'Acme logo'],
    ['  Acme Bank ', 'Acme Bank logo'],
    [undefined, 'Service logo'],
    ['', 'Service logo'],
    ['   ', 'Service logo'],
  ])('names the logo of an app called %j "%s"', (name, alt) => {
    expect(logoAlt(name)).toBe(alt);
  });
});
