import type { TwoFactorSetupResponse } from '@passflow/core';
import { describe, expect, it, vi } from 'vitest';
import type { UseTwoFactorEnrollmentReturn } from '@/hooks/use-two-factor-enrollment';
import { getTwoFactorEnrollmentScreenProps } from '../screen';

type Screen = UseTwoFactorEnrollmentReturn['screen'];

const enrollment = (screen: Screen, accountHint?: string): UseTwoFactorEnrollmentReturn => ({
  screen,
  accountHint,
  read: vi.fn(),
  sendLink: vi.fn(),
  begin: vi.fn(),
  confirm: vi.fn(),
  finish: vi.fn(),
  end: vi.fn(),
  complete: vi.fn(),
});

const accountOf = (screen: Screen, hint?: string) =>
  getTwoFactorEnrollmentScreenProps(enrollment(screen, hint), vi.fn())?.chrome.account;

const setupData = { secret: 'S', qr_code: '', qr_code_url: '' } as unknown as TwoFactorSetupResponse;

describe('enrolment screen account line', () => {
  it.each<Screen>([
    { kind: 'email_link', sent: false, sends: 0, busy: false },
    { kind: 'direct', step: 'start', data: null, codes: [], busy: false },
    { kind: 'direct', step: 'code', data: setupData, codes: [], busy: false },
    { kind: 'direct', step: 'codes', data: setupData, codes: ['A1B2-C3D4'], busy: false },
  ])('names the account on the $kind setup screen', (screen) => {
    expect(accountOf(screen, 'h***@example.com')).toEqual({ prompt: 'Signing in as', hint: 'h***@example.com' });
  });

  it('shows no account line when the server sends no hint', () => {
    expect(accountOf({ kind: 'email_link', sent: false, sends: 0, busy: false })).toBeUndefined();
  });

  it.each<Screen>([{ kind: 'unavailable' }, { kind: 'ended', message: 'Over' }, { kind: 'finished' }])(
    'keeps the $kind status screen without it',
    (screen) => {
      expect(accountOf(screen, 'h***@example.com')).toBeUndefined();
    },
  );
});
