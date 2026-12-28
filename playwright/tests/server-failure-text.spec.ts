import { expect, test } from '../fixture';
import { endpointFor, errorBody, password, setupEmailFlow, submitCredentials } from './email-verification.helpers';

for (const flow of ['signin', 'signup'] as const) {
  test(`a server failure on a password ${flow} says to try again later, and the typed values stay`, async ({ page }) => {
    const serverText = 'The words of the server.';
    await setupEmailFlow(page);
    await page.route(`**${endpointFor(flow)}`, (route) =>
      route.fulfill({ status: 500, json: errorBody('error.internal', serverText, 500, endpointFor(flow)) }),
    );

    await submitCredentials(page, flow);
    await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again later.');
    await expect(page.getByText(serverText)).toHaveCount(0);
    await expect(page.getByLabel('Email', { exact: true })).toHaveValue('mailbox@example.com');
    await expect(page.getByLabel('Password', { exact: true })).toHaveValue(password);
  });
}
