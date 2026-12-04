import { createHash, webcrypto } from 'node:crypto';
import type { Passflow } from '@passflow/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getDeviceProofSigner, getPushStatusReader, pushChallenge } from '../core-bridge';

const core = (fields: object) => fields as Passflow;
describe('REQ-2 public core bridge', () => {
  afterEach(() => vi.unstubAllGlobals());
  it.each(['482190', '000001', undefined])('binds the id and number (%s) with a newline', async (number) => {
    vi.stubGlobal('crypto', webcrypto);
    expect(await pushChallenge('c1', number)).toBe(
      createHash('sha256')
        .update('c1\n' + (number ?? ''))
        .digest('base64url'),
    );
  });
  it.each(['push_info', 'push_deny', 'push_approve', 'push_enrol'] as const)(
    'preserves the purpose %s and challenge',
    async (use) => {
      const signer = getDeviceProofSigner(
        core({ devicePushProof: async (purpose: string, id: string) => purpose + ':' + id }),
      );
      await expect(signer(use, 'unique')).resolves.toBe(use + ':unique');
    },
  );
  it.each([
    {},
    { devicePushProof: async () => undefined },
    {
      devicePushProof: async () => {
        throw Error();
      },
    },
  ])('fails closed without a usable proof', async (fields) => {
    await expect(getDeviceProofSigner(core(fields))('push_info', 'id')).resolves.toBeUndefined();
  });
  it('exposes no reader on old cores and reads the specified challenge on supported cores', async () => {
    expect(getPushStatusReader(core({ twoFactor: {} }))).toBeUndefined();
    const read = getPushStatusReader(
      core({ twoFactor: { pushStatus: async (id: string) => ({ status: id === 'c1' ? 'approved' : 'pending' }) } }),
    );
    await expect(read?.('c1')).resolves.toEqual({ status: 'approved' });
  });
});
