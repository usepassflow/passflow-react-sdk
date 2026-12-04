import type { FC } from 'react';

export type LoginRequestDetailsRow = {
  label: string;
  /** The row is left out when empty or null. */
  value: string | null;
};

/** Where a sign-in request came from, as a list of labelled values. */
export const LoginRequestDetails: FC<{ rows: LoginRequestDetailsRow[] }> = ({ rows }) => (
  <dl className='passflow-login-screen-details'>
    {rows.map(({ label, value }) =>
      value ? (
        <div key={label} className='passflow-login-screen-details-row'>
          <dt className='passflow-login-screen-details-label'>{label}</dt>
          <dd className='passflow-login-screen-details-value'>{value}</dd>
        </div>
      ) : null,
    )}
  </dl>
);
