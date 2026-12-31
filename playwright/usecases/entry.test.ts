import { describe, expect, test } from 'vitest';
import type { ReferenceEntry, RunnableEntry, Step, Usecase } from './entry';
import { assertEntry, DOCS_BASE, DOCS_SECTIONS, pickServed, SERVED_AS_WRITTEN, SERVED_BASE, SERVER_TESTS_BASE } from './entry';

const docsBase = 'https://docs.usepassflow.com/';
const serverTestsBase = 'https://github.com/usepassflow/passflow/blob/main/test/ui/tests/';

function step(title: string): Step {
  return { title, run: async () => {} };
}

function runnable(): RunnableEntry {
  return {
    id: 'email-sign-in',
    title: 'Sign in with email',
    family: 'sign-in',
    surface: 'sdk',
    description: 'Sign in to an existing account with an email address.',
    summary: 'The user types an email and is signed in.',
    docsSection: 'Authentication',
    docs: `${docsBase}sign-in#email`,
    config: { app: { auth_strategies: ['email'] } },
    mocksFrom: ['signin.spec.ts'],
    mocks: async () => {},
    steps: [step('Enter your email'), step('Continue to the account')],
  };
}

function reference(): ReferenceEntry {
  return {
    id: 'hosted-bank-lock',
    kind: 'reference',
    title: 'Open the hosted bank-lock walk',
    family: 'reference',
    description: 'See how the hosted login handles a locked account.',
    docs: `${docsBase}bank-lock`,
    config: { account: 'The account is locked.' },
    serverTest: `${serverTestsBase}bank-lock.spec.ts`,
  };
}

function withMetadata(entry: Usecase, overrides: Record<string, unknown>): Usecase {
  // Validation also receives plain objects whose metadata may violate the static types.
  return { ...entry, ...overrides } as Usecase;
}

function validationMessage(entry: Usecase): string {
  try {
    assertEntry(entry);
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    if (error instanceof Error) return error.message;
    throw error;
  }
  throw new Error('Expected assertEntry to reject the metadata, but it returned normally.');
}

