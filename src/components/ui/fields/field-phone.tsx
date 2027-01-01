import { getCountryForTimezone } from 'countries-and-timezones';
import { phone } from 'phone';
import {
  type ChangeEvent,
  type ClipboardEvent,
  type FC,
  type InputHTMLAttributes,
  type KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { type CountryIso2, defaultCountries, parseCountry, usePhoneInput } from 'react-international-phone';
import { useOutsideClick } from '@/hooks';
import { cn } from '@/utils';
import { Button, CountryFlag, Icon } from '..';

import '@/styles/index.css';
import 'react-international-phone/style.css';

type TFieldPhone = InputHTMLAttributes<HTMLInputElement> & {
  id: string;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  isError?: boolean;
  className?: string;
  // eslint-disable-next-line react/no-unused-prop-types
  ref?: null;
};

export const FieldPhone: FC<TFieldPhone> = ({
  id,
  name,
  onChange,
  isError = false,
  className = '',
  disabled = false,
  value,
  onPaste,
  ...inputProps
}) => {
  // The number the field opens with; after that the input owns what is typed.
  const [startingValue] = useState(typeof value === 'string' ? value : '');
  const [show, setShow] = useState(false);
  const [filterValue, setFilterValue] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const refWrapper = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (show) searchInputRef.current?.focus();
  }, [show]);

  useOutsideClick(refWrapper, () => {
    setShow(false);
    setFilterValue('');
  });

  const userTZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const userCountry = getCountryForTimezone(userTZ);
  // Set while a country switch is in flight: the hook resets the number to the new dial code, and the form must hear
  // about it.
  const countrySwitchRef = useRef(false);
  const { inputValue, country, setCountry, handlePhoneValueChange, inputRef } = usePhoneInput({
    defaultCountry: userCountry?.id.toLocaleLowerCase() || 'us',
    value: startingValue,
  });

  // The tel input is back once the country list closes: it then reports the new number with a change event of its own.
  useEffect(() => {
    const input = inputRef.current;
    if (show || !countrySwitchRef.current || !input) return;
    const { value: nextValue } = input;
    // React drops an input event whose value it has seen, so it sees an empty one first.
    input.value = '';
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, nextValue);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, [show, inputRef]);

  /** The text as an international number, when it is a whole number of the selected country. */
  const internationalOf = (text: string) =>
    phone(text, { country: country.iso2.toUpperCase(), validateMobilePrefix: false }).phoneNumber;

  const handlePhoneChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (countrySwitchRef.current) {
      countrySwitchRef.current = false;
      onChange(event);
      return;
    }
    const { value: typed, selectionStart } = event.target;
    const { inputType, data } = event.nativeEvent as InputEvent;
    // Autofill (no input type), a paste or a keyboard suggestion brings many characters in one change.
    const cameAtOnce = !inputType || inputType === 'insertFromPaste' || (data?.length ?? 0) > 1;
    if (!cameAtOnce) {
      handlePhoneValueChange(event);
      onChange(event);
      return;
    }
    // Without a "+", the hook would read the first digits of a national number as a dial code.
    const number = typed.trim().startsWith('+') ? typed : (internationalOf(typed) ?? typed);
    const target = { value: number, selectionStart };
    // No `nativeEvent` details: the hook drops an insertion that is not all digits, such as "+1415…".
    handlePhoneValueChange({ target, nativeEvent: {}, preventDefault: () => {} } as ChangeEvent<HTMLInputElement>);
    event.target.value = number;
    onChange(event);
  };

  // A whole number replaces what is in the field; the browser then pastes over the selection.
  const handlePaste = (event: ClipboardEvent<HTMLInputElement>) => {
    onPaste?.(event);
    if (event.defaultPrevented) return;
    const text = event.clipboardData.getData('text').trim();
    if (text.startsWith('+') || internationalOf(text)) event.currentTarget.select();
  };

  const filteredCountries = useMemo(
    () =>
      defaultCountries.filter((defCountry) => {
        const { name: countryName } = parseCountry(defCountry);
        return countryName.toLowerCase().includes(filterValue.toLowerCase());
      }),
    [filterValue],
  );

  const preferredCountries = useMemo(
    () =>
      defaultCountries.filter((defCountry) => {
        const { iso2 } = parseCountry(defCountry);
        return iso2 === userCountry?.id.toLocaleLowerCase();
      }),
    [userCountry?.id],
  );

  const allCountries = useMemo(() => {
    if (filterValue) return filteredCountries;
    const preferredIso = new Set(preferredCountries.map((defCountry) => parseCountry(defCountry).iso2));
    return filteredCountries.filter((defCountry) => !preferredIso.has(parseCountry(defCountry).iso2));
  }, [filterValue, filteredCountries, preferredCountries]);

  const restoreCountryButtonFocus = () => {
    refWrapper.current?.querySelector<HTMLButtonElement>('.passflow-button-show-country')?.focus();
  };

  const handleShow = () => setShow(true);

  const handleClose = (restoreFocus = false) => {
    setShow(false);
    setFilterValue('');
    if (restoreFocus) restoreCountryButtonFocus();
  };

  const handleChangeCountry = (iso2: CountryIso2) => {
    countrySwitchRef.current = true;
    setCountry(iso2);
    handleClose(true);
  };

  const handleOptionKeyDown = (event: KeyboardEvent<HTMLDivElement>, iso2: CountryIso2) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      handleChangeCountry(iso2);
      return;
    }

    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const options = Array.from(refWrapper.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? []);
    const currentIndex = options.indexOf(event.currentTarget);
    const nextIndex =
      event.key === 'ArrowDown' ? Math.min(currentIndex + 1, options.length - 1) : Math.max(currentIndex - 1, 0);
    options[nextIndex]?.focus();
  };

  const renderCountry = (defCountry: (typeof defaultCountries)[number]) => {
    const { name: countryName, dialCode, iso2 } = parseCountry(defCountry);
    return (
      <div
        key={iso2}
        role='option'
        aria-selected={iso2 === country.iso2}
        tabIndex={0}
        title={countryName}
        onClick={() => handleChangeCountry(iso2)}
        onKeyDown={(event) => handleOptionKeyDown(event, iso2)}
        className='passflow-country-search-item'
      >
        <CountryFlag iso2={iso2} className='passflow-country-search-flag' />
        <span className='passflow-country-search-name'>{countryName}</span>
        <span className='passflow-country-search-code'>+{dialCode}</span>
      </div>
    );
  };

  return (
    <div
      ref={refWrapper}
      className={cn(
        'passflow-field-phone-wrapper',
        { 'passflow-field-phone-wrapper--focus': isFocused, 'passflow-field-phone-wrapper--error': isError },
        className,
      )}
    >
      <Button
        type='button'
        variant='clean'
        onClick={() => (show ? handleClose(true) : handleShow())}
        size='big'
        className='passflow-button-show-country'
        disabled={disabled}
        aria-label={`Select country, current ${country.iso2.toUpperCase()}`}
        aria-haspopup='listbox'
        aria-expanded={show}
        aria-controls='passflow-country-options'
      >
        <CountryFlag iso2={country.iso2} />
        <Icon type='general' id='caret-down' size='small' />
      </Button>

      {!show ? (
        <input
          {...inputProps}
          id={id}
          name={name}
          ref={inputRef}
          type='tel'
          value={inputValue}
          disabled={disabled}
          aria-invalid={isError}
          onChange={handlePhoneChange}
          onPaste={handlePaste}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          className='passflow-field-phone-input'
        />
      ) : (
        <div className='passflow-field-country-search-wrapper'>
          <input
            ref={searchInputRef}
            role='combobox'
            aria-label='Search countries'
            aria-expanded='true'
            aria-controls='passflow-country-options'
            aria-autocomplete='list'
            value={filterValue}
            onChange={(event) => setFilterValue(event.target.value)}
            onKeyDown={(event) => {
              // The search is no field of the form around it: Enter must not submit that.
              if (event.key === 'Enter') event.preventDefault();
              if (event.key === 'Escape') handleClose(true);
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                refWrapper.current?.querySelector<HTMLElement>('[role="option"]')?.focus();
              }
            }}
            className='passflow-field-country-search'
            onFocus={() => setIsFocused(true)}
            onBlur={() => setIsFocused(false)}
            placeholder='Search for a country'
          />
          <div className='passflow-field-country-search-icon'>
            <Icon type='general' id='search' size='small' />
          </div>
        </div>
      )}

      <div
        id='passflow-country-options'
        role='listbox'
        tabIndex={-1}
        aria-label='Countries'
        aria-hidden={!show}
        className={cn('passflow-country-search-wrapper', {
          'passflow-country-search-wrapper--show': show,
          'passflow-country-search-wrapper--hidden': !show,
          'passflow-country-search-wrapper--without-preferred': !!filterValue || preferredCountries.length === 0,
        })}
      >
        {filteredCountries.length > 0 ? (
          <>
            <div role='presentation' aria-hidden='true' className='passflow-country-search-sticky-top' />
            {!filterValue && preferredCountries.length > 0 ? (
              <>
                {preferredCountries.map(renderCountry)}
                <div role='presentation' className='passflow-country-search-divider'>
                  All countries
                </div>
              </>
            ) : null}
            {allCountries.map(renderCountry)}
            <div role='presentation' aria-hidden='true' className='passflow-country-search-sticky-bottom' />
          </>
        ) : (
          <div role='presentation' className='passflow-country-search-no-matches'>
            No matches
          </div>
        )}
      </div>
    </div>
  );
};
