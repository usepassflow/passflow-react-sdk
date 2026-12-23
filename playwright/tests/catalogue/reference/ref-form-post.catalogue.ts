import { catalogueEntry } from '../../../catalogue/runner';

catalogueEntry({
  kind: 'reference',
  id: 'ref-form-post',
  title: 'OIDC sign-in answered with a form post',
  family: 'reference',
  description:
    'The app asks for response_mode=form_post. After the sign-in the browser posts the code and the state to the app as a form, so they are not in the address. It needs a real OIDC request on the server, so it does not run here.',
  docs: 'https://docs.usepassflow.com/reference/api/oidc#get-oidcauthorize',
  config: {
    app: { redirect_urls: ['https://app.example/callback'] },
    server: { oidc: { form_post_enabled: true } },
    url: '<server>/oidc/authorize?client_id=<app-id>&redirect_uri=https://app.example/callback&response_type=code&scope=openid&state=<state>&code_challenge=<generated-challenge>&code_challenge_method=S256&response_mode=form_post',
  },
  serverTest: 'https://github.com/usepassflow/passflow/blob/main/test/ui/tests/hosted-sso.spec.ts',
});
