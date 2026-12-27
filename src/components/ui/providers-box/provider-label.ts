/** The names people know the providers by. The server's ids are not all of them: X is `twitter`. */
const PROVIDER_LABELS: Record<string, string> = {
  github: 'GitHub',
  gitlab: 'GitLab',
  hubspot: 'HubSpot',
  linkedin: 'LinkedIn',
  linledin: 'LinkedIn',
  // The server's own OpenID Connect provider. The server sends no name for it.
  oidc: 'Another account',
  tiktok: 'TikTok',
  twitter: 'X',
};

export const providerLabel = (provider: string): string =>
  PROVIDER_LABELS[provider] ?? provider.charAt(0).toUpperCase() + provider.slice(1);
