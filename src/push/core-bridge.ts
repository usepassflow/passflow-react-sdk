import type { DevicePushProofUse, Passflow } from '@passflow/core';

/** The jti of a push_info, push_approve or push_deny proof: base64url(sha256(challengeId + "\n" + number)). */
export { pushChallengeOf as pushChallenge } from '@passflow/core';

/** A device proof for `use` over `jti`, or undefined when this browser cannot sign one. Never rejects. */
export type DeviceProofSigner = (use: DevicePushProofUse, jti: string) => Promise<string | undefined>;

/**
 * Signs push device proofs with the key core enrolled for this browser. When core cannot sign (device keys off, no
 * enrolled key, or the browser's key store fails), the signer answers undefined.
 */
export const getDeviceProofSigner =
  (passflow: Passflow): DeviceProofSigner =>
  async (use, jti) => {
    try {
      return await passflow.devicePushProof(use, jti);
    } catch {
      return undefined;
    }
  };
