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

  it('has the codes as the screen shows and copies them, in groups of four', async () => {
    let blob: Blob | undefined;
    const createObjectURL = (value: Blob) => {
      blob = value;
      return 'blob:codes';
    };
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const writeText = vi.fn();
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const codes = ['ABCDEFGHJKMNPQRS', 'ABCDEFGHJK', 'ABCD-EFGH-JKMN'];
    const shown = ['ABCD-EFGH-JKMN-PQRS', 'ABCD-EFGH-JK', 'ABCD-EFGH-JKMN'];

    const { state } = getTwoFactorRecoveryCodesScreen({ codes, busy: false, onContinue: () => {} });
    if (state.kind !== 'two-factor-recovery-codes') throw new Error(state.kind);
    state.onCopy();
    state.onDownload?.();
    vi.unstubAllGlobals();

    expect(state.codes).toEqual(shown);
    expect(writeText).toHaveBeenCalledWith(shown.join('\n'));
    expect(await blob?.text()).toBe(recoveryCodesFileText(shown));
    expect(codes[0]).toBe('ABCDEFGHJKMNPQRS');
  });

  it('is what the screen downloads', () => {
    const screen = getTwoFactorRecoveryCodesScreen({ codes: ['AAAA-BBBB'], busy: false, onContinue: () => {} });
    expect(screen.state).toMatchObject({ kind: 'two-factor-recovery-codes', downloadLabel: 'Download' });
  });
});
