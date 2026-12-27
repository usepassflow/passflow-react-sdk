/** The alt text of an app's own logo, also when the app has no name, or a blank one, in Login Appearance. */
export const logoAlt = (applicationName?: string): string => `${applicationName?.trim() || 'Service'} logo`;