describe('assertEntry', () => {
  test('accepts a runnable with a 280-character description and anchored docs', () => {
    const entry = { ...runnable(), description: 'a'.repeat(280) };

    expect(assertEntry(entry)).toBeUndefined();
  });

  test('accepts an explicit flow kind and an @-prefixed tag', () => {
    const entry: RunnableEntry = { ...runnable(), kind: 'flow', tags: ['@email'] };

    expect(assertEntry(entry)).toBeUndefined();
  });

  test('accepts a reference without a launch command', () => {
    expect(assertEntry(reference())).toBeUndefined();
  });

  test('accepts a reference with a launch command', () => {
    const entry: ReferenceEntry = { ...reference(), run: 'pnpm exec playwright test --ui bank-lock' };

    expect(assertEntry(entry)).toBeUndefined();
  });

  test.each([
    { label: 'empty', id: '' },
    { label: 'uppercase', id: 'Email-sign-in' },
    { label: 'underscore-separated', id: 'email_sign_in' },
    { label: 'space-separated', id: 'email sign in' },
    { label: 'prefixed with a hyphen', id: '-email-sign-in' },
  ])('rejects an ID that is $label', ({ id }) => {
    expect(validationMessage(withMetadata(runnable(), { id }))).toMatch(/\bid\b/i);
  });

  test.each([
    { label: 'empty', title: '' },
    { label: 'only whitespace', title: ' \t ' },
  ])('rejects a title that is $label', ({ title }) => {
    expect(validationMessage(withMetadata(runnable(), { title }))).toMatch(/\btitle\b/i);
  });

  test.each([
    { label: 'is empty', description: '' },
    { label: 'is only whitespace', description: ' \t ' },
    { label: 'contains a line feed', description: 'First line.\nSecond line.' },
    { label: 'contains a carriage return', description: 'First line.\rSecond line.' },
    { label: 'is 281 characters long', description: 'a'.repeat(281) },
  ])('rejects a description that $label', ({ description }) => {
    expect(validationMessage(withMetadata(runnable(), { description }))).toMatch(/description/i);
  });

  test.each([
    { label: 'is malformed', docs: 'https://[invalid' },
    { label: 'uses HTTP', docs: 'http://docs.usepassflow.com/sign-in' },
    { label: 'uses a lookalike host', docs: 'https://docs.usepassflow.com.example.test/sign-in' },
    { label: 'is the bare docs root', docs: docsBase },
    { label: 'is the docs root with an anchor', docs: `${docsBase}#email` },
    { label: 'resolves to the docs root', docs: `${docsBase}sign-in/..` },
    { label: 'contains a query string', docs: `${docsBase}sign-in?source=usecases#email` },
  ])('rejects a docs link that $label', ({ docs }) => {
    expect(validationMessage(withMetadata(runnable(), { docs }))).toMatch(/docs/i);
  });

  test.each([
    { label: 'a non-empty string', config: { account: 'The account already exists.' } },
    { label: 'an object containing a placeholder client ID', config: { app: { client_id: '<client-id>' } } },
    { label: 'an array containing an item', config: { resources: ['identity provider'] } },
  ])('accepts a config whose only member is $label', ({ config }) => {
    expect(assertEntry(withMetadata(runnable(), { config }))).toBeUndefined();
  });

  test.each([
    { label: 'no members', config: {} },
    { label: 'only an empty string', config: { account: '' } },
    { label: 'only an empty object', config: { app: {} } },
    { label: 'only an empty array', config: { resources: [] } },
    { label: 'a mix of empty members', config: { account: '', app: {}, resources: [] } },
    { label: 'only an object with inherited keys', config: { app: Object.create({ type: 'web' }) } },
  ])('rejects a config with $label', ({ config }) => {
    expect(validationMessage(withMetadata(runnable(), { config }))).toMatch(/config/i);
  });

  test.each([
    {
      label: 'a key containing Secret at the config root',
      config: { account: 'The account already exists.', clientSecretName: '<placeholder>' },
      field: /config|clientSecretName/i,
    },
    {
      label: 'a key containing PRIVATE_KEY in a nested object',
      config: { server: { provider: { PRIVATE_KEY_NAME: '<placeholder>' } } },
      field: /config|PRIVATE_KEY_NAME/i,
    },
    {
      label: 'a key ending in Password inside an array',
      config: { resources: { providers: [{ adminPassword: '<placeholder>' }] } },
      field: /config|adminPassword/i,
    },
  ])('rejects $label even with a placeholder value', ({ config, field }) => {
    expect(validationMessage(withMetadata(runnable(), { config }))).toMatch(field);
  });

  test.each([
    { label: 'a secret live key prefix', exampleValue: 'sk_live_fixture' },
    { label: 'a secret test key prefix', exampleValue: 'sk_test_fixture' },
    { label: 'a public live key prefix', exampleValue: 'pk_live_fixture' },
    { label: 'a public test key prefix', exampleValue: 'pk_test_fixture' },
    { label: 'a JWT shape', exampleValue: 'eyJFixture.payload.signature' },
    { label: 'a PEM header', exampleValue: '-----BEGIN PRIVATE KEY-----\nfixture' },
  ])('rejects $label in a nested config value', ({ exampleValue }) => {
    const config = { resources: { providers: [{ exampleValue }] } };

    expect(validationMessage(withMetadata(runnable(), { config }))).toMatch(/config|exampleValue/i);
  });

  test.each([
    {
      label: 'a token inside a URL',
      config: { url: '<app>/web/reset?token=eyJFixture.payload.signature' },
      field: /config\.url/,
    },
    { label: 'an API key by its name', config: { server: { api_key: '<placeholder>' } }, field: /api_key/ },
  ])('rejects $label', ({ config, field }) => {
    expect(validationMessage(withMetadata(runnable(), { config }))).toMatch(field);
  });

  test('rejects a tag that contains @ but does not start with it', () => {
    const entry = withMetadata(runnable(), { tags: ['@email', 'filter@sign-in'] });

    expect(validationMessage(entry)).toMatch(/tag/i);
  });

  const missingSummary = 'summary is missing: write one plain sentence that says what the video shows';
  const markup = 'summary must be plain text, without markup';

  test.each([
    { label: 'is absent', summary: undefined, problem: missingSummary },
    { label: 'is only whitespace', summary: ' \t ', problem: missingSummary },
    { label: 'contains a line feed', summary: 'First line.\nSecond line.', problem: 'summary must be one line' },
    { label: 'contains a carriage return', summary: 'First line.\rSecond line.', problem: 'summary must be one line' },
    { label: 'contains an HTML tag', summary: 'The user is <b>signed in</b>.', problem: markup },
    { label: 'contains a backtick', summary: 'The user opens `/signin`.', problem: markup },
    { label: 'contains a markdown link', summary: 'The user opens [the form](/signin).', problem: markup },
    { label: 'contains a reference link', summary: 'The user opens [the form][form].', problem: markup },
    { label: 'contains text in single asterisks', summary: 'The user is *signed in*.', problem: markup },
    { label: 'contains bold text', summary: 'The user is **signed in**.', problem: markup },
  ])('rejects a summary that $label', ({ summary, problem }) => {
    expect(validationMessage(withMetadata(runnable(), { summary }))).toBe(`entry email-sign-in: ${problem}`);
  });

  test('accepts a summary with quotes and an apostrophe', () => {
    const entry = { ...runnable(), summary: `The app's page says "You're signed in".` };

    expect(assertEntry(entry)).toBeUndefined();
  });

  test.each(DOCS_SECTIONS)('accepts the docs section %s', (docsSection) => {
    expect(assertEntry({ ...runnable(), docsSection })).toBeUndefined();
  });

  test('rejects a shown flow without a docs section', () => {
    expect(validationMessage(withMetadata(runnable(), { docsSection: undefined }))).toBe(
      `entry email-sign-in: docsSection is missing: name the section of the docs page, one of ${DOCS_SECTIONS.join(', ')}`,
    );
  });

  test('rejects a docs section that is not on the list', () => {
    expect(validationMessage(withMetadata(runnable(), { docsSection: 'Sign in' }))).toBe(
      `entry email-sign-in: docsSection must be one of ${DOCS_SECTIONS.join(', ')}`,
    );
  });

  test('accepts a hidden flow without a docs section, but not without a summary', () => {
    const hidden = withMetadata(runnable(), { docsSection: undefined, hiddenFromDocs: true });

    expect(assertEntry(hidden)).toBeUndefined();
    expect(validationMessage(withMetadata(hidden, { summary: '' }))).toBe(`entry email-sign-in: ${missingSummary}`);
  });

  test('asks a reference for no summary and no docs section', () => {
    const message = validationMessage(withMetadata(reference(), { title: '' }));

    expect(message).toBe('entry hosted-bank-lock: title is empty');
  });

  test('rejects a runnable entry with empty mock provenance', () => {
    const entry = withMetadata(runnable(), { mocksFrom: [] });

    expect(validationMessage(entry)).toMatch(/mocksFrom/i);
  });

  test.each([
    { label: 'no steps', titles: [] },
    { label: 'an empty step title', titles: ['Enter your email', ''] },
    {
      label: 'a title repeated on nonadjacent steps',
      titles: ['Enter your email', 'Continue to the account', 'Enter your email'],
    },
  ])('rejects a runnable entry with $label', ({ titles }) => {
    const entry = withMetadata(runnable(), { steps: titles.map(step) });

    expect(validationMessage(entry)).toMatch(/step/i);
  });

  test.each([
    {
      label: 'another repository',
      serverTest: 'https://github.com/example/passflow/blob/main/test/ui/tests/bank-lock.spec.ts',
    },
    {
      label: 'a directory outside the server UI tests',
      serverTest: 'https://github.com/usepassflow/passflow/blob/main/test/unit/bank-lock.spec.ts',
    },
  ])('rejects a reference link pointing to $label', ({ serverTest }) => {
    expect(validationMessage(withMetadata(reference(), { serverTest }))).toMatch(/serverTest/i);
  });

  test('throws one Error with the exact entry prefix and all invalid fields', () => {
    const entry = withMetadata(runnable(), {
      title: '',
      description: '',
      docs: docsBase,
      config: {},
      mocksFrom: [],
    });

    const message = validationMessage(entry);

    expect(message).toMatch(/^entry email-sign-in:/);
    for (const field of ['title', 'description', 'docs', 'config', 'mocksFrom']) {
      expect(message).toMatch(new RegExp(`\\b${field}\\b`, 'i'));
    }
  });
});

