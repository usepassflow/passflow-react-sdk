// Passflow sign-in approvals: shows each sign-in request as a notification and opens the approval page on a click.
// Register it with the approval page's path, for example:
//   navigator.serviceWorker.register('/passflow-push-sw.js?approval=/web/push-approval')
// The push message never carries the number to type, and the notification shows none.
const approvalPath = new URL(self.location.href).searchParams.get('approval') || '/push-approval';

const placeOf = (location) => {
  if (typeof location === 'string') return location;
  if (!location || typeof location !== 'object') return '';
  return [location.city, location.country].filter(Boolean).join(', ');
};

self.addEventListener('push', (event) => {
  let data = null;
  try {
    data = event.data ? event.data.json() : null;
  } catch {
    data = null;
  }
  if (data?.type !== 'push_approval' || typeof data.challenge_id !== 'string') return;
  const device = [data.browser, data.os].filter(Boolean).join(' on ');
  const body = [device, placeOf(data.location)].filter(Boolean).join(' · ');
  event.waitUntil(
    self.registration.showNotification(data.app_name ? `Sign-in to ${data.app_name}` : 'Sign-in request', {
      body: body || 'Someone is signing in to your account.',
      tag: `passflow-push-${data.challenge_id}`,
      requireInteraction: true,
      data: { challengeId: data.challenge_id },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const challengeId = event.notification.data?.challengeId;
  if (typeof challengeId !== 'string') return;
  const url = new URL(approvalPath, self.location.origin);
  if (url.origin !== self.location.origin) return;
  url.searchParams.set('challenge_id', challengeId);
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => client.url === url.href);
      return open ? open.focus() : self.clients.openWindow(url.href);
    }),
  );
});
