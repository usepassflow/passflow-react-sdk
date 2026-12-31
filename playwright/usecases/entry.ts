import type { Page } from '@playwright/test';
import appSettingsDefault from '../tests/responses/app-settings-default.json';

export const DOCS_BASE = 'https://docs.usepassflow.com/';
export const SERVER_TESTS_BASE = 'https://github.com/usepassflow/passflow/blob/main/test/ui/tests/';

/**
 * The /app/settings fields the server copies from the app unchanged (server src/web/api/app_settings.go). For these,
 * config.app must equal what the page was served: the runner checks it.
 */
export const SERVED_AS_WRITTEN = [
  'type',
  'auth_strategies',
  'force_passwordless_login',
  'pkce_enabled',
  'security_keys',
  'registration_allowed',
  'passwordless_registration_allowed',
  'anonymous_registration_allowed',
  'fim_merge_by_email_allowed',
] as const;

/** The SERVED_AS_WRITTEN fields present in `from`. */
export const pickServed = (from: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(SERVED_AS_WRITTEN.filter((key) => key in from).map((key) => [key, from[key]]));

/** The base /app/settings body serveApp serves; config.app overrides its SERVED_AS_WRITTEN fields. */
export const SERVED_BASE: Record<string, unknown> = {
  ...appSettingsDefault,
  login_app_theme: { ...appSettingsDefault.login_app_theme, application_name: 'Acme Portal' },
  active: true,
  pkce_enabled: false,
  force_passwordless_login: false,
};

export type Surface = 'sdk' | 'hosted';
export type Family =
  | 'sign-in'
  | 'sign-up'
  | 'password'
  | 'federated'
  | 'sso'
  | 'second-factor'
  | 'enrolment'
  | 'protection'
  | 'push'
  | 'hosted'
  | 'account'
  | 'reference';

/** The sections of the docs page of the videos. A new section is one more name here. */
export const DOCS_SECTIONS = ['Authentication', 'Apps and hosted login', 'OAuth and OIDC', 'Tenants'] as const;
export type DocsSection = (typeof DOCS_SECTIONS)[number];

export type DocsUrl = `https://docs.usepassflow.com/${string}`;

/** What turns the flow on, as the people who set it write it. Placeholder ids only, never a secret. */
export type UsecaseConfig = {
  /**
   * Writable app fields as an admin sets them, by their server names: auth_strategies, two_factor_settings,
   * cli_settings, oidc_settings, security_keys, … Fields in SERVED_AS_WRITTEN are checked against the served
   * /app/settings, and `screens` is served with the demo's address in place of `<app>`. The rest are documentation,
   * because that endpoint never serves them.
   */
  app?: Record<string, unknown>;
  /** Server-wide YAML settings written as JSON (login_web_app.default, federated.<provider>.key). Documentation. */
  server?: Record<string, unknown>;
  /** Other objects the flow needs, by resource, here or at a provider: { idp_connections: [...] }. Documentation. */
  resources?: Record<string, unknown>;
  /** React props by component, matching the demo host page the entry opens. Documentation. */
  props?: Record<string, Record<string, unknown>>;
  /** The URL the flow starts on, as an admin or app would link it. */
  url?: string;
  /**
   * One line: the condition the flow needs that no setting controls (an account state, or a resource's status), with
   * the server rule that decides it.
   */
  account?: string;
};

export type Step = {
  /** Human words, imperative: "Type the email and password". Unique within the entry. */
  title: string;
  /**
   * Acts in the browser only (never installs routes on the fixture page), then ends with a web-first expect on the
   * screen the step lands on. Returns the page to screenshot when that is not the fixture page (a second browser).
   */
  run: (page: Page) => Promise<Page | void>;
};

type Common = {
  /** kebab-case, equals the file name without its number and .usecase.ts, unique across the use cases. */
  id: string;
  /** The test title in the sidebar. It is also on the video, its poster and the docs page of the videos. */
  title: string;
  family: Family;
  /** One line, plain words, at most 280 characters (UI mode drops newlines and renders no markdown). */
  description: string;
  /** A full URL with a path below the docs root. */
  docs: DocsUrl;
  config: UsecaseConfig;
  /** Extra filter chips, e.g. ['@passkey']. */
  tags?: `@${string}`[];
};

export type RunnableEntry = Common & {
  kind?: 'flow';
  surface: Surface;
  /** One line of plain text: what the video shows. The docs show it under the video. */
  summary: string;
  /** The section of the flow on the docs page of the videos. Required unless hiddenFromDocs is set. */
  docsSection?: DocsSection;
  /** Keeps the flow off the docs page of the videos. */
  hiddenFromDocs?: true;
  /** The flow works only on a server of one's own. The address bar of its video shows that server; nothing else reads it. */
  ownServer?: true;
  /** Existing specs and helpers the mocks come from, e.g. ['signin.spec.ts', 'email-verification.helpers.ts']. */
  mocksFrom: string[];
  /**
   * Installs the routes only, ending with serveApp(page, config.app, derived?). Resets any module variable the entry
   * keeps, so a re-run or a retry starts clean. Browser state a flow needs first (a device key, a session) is a step
   * titled "Prerequisite: …", so it shows in the timeline.
   */
  mocks: (page: Page, config: UsecaseConfig) => Promise<void>;
  steps: readonly [Step, ...Step[]];
};

export type ReferenceEntry = Common & {
  kind: 'reference';
  family: 'reference';
  /** Where the flow is tested for real: a usepassflow/passflow test/ui spec. */
  serverTest: `${typeof SERVER_TESTS_BASE}${string}`;
  /** The command that opens the real walk in a usepassflow/passflow checkout, when that repo has one. */
  run?: string;
};

export type Usecase = RunnableEntry | ReferenceEntry;

const DESCRIPTION_LIMIT = 280;
const MARKUP = /[<>`*]|\]\(|\]\[/;
// `screens` names the paths of two flows `forgot_password` and `reset_password`.
const SECRET_KEY = /secret|private_key|api_?key|(?<!forgot_|reset_)password$/i;
const CREDENTIAL_SHAPES = [/\b(sk|pk)_(live|test)_/, /\beyJ[\w-]+\.[\w-]+\./, /-----BEGIN /];

const isFilled = (value: unknown): boolean =>
  typeof value === 'string'
    ? value.trim() !== ''
    : typeof value === 'object' && value !== null && Object.keys(value).length > 0;

const docsProblem = (docs: string): string | undefined => {
  if (!docs?.startsWith(DOCS_BASE) || !URL.canParse(docs)) return `docs must be a URL under ${DOCS_BASE}`;
  const url = new URL(docs);
  if (url.search) return 'docs must have no query string';
  if (url.pathname === '/') return 'docs must name a page, not the docs root';
  return undefined;
};

/** Every key or value in the config, at any depth, that looks like a secret. */
const secretProblems = (value: unknown, path: string): string[] => {
  if (typeof value === 'string') {
    return CREDENTIAL_SHAPES.some((shape) => shape.test(value)) ? [`${path} looks like a real credential`] : [];
  }
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) => [
    ...(SECRET_KEY.test(key) ? [`${path}.${key} names a secret`] : []),
    ...secretProblems(child, `${path}.${key}`),
  ]);
};

/** Throws one Error naming the entry and every problem. Pure. */
export function assertEntry(entry: Usecase): void {
  const problems: string[] = [];
  const check = (ok: boolean, problem: string) => {
    if (!ok) problems.push(problem);
  };

  check(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(entry.id ?? ''), 'id must be kebab-case');
  check(isFilled(entry.title), 'title is empty');
  const description = entry.description ?? '';
  check(isFilled(description), 'description is empty');
  check(!/[\r\n]/.test(description), 'description must be one line');
  check(description.length <= DESCRIPTION_LIMIT, `description is longer than ${DESCRIPTION_LIMIT} characters`);
  const docs = docsProblem(entry.docs);
  if (docs) problems.push(docs);
  check(Object.values(entry.config ?? {}).some(isFilled), 'config is empty');
  problems.push(...secretProblems(entry.config, 'config'));
  check(
    (entry.tags ?? []).every((tag) => tag.startsWith('@')),
    'tags must start with @',
  );

  if (entry.kind === 'reference') {
    check(Boolean(entry.serverTest?.startsWith(SERVER_TESTS_BASE)), `serverTest must be a URL under ${SERVER_TESTS_BASE}`);
  } else {
    const summary = entry.summary ?? '';
    check(isFilled(summary), 'summary is missing: write one plain sentence that says what the video shows');
    check(!/[\r\n]/.test(summary), 'summary must be one line');
    check(!MARKUP.test(summary), 'summary must be plain text, without markup');
    const sections = DOCS_SECTIONS.join(', ');
    if (entry.docsSection) {
      check(DOCS_SECTIONS.includes(entry.docsSection), `docsSection must be one of ${sections}`);
    } else {
      check(Boolean(entry.hiddenFromDocs), `docsSection is missing: name the section of the docs page, one of ${sections}`);
    }
    check(isFilled(entry.mocksFrom), 'mocksFrom is empty');
    const titles = (entry.steps ?? []).map((step) => step.title);
    check(titles.length > 0, 'steps are empty');
    check(titles.every(isFilled), 'a step has no title');
    check(new Set(titles).size === titles.length, 'step titles must be unique');
  }

  if (problems.length > 0) throw new Error(`entry ${entry.id}: ${problems.join('; ')}`);
}
