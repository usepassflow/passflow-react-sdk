import { type FC, type FormEvent, useEffect, useRef, useState } from 'react';
import { twoFactorResendLabel, twoFactorUseAnotherWayLabel, twoFactorUseAnotherWayPrompt } from '@/utils/auth-error';
import { withoutSpaces } from '@/utils/recovery-code';
import { Button } from '../button';
import { FieldOtp } from '../fields/field-otp';
import { FieldText } from '../fields/field-text';
import { LoginAlert } from '../login-screen';
import { LoginTwoFactorAlternate } from '../login-screen/shared';
import { UpgradeFactorList } from './factor-list';
import { upgradeCodeNoticeText } from './state-mapping';
import type { UpgradeDialogChallengeState, UpgradeFactorType } from './types';

const CODE_FIELD_ID = 'passflow-upgrade-code';
const CODE_ERROR_ID = 'passflow-upgrade-code-error';
const CODE_NOTE_ID = 'passflow-upgrade-code-note';
const CODE_LABEL = 'Verification code';

/**
 * The collecting view: the suggested factor, its input affordance (code boxes
 * for a one-time code and a text field for a recovery code, as at sign-in), the line
 * about the code that was sent, the alternatives toggle, and the terminal
 * controls.
 *
 * Selection is reported through `onSelectFactor` before `onSubmit` ever fires —
 * architecture §13.2's late-join boundary is factor selection, not submission,
 * so the controller must learn of the choice while the user is still typing.
 * Every pick is reported; this view keeps no record of what it reported, so a
 * row is never a dead click.
 */
