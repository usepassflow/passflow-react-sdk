import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it.each(['bank-lock-keys-card', 'bank-lock-request-card'])('the README shows %s.tsx as it is type-checked', (name) => {
  const example = readFileSync(`tests/consumer-types/src/${name}.tsx`, 'utf8');

  expect(readFileSync('README.md', 'utf8')).toContain(`\`\`\`tsx\n${example}\`\`\``);
});
