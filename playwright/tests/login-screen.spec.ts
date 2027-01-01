import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { expectScreenshot } from './screenshots.helpers';
import { waitForStoryRendered } from './storybook.helpers';

const storybookUrl = 'http://localhost:6107';
const storyTitle = 'Components/LoginScreen';

type StoryIndex = {
  entries: Record<
    string,
    {
      id: string;
      name: string;
      title: string;
      type: 'story' | 'docs';
    }
  >;
};

const openStory = async (page: Page, id: string, theme?: 'Light' | 'Dark') => {
  // Storybook's own audit stays off: it would run during the test's checks, and two audits cannot run on one page at once.
  const globals = theme ? `theme:${theme};a11y.manual:!true` : 'a11y.manual:!true';
  await page.goto(`${storybookUrl}/iframe.html?id=${id}&viewMode=story&globals=${globals}`);
  await waitForStoryRendered(page);
  const storyRoot = page.locator('#storybook-root');
  await expect(storyRoot).toBeVisible();
  await expect(storyRoot).not.toBeEmpty();
  // The theme decorator (withThemeByClassName) sets its class on <html> after the story's
  // first render, up to ~100 ms later, and the new colours then arrive through CSS colour
  // transitions. Measured: Dark Theme renders with the light text colour first. Wait for
  // the class and for running CSS transitions (not animations: a spinner's never ends),
  // or audits read a half-themed page.
  await expect(page.locator('html')).toHaveClass(/storybook-passflow-(light|dark|brand)/);
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => !(animation instanceof CSSTransition) || animation.playState !== 'running'),
  );
  return storyRoot;
};

const auditStory = (page: Page) => new AxeBuilder({ page }).include('#storybook-root').analyze();

