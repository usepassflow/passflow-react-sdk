import { expect, it } from 'vitest';
import { errorsOf } from '../use-sign-in-gate';

it('hands the sign-in form the error of a refused return with its connection, and nothing else', () => {
  const search = '?error=error.company.login_required&message=Server+text&connection_id=conn-1&connection=conn-9&tab=2';
  expect(errorsOf({ pathname: '/', search })).toBe(
    'error=error.company.login_required&message=Server+text&connection_id=conn-1',
  );
});
