import { catalogueEntry } from '../../../catalogue/runner';

catalogueEntry({
  kind: 'reference',
  id: 'ref-hosted-bank-lock',
  title: 'Hosted login bank-lock pages',
  family: 'reference',
  tags: ['@security-key'],
  description:
    'The hosted pages where approvers add their security keys and sign a held tenant change, a listed member vetoes one, and an approver withdraws their own. They belong to the hosted login app and need a real server, so they do not run here.',
  docs: 'https://docs.usepassflow.com/guides/tenants/bank-lock#how-it-works',
  config: {
    resources: {
      root_group_members: [
        { user_id: '<approver 1>', role: 'owner' },
        { user_id: '<approver 2>', role: 'admin' },
      ],
      bank_lock: {
        actions: { 'tenant.update': { wait_seconds: 0 }, 'group.create': { wait_seconds: 300 } },
        veto_threshold: 1,
        veto_user_ids: ['<veto member>'],
      },
    },
    url: '<server>/web/bank-lock?appid=<app-id>&tenant_id=<tenant-id>&request_id=<request-id>',
  },
  serverTest: 'https://github.com/usepassflow/passflow/blob/main/test/ui/tests/bank-lock.spec.ts',
  run: 'cd test/ui && pnpm catalogue:bank-lock',
});