test.describe('LoginScreen Storybook catalog', () => {
  // The catalogue is audited in parts. One test over every story records a trace so large that saving it outlasts the
  // time a test gets to finish after its last step.
  const CATALOG_PARTS = 8;
  for (let part = 0; part < CATALOG_PARTS; part += 1) {
    test(`renders and audits every catalogued state (part ${part + 1} of ${CATALOG_PARTS})`, async ({ page, request }) => {
      // REQ-18: allow index loading first; below, budget each catalogued story independently.
      test.setTimeout(60_000);
      const response = await request.get(`${storybookUrl}/index.json`);
      expect(response.ok()).toBe(true);

      const index = (await response.json()) as StoryIndex;
      const catalog = Object.values(index.entries)
        .filter((entry) => entry.type === 'story' && entry.title === storyTitle)
        .sort((left, right) => left.name.localeCompare(right.name));

      expect(catalog.length).toBeGreaterThanOrEqual(76);
      const stories = catalog.filter((_, position) => position % CATALOG_PARTS === part);
      // Render + axe can compete with parallel workers. Grow with the catalog, not a fixed 120 s.
      test.setTimeout(60_000 + stories.length * 10_000);

      for (const story of stories) {
        await test.step(story.name, async () => {
          const runtimeErrors: string[] = [];
          const handlePageError = (error: Error) => runtimeErrors.push(error.message);
          const handleConsole = (message: { type: () => string; text: () => string }) => {
            if (message.type() === 'error') runtimeErrors.push(message.text());
          };

          page.on('pageerror', handlePageError);
          page.on('console', handleConsole);

          await openStory(page, story.id);
          const accessibility = await auditStory(page);

          page.off('pageerror', handlePageError);
          page.off('console', handleConsole);

          expect(runtimeErrors, `${story.name} emitted browser errors`).toEqual([]);
          expect(
            accessibility.violations,
            `${story.name} has accessibility violations:\n${accessibility.violations
              .map((violation) => `${violation.id}: ${violation.help}`)
              .join('\n')}`,
          ).toEqual([]);
        });
      }
    });
  }

  test('a sign-in with providers only has its sign-up link under them', async ({ page }) => {
    await openStory(page, 'components-loginscreen--one-provider');
    const provider = await page.getByRole('button', { name: 'Google' }).boundingBox();
    const signUp = await page.getByRole('link', { name: 'Sign Up' }).boundingBox();
    if (!provider || !signUp) throw new Error('the provider button or the link is not drawn');
    expect(signUp.y).toBeGreaterThanOrEqual(provider.y + provider.height);
  });

  test('a general error without an action has its title, its message and no button', async ({ page }) => {
    await openStory(page, 'components-loginscreen--general-error-without-action');
    await expect(page.getByRole('heading', { name: 'Something went wrong', exact: true })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveText('This service is not set up correctly. Contact its administrator.');
    await expect(page.getByRole('button')).toHaveCount(0);
  });

  test('preserves the canonical sign-in visual baseline', async ({ page }) => {
    await page.setViewportSize({ width: 715, height: 786 });
    await openStory(page, 'components-loginscreen--default-sign-in');
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => Array.from(document.images).every((image) => image.complete));

    const passkey = page.getByRole('button', { name: 'Sign In with a Passkey' });
    const provider = page.getByRole('button', { name: 'Google' });
    const divider = page.locator('.passflow-form-divider__line-left');

    await expect(page.getByRole('heading', { name: 'Sign In to your account' })).toBeVisible();
    await expect(page.getByText("Don't have an account?")).toBeVisible();
    await expect(page.getByText('Passwordless experience')).toHaveCount(0);
    await expect(page.getByRole('textbox')).toHaveCount(0);

    await expect(passkey).toHaveCSS('background-color', 'rgb(30, 30, 30)');
    await expect(passkey).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(passkey).toHaveCSS('box-shadow', 'rgba(30, 30, 30, 0.35) 0px 3px 15px 0px');
    await expect(passkey).toHaveCSS('width', '336px');
    await expect(passkey).toHaveCSS('height', '48px');

    await expect(provider).toHaveCSS('background-color', 'rgb(248, 249, 251)');
    await expect(provider).toHaveCSS('width', '336px');
    await expect(provider).toHaveCSS('height', '48px');
    await expect(page.locator('.passflow-provider-text')).toHaveCSS('color', 'rgb(30, 30, 30)');
    await expect(divider).toHaveCSS('background-color', 'rgb(233, 234, 240)');
    await expect(page.locator('.passflow-form-main-wrapper')).toHaveCSS('gap', '32px');

    await expectScreenshot(page, 'default-sign-in.png');
  });

  for (const story of ['empty', 'filled', 'wrong-code', 'expired']) {
    for (const theme of ['Light', 'Dark'] as const) {
      test(`the sent-code card looks as recorded: ${story} (${theme})`, async ({ page }) => {
        const id = `components-loginscreen-sent-code-card--${story}`;
        await page.setViewportSize({ width: 715, height: 786 });
        await openStory(page, id, theme);
        await expect(page.locator('html')).toHaveClass(new RegExp(`\\bstorybook-passflow-${theme.toLowerCase()}\\b`));
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await page.mouse.move(0, 0);
        await expect(page.locator(':focus')).toHaveCount(0);
        await expectScreenshot(page, `${id}-${theme.toLowerCase()}.png`);
      });
    }
  }

  test('matches the passkey icon to the themed button label', async ({ page }) => {
    await openStory(page, 'components-loginscreen--dark-theme');

    const passkey = page.getByRole('button', { name: 'Sign In with a Passkey' });
    const icon = passkey.locator('.passflow-button-passkey-icon');
    await expect(passkey).toHaveCSS('color', 'rgb(16, 18, 22)');
    await expect(icon).toHaveCSS('background-color', 'rgb(16, 18, 22)');
  });

  for (const { id, name } of [
    { id: 'components-loginscreen--cli-auth-pending', name: 'Sign In with a Passkey' },
    { id: 'components-loginscreen--device-passkey-recoverable-error', name: 'Try again' },
  ]) {
    for (const theme of ['Light', 'Dark'] as const) {
      test(`paints the passkey progress key icon in the button label colour: ${id} (${theme})`, async ({ page }) => {
        await openStory(page, id, theme);
        await expect(page.locator('html')).toHaveClass(new RegExp(`\\bstorybook-passflow-${theme.toLowerCase()}\\b`));

        const passkey = page.getByRole('button', { name, exact: true });
        await expect(passkey).toBeVisible();

        const icon = passkey.locator('.passflow-button-passkey-icon');
        await expect(icon).toHaveCount(1);
        const labelColor = await passkey.evaluate((element) => getComputedStyle(element).color);
        // The key is a mask over its background, so the background is the colour it paints with.
        await expect(icon).toHaveCSS('background-color', labelColor);

        await expect(page.locator('.passflow-login-screen-actions').getByRole('button', { name, exact: true })).toBeVisible();
      });
    }
  }

  test('a general error is a title over the card of every other error', async ({ page }) => {
    await openStory(page, 'components-loginscreen--general-error');

    const logo = page.locator('.passflow-form-main-container .passflow-icon');
    await expect(logo).toBeVisible();
    await expect(logo).toHaveAttribute('alt', '');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(['Something went wrong']);
    const card = page.locator('.passflow-form-container');
    await expect(card.getByRole('alert')).toHaveText('Network ErrorGo back to start again.');
    await expect(page.getByRole('button', { name: 'Go back' })).toHaveCSS('width', '336px');
  });

  /** The space above the logo and under the last thing of the screen, without the branding line. */
  const spaceAround = (page: Page) =>
    page.locator('main').evaluate((main) => {
      const parts = Array.from(main.children, (part) => part.getBoundingClientRect());
      return {
        above: Math.min(...parts.map(({ top }) => top)) + window.scrollY,
        under: window.innerHeight - Math.max(...parts.map(({ bottom }) => bottom)) - window.scrollY,
        left: Math.min(...parts.map(({ left }) => left)),
        right: document.documentElement.clientWidth - Math.max(...parts.map(({ right }) => right)),
      };
    });

  for (const story of ['general-error', 'create-account', 'invitation-signed-in']) {
    for (const viewport of [
      { width: 1280, height: 1100 },
      { width: 390, height: 1100 },
    ]) {
      test(`the screen sits in the centre of the window: ${story}, ${viewport.width} wide`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await openStory(page, `components-loginscreen--${story}`);

        await expect(page.getByText('Powered by Passflow')).toBeVisible();
        const { above, under, left, right } = await spaceAround(page);
        expect(Math.abs(above - under), 'above and under').toBeLessThanOrEqual(1);
        expect(Math.abs(left - right), 'left and right').toBeLessThanOrEqual(1);
      });
    }
  }

  test("an app's own ::before on the wrapper leaves the screen in the centre", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openStory(page, 'components-loginscreen--general-error');
    await page.addStyleTag({ content: '.passflow-wrapper::before { content: ""; position: absolute; inset: 0; }' });

    const { above, under } = await spaceAround(page);
    expect(Math.abs(above - under)).toBeLessThanOrEqual(1);
  });

  test('a screen taller than the window starts at its top, and the branding line stays under it', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 400 });
    await openStory(page, 'components-loginscreen--create-account');

    const main = await page.locator('main').boundingBox();
    const branding = await page.locator('.passflow-branding').boundingBox();
    if (!main || !branding) throw new Error('expected the screen to be drawn');
    expect(main.height).toBeGreaterThan(400);
    expect(main.y).toBe(0);
    expect(branding.y).toBeGreaterThanOrEqual(main.y + main.height);
  });

  test('preserves wide custom-logo proportions', async ({ page }) => {
    await openStory(page, 'components-loginscreen--custom-brand');

    const logo = page.getByRole('img', { name: 'ACME logo' });
    const bounds = await logo.boundingBox();
    expect(bounds).not.toBeNull();
    if (!bounds) throw new Error('expected custom-logo bounds');
    expect(bounds.width / bounds.height).toBeGreaterThan(3);
    expect(bounds.height).toBeLessThanOrEqual(44);
  });

  test('presents invitations with clear account choices and progress', async ({ page }) => {
    await openStory(page, 'components-loginscreen--invitation-signed-in');

    await expect(page.getByRole('heading', { name: "You've been invited to join My Workspace." })).toBeVisible();
    await expect(page.getByText('Alex Morgan sent this invitation.')).toBeVisible();
    await expect(page.getByText("You're signed in as test+1@test.com.")).toBeVisible();
    await expect(page.getByRole('button', { name: 'Accept invitation' })).toBeFocused();
    await expect(page.getByRole('button', { name: 'Switch account' })).toHaveClass(/passflow-button--outlined/);
    await expect(page.getByRole('button', { name: 'Create a new account' })).toHaveClass(/passflow-button--clean/);

    await openStory(page, 'components-loginscreen--invitation-accepting');
    await expect(page.locator('[data-testid="invitation-join"]')).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByRole('status').filter({ hasText: 'Accepting invitation…' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Accepting invitation…' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Switch account' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Create a new account' })).toBeDisabled();

    await openStory(page, 'components-loginscreen--invitation-error');
    await expect(page.getByRole('alert')).toHaveText("We couldn't accept this invitation. Try again.");
  });

  test('shows password requirements for account creation', async ({ page }) => {
    await openStory(page, 'components-loginscreen--create-account');

    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
    await expect(page.getByText('At least 8 characters')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toBeDisabled();
    await page.getByLabel('Email').fill('jack@example.com');
    await page.getByLabel('Password', { exact: true }).fill('Test1234');
    await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toBeEnabled();
  });

  test('a passkey sign-up shows an email field only when the app needs one', async ({ page }) => {
    await openStory(page, 'components-loginscreen--passkey-only');
    await expect(page.getByRole('button', { name: 'Sign In with a Passkey' })).toBeVisible();
    await expect(page.getByRole('textbox')).toHaveCount(0);

    for (const [story, required] of [
      ['passkey-only-email-required', 'true'],
      ['passkey-only-email-optional', 'false'],
    ] as const) {
      await openStory(page, `components-loginscreen--${story}`);
      const email = page.getByRole('textbox', { name: 'Email', exact: true });
      await expect(email).toBeEnabled();
      await expect(email).toHaveAttribute('aria-required', required);
      await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
      await expect(page.getByRole('alert')).toHaveCount(0);
    }
  });

  test('Enter in the email field starts no passkey while every scope is off', async ({ page }) => {
    await openStory(page, 'components-loginscreen--passkey-only-email-no-scope-on');
    await expect(page.getByRole('button', { name: 'Sign Up with a Passkey' })).toBeDisabled();
    const email = page.getByRole('textbox', { name: 'Email', exact: true });
    await email.press('Enter');
    // A started passkey checks the empty field first and shows its message. Two frames give that message time to be drawn.
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(email).toHaveAttribute('aria-invalid', 'false');
    await expect(page.getByText('Email is required')).toHaveCount(0);
  });

  test('a missing email address is said next to the field, and goes with the next edit', async ({ page }) => {
    await openStory(page, 'components-loginscreen--passkey-only-email-required-error');
    const email = page.getByRole('textbox', { name: 'Email', exact: true });

    await expect(email).toHaveAttribute('aria-invalid', 'true');
    await expect(email).toHaveAccessibleDescription('Email is required');
    await email.fill('jane@example.com');
    await expect(email).toHaveAttribute('aria-invalid', 'false');
    await expect(page.getByText('Email is required')).toHaveCount(0);
  });

  test('announces credential progress and disables the password reveal control', async ({ page }) => {
    await openStory(page, 'components-loginscreen--submitting');

    const form = page.locator('form.passflow-form');
    const reveal = page.getByRole('button', { name: 'Show password' });
    const bounds = await reveal.boundingBox();

    await expect(form).toHaveAttribute('aria-busy', 'true');
    const signIn = page.getByRole('button', { name: 'Signing in…' });
    await expect(signIn).toHaveAttribute('aria-busy', 'true');
    await expect(signIn.locator('.passflow-button__spinner')).toBeVisible();
    // Screen readers hear the hidden status; no visible progress block is drawn.
    await expect(page.getByRole('status')).toHaveText('Signing in…');
    await expect(page.getByRole('status')).toHaveClass('passflow-visually-hidden');
    await expect(page.locator('.passflow-login-screen-status')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sign In with a Passkey' })).toBeDisabled();
    await expect(reveal).toBeDisabled();
    expect(bounds).not.toBeNull();
    if (!bounds) throw new Error('expected password reveal bounds');
    expect(bounds.width).toBeGreaterThanOrEqual(28);
    expect(bounds.height).toBeGreaterThanOrEqual(28);
  });

  test('a request the form did not start spins the first action, even after a cancelled passkey', async ({ page }) => {
    await openStory(page, 'components-loginscreen--credentials-busy-interactive');
    const passkey = page.getByRole('button', { name: 'Sign In with a Passkey' });
    const signIn = page.getByRole('button', { name: 'Sign In', exact: true });

    await passkey.click();
    await expect(passkey).toHaveAttribute('aria-busy', 'true');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(passkey).not.toHaveAttribute('aria-busy');

    await page.getByRole('button', { name: 'Start a request without a press' }).click();
    await expect(signIn).toHaveAttribute('aria-busy', 'true');
    await expect(passkey).not.toHaveAttribute('aria-busy');
  });

  test('disables the links and social buttons while a sign-in is in flight', async ({ page }) => {
    await openStory(page, 'components-loginscreen--submitting-with-providers');

    await expect(page.getByRole('button', { name: 'Signing in…' })).toHaveAttribute('aria-busy', 'true');
    for (const name of ['Sign Up', 'Forgot Password?']) {
      const link = page.getByRole('link', { name });
      await expect(link).toHaveAttribute('aria-disabled', 'true');
      await expect(link).not.toHaveAttribute('href');
    }
    const social = page.locator('.passflow-provider-item');
    await expect(social).toHaveCount(2);
    for (const button of await social.all()) await expect(button).toBeDisabled();
  });

  test('shows the spinner in the passkey button and an enabled Cancel while a passkey prompt is open', async ({ page }) => {
    await openStory(page, 'components-loginscreen--submitting-passkey');

    await expect(page.locator('form.passflow-form')).toHaveAttribute('aria-busy', 'true');
    const passkey = page.getByRole('button', { name: 'Sign In with a Passkey' });
    await expect(passkey).toHaveAttribute('aria-busy', 'true');
    await expect(passkey).toHaveAttribute('aria-disabled', 'true');
    await expect(passkey).not.toHaveAttribute('disabled');
    await expect(passkey.locator('.passflow-button__spinner')).toBeVisible();
    // Screen readers hear the hidden status; no visible progress block is drawn.
    await expect(page.getByRole('status')).toHaveText('Signing in…');
    await expect(page.getByRole('status')).toHaveClass('passflow-visually-hidden');
    await expect(page.locator('.passflow-login-screen-status')).toHaveCount(0);
    const cancel = page.getByRole('button', { name: 'Cancel' });
    await expect(cancel).toBeVisible();
    await expect(cancel).toBeEnabled();
  });

  test('passwordless action does not require a password', async ({ page }) => {
    await openStory(page, 'components-loginscreen--password-and-passwordless');

    await page.getByLabel('Email').fill('jack@example.com');

    await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Sign In with email link' })).toBeEnabled();
  });

  test('phone country flags are bundled and never request the external CDN', async ({ page }) => {
    const cdnRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('cdnjs.cloudflare.com')) cdnRequests.push(request.url());
    });
    await page.route('https://cdnjs.cloudflare.com/**', (route) => route.abort());
    await openStory(page, 'components-loginscreen--phone-sign-up');

    const selectedFlag = page.locator('[data-country-flag]').first();
    await expect(selectedFlag).toBeVisible();
    await expect(selectedFlag).toHaveCSS('background-image', /flags[\w-]*\.png/);
    await page.getByRole('button', { name: /Select country/i }).click();
    await expect(page.locator('[role="option"] [data-country-flag]').first()).toBeVisible();
    await expect(page.locator('[role="option"] .passflow-country-flag--fallback')).toHaveCount(0);
    expect(cdnRequests).toEqual([]);
  });

  test('country flag renders an ISO fallback for unsupported codes', async ({ page }) => {
    await openStory(page, 'components-countryflag--unknown-fallback');

    const fallback = page.locator('[data-country-flag="zz"]');
    await expect(fallback).toHaveText('ZZ');
    await expect(fallback).toHaveClass(/passflow-country-flag--fallback/);
  });

  test('phone country picker supports keyboard navigation', async ({ page }) => {
    await openStory(page, 'components-loginscreen--phone-and-password');

    const countryButton = page.getByRole('button', { name: /Select country/i });
    await countryButton.click();

    const search = page.getByRole('combobox', { name: 'Search countries' });
    await expect(search).toBeFocused();

    const clippedOptions = await page.locator('#passflow-country-options').evaluate((list) => {
      const listBounds = list.getBoundingClientRect();
      return Array.from(list.querySelectorAll<HTMLElement>('[role="option"]')).filter((option) => {
        const optionBounds = option.getBoundingClientRect();
        const visibleHeight = Math.max(
          0,
          Math.min(optionBounds.bottom, listBounds.bottom) - Math.max(optionBounds.top, listBounds.top),
        );
        return visibleHeight > 0 && visibleHeight < optionBounds.height;
      }).length;
    });
    expect(clippedOptions).toBe(0);

    await search.press('ArrowDown');

    const firstOption = page.getByRole('option').first();
    await expect(firstOption).toBeFocused();
    await firstOption.press('Enter');

    await expect(countryButton).toBeFocused();
    await expect(countryButton).toHaveAttribute('aria-expanded', 'false');
  });

  test('forced passkey state hides credential fields', async ({ page }) => {
    await openStory(page, 'components-loginscreen--forced-passkey-experience');

    await expect(page.getByRole('button', { name: 'Sign In with a Passkey' })).toBeVisible();
    await expect(page.getByLabel('Email')).toBeHidden();
    await expect(page.getByLabel('Password', { exact: true })).toBeHidden();
  });

  test('device approval replaces credentials after authentication', async ({ page }) => {
    await openStory(page, 'components-loginscreen--device-full-login');
    await expect(page.getByLabel('Email')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve this device' })).toHaveCount(0);

    await openStory(page, 'components-loginscreen--device-full-login-signed-in');
    const approve = page.getByRole('button', { name: 'Approve this device' });
    await expect(approve).toBeEnabled();
    await expect(approve).toBeFocused();
    await expect(page.getByText(/Signed in as jack@example.com/i)).toBeVisible();
    await expect(page.getByRole('textbox')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Sign In/i })).toHaveCount(0);
  });

  test('device second factor takes an authenticator code or a recovery code', async ({ page }) => {
    await openStory(page, 'components-loginscreen--device-second-factor');
    const verify = page.getByRole('button', { name: 'Verify' });
    const code = page.getByLabel('Authenticator code');
    await expect(code).toBeFocused();
    await expect(code).toHaveAttribute('id', 'second-factor-code');
    await expect(code).toHaveAttribute('autocomplete', 'one-time-code');
    await expect(code).toHaveAttribute('maxlength', '6');
    await expect(page.locator('.passflow-field-otp')).toHaveCount(6);
    await expect(page.getByText('Signed in as jack@example.com')).toBeVisible();
    await expect(verify).toBeDisabled();
    await code.pressSequentially('12345');
    await expect(verify).toBeDisabled();
    await code.pressSequentially('6');
    await expect(code).toHaveValue('123456');
    await expect(verify).toBeEnabled();

    await page.getByRole('button', { name: 'Use recovery code' }).click();
    const recovery = page.getByLabel('Recovery code');
    await expect(recovery).toHaveValue('');
    await expect(recovery).toHaveAttribute('id', 'second-factor-code');
    await expect(page.locator('.passflow-field-otp')).toHaveCount(0);
    await expect(verify).toBeDisabled();
    await page.getByRole('button', { name: 'Use authenticator app' }).click();
    await expect(page.locator('.passflow-field-otp')).toHaveCount(6);
    await expect(page.getByLabel('Authenticator code')).toHaveValue('');
  });

  test('device second factor draws eight boxes for an eight-digit code', async ({ page }) => {
    await openStory(page, 'components-loginscreen--device-second-factor-eight-digits');
    await expect(page.locator('.passflow-field-otp')).toHaveCount(8);
    await expect(page.locator('#second-factor-code')).toHaveAttribute('maxlength', '8');
  });

  test('device second factor takes a code of unknown length in a numeric text field', async ({ page }) => {
    await openStory(page, 'components-loginscreen--device-second-factor-length-unknown');
    const code = page.getByRole('textbox', { name: 'Authenticator code' });
    await expect(page.locator('.passflow-field-otp')).toHaveCount(0);
    await expect(code).toHaveAttribute('id', 'second-factor-code');
    await expect(code).toHaveAttribute('inputmode', 'numeric');
    await expect(code).toHaveAttribute('autocomplete', 'one-time-code');
    await expect(code).toHaveAttribute('autocapitalize', 'off');
    // The field keeps digits only, so no length limit cuts a code that arrives with a space in it.
    await expect(code).not.toHaveAttribute('maxlength');
    await code.fill('1234 5678');
    await expect(code).toHaveValue('12345678');
    await code.fill('123456');
    await expect(page.getByRole('button', { name: 'Verify' })).toBeEnabled();
    await expect(page.getByRole('button', { name: /use recovery code/i })).toBeVisible();
  });

  test('device second factor with a recovery code alone offers no other factor', async ({ page }) => {
    await openStory(page, 'components-loginscreen--device-second-factor-recovery-only');
    const code = page.getByRole('textbox', { name: 'Recovery code' });
    await expect(code).toHaveAttribute('id', 'second-factor-code');
    await expect(code).toHaveAttribute('autocapitalize', 'characters');
    await expect(code).not.toHaveAttribute('maxlength');
    await expect(page.getByRole('button', { name: /use authenticator app/i })).toHaveCount(0);
  });

  test('device second factor shows a wrong code and locks while it checks', async ({ page }) => {
    await openStory(page, 'components-loginscreen--device-second-factor-invalid');
    await expect(page.getByRole('alert')).toHaveText(/wrong code\. try again/i);
    await expect(page.locator('#second-factor-code')).toHaveAttribute('aria-invalid', 'true');

    await openStory(page, 'components-loginscreen--device-second-factor-checking');
    await expect(page.getByTestId('device-second-factor')).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('#second-factor-code')).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Checking…' })).toBeDisabled();
  });

  test('device approval exposes an announced busy state', async ({ page }) => {
    await openStory(page, 'components-loginscreen--device-full-login-approving');

    await expect(page.locator('[data-testid="device-full-login-approval"]')).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByRole('status').filter({ hasText: 'Approving…' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approving…' })).toBeDisabled();
    await expect(page.getByRole('textbox')).toHaveCount(0);
  });

  test('keeps authenticated approval visible and clear of branding', async ({ page }) => {
    for (const viewport of [
      { width: 715, height: 786 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      await openStory(page, 'components-loginscreen--device-full-login-signed-in');

      const action = await page.getByRole('button', { name: 'Approve this device' }).boundingBox();
      const branding = await page.locator('.passflow-branding').boundingBox();
      expect(action).not.toBeNull();
      expect(branding).not.toBeNull();
      if (!action || !branding) throw new Error('expected approval action and branding bounds');

      expect(action.y).toBeGreaterThanOrEqual(0);
      expect(action.y + action.height).toBeLessThanOrEqual(viewport.height);
      const overlapsBranding =
        action.x < branding.x + branding.width &&
        action.x + action.width > branding.x &&
        action.y < branding.y + branding.height &&
        action.y + action.height > branding.y;
      expect(overlapsBranding).toBe(false);
    }
  });

  test('device states identify the requesting app and use actionable runtime copy', async ({ page }) => {
    await openStory(page, 'components-loginscreen--device-consent');
    await expect(page.getByRole('heading', { name: 'Approve Passflow CLI', exact: true })).toBeVisible();
    await expect(page.getByText('To Passflow by Madappgang')).toHaveCount(0);

    await openStory(page, 'components-loginscreen--device-passkey-unsupported');
    await expect(page.getByText('Sign-in stopped.')).toBeVisible();
    await expect(page.getByText('Waiting for your passkey…')).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText("This browser can't use a passkey for this sign-in");
    await expect(page.getByRole('alert')).toContainText('or go back to the service and start again');
  });

  test('disabled device mode exposes no approval control', async ({ page }) => {
    await openStory(page, 'components-loginscreen--device-mode-disabled');

    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(0);
    await expect(page.getByRole('textbox')).toHaveCount(0);
  });

  test('CLI passkey prompt uses the canonical LoginScreen action', async ({ page }) => {
    await openStory(page, 'components-loginscreen--cli-auth-pending');

    await expect(page.getByRole('heading', { name: 'Sign in to Passflow CLI' })).toBeVisible();
    await expect(page.getByText('Use your passkey to finish signing in.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign In with a Passkey' })).toHaveClass(/passflow-button-passkey/);
  });

  test('code entry announces progress while submission is busy', async ({ page }) => {
    await openStory(page, 'components-loginscreen--device-code-entry-busy');

    await expect(page.locator('form.passflow-form')).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByRole('status').filter({ hasText: 'Checking the code…' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Checking…' })).toBeDisabled();
  });

  test('code entry puts the cursor in the code field when it opens', async ({ page }) => {
    await openStory(page, 'components-loginscreen--device-code-entry');

    await expect(page.getByLabel('Code')).toBeFocused();
  });

  test('code entry exposes its error to assistive technology', async ({ page }) => {
    await openStory(page, 'components-loginscreen--device-code-entry-invalid');

    const code = page.getByLabel('Code');
    await expect(code).toHaveAttribute('aria-invalid', 'true');
    await expect(code).toHaveAttribute('aria-describedby', 'device-user-code-error');
    await expect(page.getByRole('alert')).toContainText('Wrong code');
  });

  test('device primary actions span the card above them', async ({ page }) => {
    const approvalStories = [
      'components-loginscreen--device-full-login-signed-in',
      'components-loginscreen--device-full-login-approving',
      'components-loginscreen-device-access--signed-in-approval',
    ];
    // Signed out: the code box sits above the card, and both sign-in buttons sit under it.
    const credentialsStories = [
      'components-loginscreen--device-consent',
      'components-loginscreen--device-consent-working',
      'components-loginscreen--device-consent-error',
      'components-loginscreen--device-full-login',
      'components-loginscreen--device-full-login-error',
    ];
    const stories = [
      ...approvalStories,
      'components-loginscreen--device-code-entry',
      'components-loginscreen--device-code-entry-busy',
      'components-loginscreen--device-code-entry-invalid',
      'components-loginscreen--device-second-factor',
      'components-loginscreen--device-second-factor-eight-digits',
      'components-loginscreen--device-second-factor-length-unknown',
      'components-loginscreen--device-second-factor-recovery-only',
      'components-loginscreen--device-second-factor-checking',
      'components-loginscreen--device-second-factor-invalid',
      ...credentialsStories,
    ];
    test.setTimeout(60_000 + stories.length * 2 * 5_000);

    const boundsOf = async (locator: Locator, name: string) => {
      const box = await locator.boundingBox();
      if (!box) throw new Error(`expected bounds for ${name}`);
      return { left: box.x, right: box.x + box.width };
    };

    for (const viewport of [
      { width: 1100, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      for (const id of stories) {
        await test.step(`${id} at ${viewport.width}px`, async () => {
          await openStory(page, id);
          const root = page.locator('#storybook-root');
          const isApproval = approvalStories.includes(id);
          const isCredentials = credentialsStories.includes(id);
          const bigButtons = root.locator('.passflow-form').locator('button.passflow-button--big');
          const actions: Array<[string, Locator]> = isApproval
            ? [['primary action', root.getByRole('button', { name: /Approve this device|Approving/ })]]
            : isCredentials
              ? [
                  ['primary action', bigButtons.first()],
                  ['passkey action', bigButtons.last()],
                ]
              : [['primary action', bigButtons.last()]];
          if (isCredentials) await expect(bigButtons).toHaveCount(2);
          const boxes: Array<[string, { left: number; right: number }]> = [
            ['card', await boundsOf(root.locator('.passflow-form-container').first(), 'card')],
          ];
          if (isApproval || isCredentials) {
            boxes.push(['code box', await boundsOf(root.locator('.passflow-login-screen-code').first(), 'code box')]);
          }

          for (const [actionName, locator] of actions) {
            const action = await boundsOf(locator, actionName);
            for (const [name, box] of boxes) {
              expect.soft(Math.abs(action.left - box.left), `${id}: ${actionName} left edge vs ${name}`).toBeLessThanOrEqual(1);
              expect
                .soft(Math.abs(action.right - box.right), `${id}: ${actionName} right edge vs ${name}`)
                .toBeLessThanOrEqual(1);
            }
          }
        });
      }
    }
  });

  test('device consent heading carries the app-name test id', async ({ page }) => {
    await openStory(page, 'components-loginscreen--device-consent');
    const heading = page.getByTestId('device-consent-app-name');
    await expect(heading).toBeVisible();
    await expect(heading).toContainText('Passflow CLI');
  });

  test('device screens ask to compare the code once', async ({ page }) => {
    test.setTimeout(120_000);
    const signedIn = [
      'components-loginscreen--device-full-login-signed-in',
      'components-loginscreen--device-full-login-approving',
      'components-loginscreen-device-access--signed-in-approval',
    ];
    const signedOut = [
      'components-loginscreen--device-consent',
      'components-loginscreen--device-consent-working',
      'components-loginscreen--device-consent-error',
      'components-loginscreen--device-full-login',
      'components-loginscreen--device-full-login-error',
      'components-loginscreen-device-access--one-tap-approval',
    ];

    for (const id of signedIn) {
      await test.step(id, async () => {
        await openStory(page, id);
        await expect(page.getByRole('heading', { name: 'Approve Passflow CLI', exact: true })).toBeVisible();
        await expect.soft(page.getByText('Approve only if this code matches your terminal.', { exact: true })).toBeVisible();
        await expect(page.getByText('WDJB-MJHT')).toBeVisible();
        await expect(page.getByText(/Signed in as jack@example.com/)).toBeVisible();
        await expect.soft(page.getByText(/requested this sign-in/)).toHaveCount(0);
        await expect.soft(page.getByText('Approve this request to finish signing in on the device.')).toHaveCount(0);
      });
    }

    for (const id of signedOut) {
      await test.step(id, async () => {
        await openStory(page, id);
        await expect(page.getByRole('heading', { name: /Passflow CLI/ })).toBeVisible();
        await expect.soft(page.getByText('Continue only if this code matches your terminal.', { exact: true })).toBeVisible();
        await expect(page.getByText('WDJB-MJHT')).toBeVisible();
        await expect.soft(page.getByText(/requested this sign-in/)).toHaveCount(0);
      });
    }
  });
});

test.describe('Consent screen', () => {
  const scopeLabels = ['Verify your identity', 'View your profile', 'View your email address', 'Stay connected'];

  test('names the requesting app and lists every scope as granted', async ({ page }) => {
    await openStory(page, 'components-loginscreen--consent-default');

    await expect(page.getByRole('heading', { name: 'Allow Acme Notes to access your account?' })).toBeVisible();
    await expect(page.getByTestId('consent-app-name')).toHaveText('Acme Notes');
    for (const label of scopeLabels) {
      await expect(page.getByRole('switch', { name: label })).toBeChecked();
    }
    await expect(page.getByText('Your name and profile picture.')).toBeVisible();
    for (const testId of ['consent-client-host', 'consent-redirect-host', 'consent-verified', /^consent-warning-/]) {
      await expect(page.getByTestId(testId)).toHaveCount(0);
    }
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('names the signed-in account above the permissions', async ({ page }) => {
    await openStory(page, 'components-loginscreen--consent-account');

    const account = page.getByText('Signed in as maria@example.com', { exact: true });
    await expect(account).toBeVisible();
    const accountBox = await account.boundingBox();
    const formBox = await page.getByTestId('consent-screen').boundingBox();
    if (!accountBox || !formBox) throw new Error('expected the account line and the permissions');
    expect(accountBox.y + accountBox.height).toBeLessThanOrEqual(formBox.y);
    const { violations } = await auditStory(page);
    expect(violations.map(({ id, help }) => `${id}: ${help}`)).toEqual([]);

    await openStory(page, 'components-loginscreen--consent-default');
    await expect(page.getByText(/Signed in as/)).toHaveCount(0);
  });

  test('Allow and Deny are peers and neither takes initial focus', async ({ page }) => {
    for (const viewport of [
      { width: 715, height: 786 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      await openStory(page, 'components-loginscreen--consent-default');

      const allow = page.getByRole('button', { name: 'Allow' });
      const deny = page.getByRole('button', { name: 'Deny' });
      await expect(allow).toBeEnabled();
      await expect(deny).toBeEnabled();
      await expect(allow).not.toBeFocused();
      await expect(deny).not.toBeFocused();

      const allowBox = await allow.boundingBox();
      const denyBox = await deny.boundingBox();
      expect(allowBox).not.toBeNull();
      expect(denyBox).not.toBeNull();
      if (!allowBox || !denyBox) throw new Error('expected Allow and Deny bounds');

      expect(denyBox.height).toBe(allowBox.height);
      expect(denyBox.width).toBe(allowBox.width);
      expect(denyBox.y + denyBox.height).toBeLessThanOrEqual(viewport.height);
    }
  });

  test('each label toggles its own scope and no other', async ({ page }) => {
    await openStory(page, 'components-loginscreen--consent-interactive');

    // The third row: with a shared input id every label resolved to the FIRST input.
    await page.getByText('View your email address').click();
    await expect(page.getByRole('switch', { name: 'View your email address' })).not.toBeChecked();
    for (const label of ['Verify your identity', 'View your profile', 'Stay connected']) {
      await expect(page.getByRole('switch', { name: label })).toBeChecked();
    }

    await page.getByText('View your email address').click();
    await expect(page.getByRole('switch', { name: 'View your email address' })).toBeChecked();
  });

  test('every scope switch has a distinct id', async ({ page }) => {
    await openStory(page, 'components-loginscreen--consent-default');

    const ids = await page.getByRole('switch').evaluateAll((inputs) => inputs.map((input) => input.id));
    expect(ids).toHaveLength(scopeLabels.length);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every(Boolean)).toBe(true);
  });

  test('a scope that is switched off renders unchecked', async ({ page }) => {
    await openStory(page, 'components-loginscreen--consent-scope-switched-off');

    await expect(page.getByRole('switch', { name: 'View your profile' })).not.toBeChecked();
    await expect(page.getByRole('switch', { name: 'Verify your identity' })).toBeChecked();
  });

  test('a request for no scopes says so and can still be decided', async ({ page }) => {
    await openStory(page, 'components-loginscreen--consent-no-scopes');

    await expect(page.getByText('This service is not requesting access to any of your data.')).toBeVisible();
    await expect(page.getByRole('switch')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Allow' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Deny' })).toBeEnabled();
  });

  test('busy locks every control and announces progress', async ({ page }) => {
    await openStory(page, 'components-loginscreen--consent-busy');

    await expect(page.getByTestId('consent-screen')).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByRole('status').filter({ hasText: 'Submitting…' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Allow' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Deny' })).toBeDisabled();
    for (const label of scopeLabels) {
      await expect(page.getByRole('switch', { name: label })).toBeDisabled();
    }
  });

  test('a failed decision is announced and the controls stay usable', async ({ page }) => {
    await openStory(page, 'components-loginscreen--consent-error');

    await expect(page.getByRole('alert')).toContainText('Could not submit your decision. Please try again.');
    await expect(page.getByRole('button', { name: 'Allow' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Deny' })).toBeEnabled();
  });

  test("the app's own logo replaces the Passflow mark", async ({ page }) => {
    await openStory(page, 'components-loginscreen--consent-app-logo');

    await expect(page.getByRole('img', { name: 'Acme Notes logo' })).toBeVisible();
  });
});
