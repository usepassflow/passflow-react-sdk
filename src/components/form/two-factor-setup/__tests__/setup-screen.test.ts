import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadRecoveryCodes, getTwoFactorRecoveryCodesScreen, recoveryCodesFileText } from '../setup-screen';

describe('recovery codes file', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is a header line, then one code per line', () => {
    expect(recoveryCodesFileText(['AAAA-BBBB', 'CCCC-DDDD'])).toBe(
      'Passflow recovery codes. Each code can be used once to sign in.\n\nAAAA-BBBB\nCCCC-DDDD\n',
    );
  });

  it('is saved through an object URL with the file name, without a request', async () => {
    let blob: Blob | undefined;
    const create = vi.fn((value: Blob) => {
      blob = value;
      return 'blob:codes';
    });
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('passflow-recovery-codes.txt');
      expect(this.href).toBe('blob:codes');
    });

    downloadRecoveryCodes(['AAAA-BBBB']);

    expect(click).toHaveBeenCalledOnce();
    expect(await blob?.text()).toBe(recoveryCodesFileText(['AAAA-BBBB']));
    expect(document.querySelector('a[download]')).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(revoke).toHaveBeenCalledWith('blob:codes');
  });

  it('is what the screen downloads', () => {
    const screen = getTwoFactorRecoveryCodesScreen({ codes: ['AAAA-BBBB'], busy: false, onContinue: () => {} });
    expect(screen.state).toMatchObject({ kind: 'two-factor-recovery-codes', downloadLabel: 'Download' });
  });
});
