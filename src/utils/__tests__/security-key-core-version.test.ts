import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('REQ-1 core dependency for security keys', () => {
  it('declares the security-key release and locks a compatible direct core version', () => {
    const manifest = JSON.parse(readFileSync(resolve('package.json'), 'utf8'));
    const range: string = manifest.dependencies?.['@passflow/core'] ?? manifest.peerDependencies?.['@passflow/core'];
    const [, minor, patch] = range.match(/^\^0\.(\d+)\.(\d+)$/) ?? [];
    expect(Number(minor)).toBeGreaterThanOrEqual(51);

    // Read the direct importer, not an unrelated transitive core entry in the same lockfile.
    const lock: string = readFileSync(resolve('pnpm-lock.yaml'), 'utf8');
    // pnpm writes two-space nested mappings; stop at a sibling before looking for the next key.
    let blocks = lock.split(/^---[ \t]*\r?$/m).map((doc) => doc.split(/\r?\n/).filter((line) => line.trim() !== ''));
    for (const [depth, key] of ['importers', '.', 'dependencies', '@passflow/core'].entries()) {
      const indent = '  '.repeat(depth);
      blocks = blocks.flatMap((block) => {
        const at = block.findIndex((line) =>
          [key, "'" + key + "'", '"' + key + '"'].some((name) => line.trimEnd() === indent + name + ':'),
        );
        if (at < 0) return [];
        const children = block.slice(at + 1);
        const end = children.findIndex((line) => !line.startsWith(indent + '  '));
        return [end < 0 ? children : children.slice(0, end)];
      });
      expect(blocks.length, 'missing importer field: ' + key).toBeGreaterThan(0);
    }
    const dependency = blocks[0].join('\n');
    const specifier = dependency.match(/specifier:\s*['"]?([^'"\s]+)/)?.[1];
    const locked = dependency.match(/version:\s*['"]?0\.(\d+)\.(\d+)(?=['"\s(]|$)/);
    expect(specifier).toBe(range);
    expect(Number(locked?.[1])).toBe(Number(minor));
    expect(Number(locked?.[2])).toBeGreaterThanOrEqual(Number(patch));
  });
});