const allServedFields = {
  type: 'web',
  auth_strategies: ['email'],
  force_passwordless_login: true,
  pkce_enabled: false,
  security_keys: ['sign_in'],
  registration_allowed: true,
  passwordless_registration_allowed: false,
  anonymous_registration_allowed: false,
  fim_merge_by_email_allowed: true,
};

describe('pickServed', () => {
  test('returns all nine allowed fields unchanged, omitting unrelated settings', () => {
    const input = { ...allServedFields, active: true, two_factor_settings: { required: true } };

    expect(pickServed(input)).toStrictEqual(allServedFields);
  });

  test('preserves present empty and false values without filling absent fields', () => {
    const input = { auth_strategies: [], registration_allowed: false, custom: 'ignored' };

    expect(pickServed(input)).toStrictEqual({ auth_strategies: [], registration_allowed: false });
  });

  test('returns an empty record when no allowed fields are present', () => {
    expect(pickServed({ active: true })).toStrictEqual({});
  });
});

describe('use case metadata constants', () => {
  test('lists exactly the documented served-as-written fields', () => {
    const expected = Object.keys(allServedFields);

    expect(SERVED_AS_WRITTEN).toHaveLength(expected.length);
    expect(new Set(SERVED_AS_WRITTEN)).toEqual(new Set(expected));
  });

  test('provides the documented active, PKCE and passwordless defaults', () => {
    expect(SERVED_BASE).toMatchObject({
      active: true,
      pkce_enabled: false,
      force_passwordless_login: false,
    });
  });

  test('publishes the exact docs and server UI test prefixes', () => {
    expect(DOCS_BASE).toBe(docsBase);
    expect(SERVER_TESTS_BASE).toBe(serverTestsBase);
  });
});
