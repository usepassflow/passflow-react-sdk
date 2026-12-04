import type { Passflow } from '@passflow/core';

/** What a push device proof is for. Each is bound by the server to its own route. */
export type PushProofUse = 'push_enrol' | 'push_info' | 'push_approve' | 'push_deny';

/** A device proof for `use` over `jti`, or undefined when this browser cannot sign one. Never rejects. */
export type DeviceProofSigner = (use: PushProofUse, jti: string) => Promise<string | undefined>;

export type CorePushStatus = { status: 'pending'; expires_in_seconds?: number } | { status: 'approved' };

/** The core surface push needs, present from the core release that adds it. */
type PushCore = {
  devicePushProof?: (use: PushProofUse, jti: string) => Promise<string | undefined>;
  twoFactor?: { pushStatus?: (challengeId: string) => Promise<CorePushStatus> };
};

/**
 * Signs push device proofs with the key core enrolled for this browser. Without core support, or when core cannot sign
 * (device keys off, no enrolled key), the signer answers undefined.
 */
export const getDeviceProofSigner =
  (passflow: Passflow): DeviceProofSigner =>
  async (use, jti) => {
    const core = passflow as unknown as PushCore;
    if (typeof core.devicePushProof !== 'function') return undefined;
    try {
      return await core.devicePushProof(use, jti);
    } catch {
      return undefined;
    }
  };

/** Core's push status read for the pending sign-in, or undefined when this core has none. */
export const getPushStatusReader = (passflow: Passflow): ((challengeId: string) => Promise<CorePushStatus>) | undefined => {
  const twoFactor = (passflow as unknown as PushCore).twoFactor;
  const read = twoFactor?.pushStatus;
  return typeof read === 'function' ? (challengeId: string) => read.call(twoFactor, challengeId) : undefined;
};

/** The jti of a push_info, push_approve or push_deny proof: base64url(sha256(challengeId + "\n" + number)). */
export const pushChallenge = async (challengeId: string, number = ''): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${challengeId}\n${number}`));
  let text = '';
  for (const byte of new Uint8Array(digest)) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
