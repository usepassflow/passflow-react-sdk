import type { TwoFactorTrustedDevice } from '@passflow/core';
import { useCallback, useState } from 'react';
import { serverErrorStatusFrom } from '@/utils/auth-error';
import { useIsomorphicLayoutEffect } from './use-isomorphic-layout-effect';
import { usePassflow } from './use-passflow';

/**
 * A trusted device as the server sends it. Core's type has no `trusted` flag,
 * but core passes the server's object through, so the flag is there when the
 * server sends it.
 */
export type TrustedDevice = TwoFactorTrustedDevice & { trusted?: boolean };

/** How far the last `revokeAll` got: `revoked` of the `total` devices it started with. */
export type TrustedDevicesRevokeAllResult = { revoked: number; total: number };

export type UseTrustedDevicesProps = () => {
  /** The devices the signed-in user trusted to skip the second factor on this app. */
  data: TrustedDevice[];
  refetch: () => Promise<TrustedDevice[] | null>;
  /**
   * Revokes one device; its next sign-in asks for the second factor again.
   * On success the device leaves `data` without a refetch.
   *
   * @returns true when the server revoked it
   */
  revoke: (deviceId: string) => Promise<boolean>;
  /**
   * Revokes every device in `data`, one request per device, one after another:
   * the server has no revoke-all route. Each device leaves `data` as the server
   * revokes it; a device the server no longer knows (404) counts as revoked.
   * Any other failure stops the loop and keeps its error in `revokeError`.
   * Either way the list is read again at the end, so a device removed
   * elsewhere leaves no stale row.
   *
   * @returns true when every device was revoked
   */
  revokeAll: () => Promise<boolean>;
  /** The device being revoked, `'all'` during `revokeAll`, or null. */
  revokingId: string | 'all' | null;
  /** Why the last revoke failed; cleared when the next one starts. */
  revokeError: unknown | null;
  /** The count of the last `revokeAll`; null after a single `revoke` and before any `revokeAll`. */
  revokeAllResult: TrustedDevicesRevokeAllResult | null;
  /** The list is being read. A revoke does not set it. */
  isLoading: boolean;
  /** The list could not be read. A failed revoke sets `revokeError` instead. */
  isError: boolean;
  errorMessage: string;
};

/**
 * Hook to list and revoke the signed-in user's trusted devices
 */
export const useTrustedDevices: UseTrustedDevicesProps = () => {
  const passflow = usePassflow();
  const [data, setData] = useState<TrustedDevice[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isError, setIsError] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [revokingId, setRevokingId] = useState<string | 'all' | null>(null);
  const [revokeError, setRevokeError] = useState<unknown | null>(null);
  const [revokeAllResult, setRevokeAllResult] = useState<TrustedDevicesRevokeAllResult | null>(null);

  const fetch = useCallback(async (): Promise<TrustedDevice[] | null> => {
    setIsLoading(true);
    setIsError(false);
    setErrorMessage('');
    try {
      const devices: TrustedDevice[] = await passflow.getTrustedDevices();
      setData(devices);
      return devices;
    } catch (e) {
      setIsError(true);
      setErrorMessage((e as Error).message);
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [passflow]);

  const revokeOne = useCallback(
    async (deviceId: string): Promise<boolean> => {
      try {
        await passflow.revokeTrustedDevice(deviceId);
        setData((devices) => devices.filter((device) => device.id !== deviceId));
        return true;
      } catch (e) {
        setRevokeError(e);
        return false;
      }
    },
    [passflow],
  );

  const revoke = useCallback(
    async (deviceId: string): Promise<boolean> => {
      setRevokingId(deviceId);
      setRevokeError(null);
      setRevokeAllResult(null);
      try {
        return await revokeOne(deviceId);
      } finally {
        setRevokingId(null);
      }
    },
    [revokeOne],
  );

  const revokeAll = useCallback(async (): Promise<boolean> => {
    setRevokingId('all');
    setRevokeError(null);
    setRevokeAllResult(null);
    const total = data.length;
    let revoked = 0;
    let failed = false;
    for (const device of data) {
      try {
        await passflow.revokeTrustedDevice(device.id);
      } catch (e) {
        if (serverErrorStatusFrom(e) !== 404) {
          setRevokeError(e);
          failed = true;
          break;
        }
      }
      setData((devices) => devices.filter((d) => d.id !== device.id));
      revoked += 1;
    }
    setRevokeAllResult({ revoked, total });
    setRevokingId(null);
    // The read touches neither `revokeError` nor `revokeAllResult`.
    await fetch();
    return !failed;
  }, [data, passflow, fetch]);

  useIsomorphicLayoutEffect(() => {
    void fetch();
  }, [fetch]);

  return {
    data,
    refetch: fetch,
    revoke,
    revokeAll,
    revokingId,
    revokeError,
    revokeAllResult,
    isLoading,
    isError,
    errorMessage,
  };
};