export const UpgradeChallengeView: FC<UpgradeDialogChallengeState> = ({
  factors,
  selected,
  busy = false,
  error,
  errorAbout = 'code',
  showAlternatives = false,
  submitLabel = 'Verify',
  cancelLabel = 'Cancel',
  alternativesPrompt = twoFactorUseAnotherWayPrompt,
  alternativesLabel = twoFactorUseAnotherWayLabel,
  testId,
  codeNotice,
  onResend,
  onSelectFactor,
  onToggleAlternatives,
  onSubmit,
  onCancel,
}) => {
  const [code, setCode] = useState('');

  const active = factors.find((factor) => factor.type === selected) ?? factors[0];
  // The code contract travels WITH the factor (§H12): length, charset and
  // autofill are the factor's own statement, never this component's guess. A
  // six-character cap applied to every factor truncated a 12-character recovery
  // code into a guaranteed rejection.
  const codeContract = active?.input === 'code' ? active.code : undefined;
  const needsCode = codeContract !== undefined;
  // Boxes take the whole code, as at sign-in; a recovery code is checked by the server, so any text goes.
  const codeReady = codeContract?.entry === 'boxes' ? code.length === codeContract.maxLength : code.trim().length > 0;
  const hasAlternatives = factors.length > 1;
  // While a code is being asked for, the answer waits: the typed code stays in the field.
  const sending = codeNotice?.kind === 'sending' || codeNotice?.kind === 'requesting';
  const note = codeNotice ? upgradeCodeNoticeText(codeNotice) : null;
  // A refused request for a new code says nothing about the code in the field.
  const codeError = Boolean(error) && errorAbout === 'code';
  const described = [note ? CODE_NOTE_ID : undefined, codeError ? CODE_ERROR_ID : undefined].filter(Boolean).join(' ');
  const boxes = codeContract?.entry === 'boxes';

  // As on the emailed-code sign-in screen, the boxes empty when the code in them is spent: a verify that ended with a
  // wrong code, or a new code that was sent. Compared during render, so the stale code is never drawn beside the news.
  // A refused or unchanged resend keeps the code, which still works.
  const [seen, setSeen] = useState({ busy, codeError, notice: codeNotice?.kind });
  if (seen.busy !== busy || seen.codeError !== codeError || seen.notice !== codeNotice?.kind) {
    const wrongCode = seen.busy && !busy && codeError;
    const newCode = codeNotice?.kind === 'resent' && seen.notice !== 'resent';
    setSeen({ busy, codeError, notice: codeNotice?.kind });
    if (boxes && (wrongCode || newCode)) setCode('');
  }

  // The field is locked while a verify or a request for a new code runs; typing continues in it once either ends.
  const locked = busy || sending;
  const wasLocked = useRef(false);
  useEffect(() => {
    if (wasLocked.current && !locked) document.getElementById(CODE_FIELD_ID)?.focus();
    wasLocked.current = locked;
  }, [locked]);

  // The last digit submits the code, once: the boxes report a full code again when it is retyped, never twice for one
  // typing.
  const autoSubmitted = useRef<string | null>(null);

  const changeCode = (value: string) => {
    autoSubmitted.current = null;
    setCode(value);
  };

  const choose = (factor: UpgradeFactorType) => {
    changeCode('');
    onSelectFactor(factor);
  };

  const submit = (value: string) => {
    if (!active || busy || sending) return;
    const trimmed = withoutSpaces(value);
    if (needsCode && !(boxes ? trimmed.length === codeContract.maxLength : trimmed.length > 0)) return;
    onSelectFactor(active.type);
    onSubmit(needsCode ? trimmed : undefined);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submit(code);
  };

  const handleComplete = (value: string) => {
    if (autoSubmitted.current === value) return;
    autoSubmitted.current = value;
    submit(value);
  };

  const handleResend = () => {
    if (busy || sending) return;
    onResend?.();
  };

  return (
    <form className='passflow-upgrade-dialog__form' data-testid={testId} aria-busy={busy} onSubmit={handleSubmit} noValidate>
      {active ? (
        <div className='passflow-upgrade-dialog__factor'>
          <span className='passflow-upgrade-dialog__factor-label'>{active.label}</span>
          {active.hint ? <span className='passflow-upgrade-dialog__factor-hint'>{active.hint}</span> : null}
        </div>
      ) : null}

      {codeContract ? (
        <div className='passflow-upgrade-dialog__field'>
          {codeContract.entry === 'boxes' ? (
            <FieldOtp
              id={CODE_FIELD_ID}
              name='upgrade_code'
              length={codeContract.maxLength}
              value={code}
              onChange={changeCode}
              onComplete={handleComplete}
              state={busy ? 'disabled' : codeError ? 'error' : 'default'}
              label={CODE_LABEL}
              describedBy={described || undefined}
              testId='upgrade-dialog-code'
            />
          ) : (
            <>
              <label htmlFor={CODE_FIELD_ID} className='passflow-field-label'>
                {CODE_LABEL}
              </label>
              <FieldText
                id={CODE_FIELD_ID}
                name='upgrade_code'
                type='text'
                inputMode={codeContract.inputMode}
                autoComplete={codeContract.autoComplete}
                autoCorrect='off'
                autoCapitalize={codeContract.autoCapitalize}
                spellCheck={false}
                maxLength={codeContract.maxLength}
                value={code}
                disabled={busy}
                isError={codeError}
                aria-invalid={codeError}
                aria-describedby={described || undefined}
                data-testid='upgrade-dialog-code'
                onChange={(event) => changeCode(event.target.value)}
              />
            </>
          )}
          <p
            id={CODE_NOTE_ID}
            role='status'
            className='passflow-upgrade-dialog__code-note'
            data-testid='upgrade-dialog-code-note'
          >
            {note}
          </p>
        </div>
      ) : null}

      <LoginAlert id={CODE_ERROR_ID} message={error} layout='banner' />

      <div className='passflow-upgrade-dialog__actions'>
        <Button
          size='big'
          variant='primary'
          type='submit'
          disabled={busy || sending || !active || (needsCode && !codeReady)}
          data-testid='upgrade-dialog-submit'
        >
          {busy ? 'Verifying…' : submitLabel}
        </Button>
        {needsCode && onResend ? (
          <Button
            size='big'
            variant='clean'
            type='button'
            aria-disabled={busy || sending}
            data-testid='upgrade-dialog-resend'
            onClick={handleResend}
          >
            {sending ? 'Sending…' : twoFactorResendLabel}
          </Button>
        ) : null}
        {hasAlternatives ? (
          <LoginTwoFactorAlternate
            prompt={alternativesPrompt}
            label={alternativesLabel}
            disabled={busy}
            expanded={showAlternatives}
            testId='upgrade-dialog-alternatives'
            onClick={onToggleAlternatives}
          />
        ) : null}
        {showAlternatives && hasAlternatives ? (
          <UpgradeFactorList factors={factors} selected={selected} disabled={busy} onSelect={choose} />
        ) : null}
        <Button size='big' variant='clean' type='button' data-testid='upgrade-dialog-cancel' onClick={onCancel}>
          {cancelLabel}
        </Button>
      </div>
    </form>
  );
};
