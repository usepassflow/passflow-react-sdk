const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

/** `Last seen Dec 3, 2026`: when a device was last used, or when it was added if it never was. */
export const lastSeenLabel = (device: { last_used_at?: string; created_at: string }): string =>
  `Last seen ${dateFormat.format(new Date(device.last_used_at ?? device.created_at))}`;
