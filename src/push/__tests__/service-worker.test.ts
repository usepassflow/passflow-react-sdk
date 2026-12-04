import { describe, expect, it } from 'vitest';
import { PASSFLOW_PUSH_SERVICE_WORKER } from '../service-worker';

function worker(existing?: string, query = '?approval=/web/push-approval') {
  const listeners = new EventTarget();
  const notifications: { title: string; body: string; data: unknown }[] = [];
  const visits: string[] = [];
  const self = {
    location: new URL('https://app.example/sw.js' + query),
    addEventListener: listeners.addEventListener.bind(listeners),
    registration: {
      showNotification: async (title: string, options: { body: string; data: unknown }) => {
        notifications.push({ title, ...options });
      },
    },
    clients: {
      matchAll: async () =>
        existing
          ? [
              {
                url: existing,
                focus: async () => {
                  visits.push('focus ' + existing);
                },
              },
            ]
          : [],
      openWindow: async (url: string) => {
        visits.push('open ' + url);
      },
    },
  };
  new Function('self', PASSFLOW_PUSH_SERVICE_WORKER)(self);
  const dispatch = async (type: string, fields: object) => {
    const work: Promise<unknown>[] = [];
    listeners.dispatchEvent(Object.assign(new Event(type), fields, { waitUntil: (p: Promise<unknown>) => work.push(p) }));
    await Promise.all(work);
  };
  return { notifications, visits, dispatch };
}
describe('REQ-8 approval notifications', () => {
  const payload = {
    type: 'push_approval',
    challenge_id: 'c1',
    browser: 'Chrome',
    os: 'macOS',
    app_name: 'Acme Portal',
    location: { city: 'Lisbon', country: 'Portugal' },
  };
  it.each([true, false])(
    'shows the source, not a code; focuses an existing approval tab if present (%s)',
    async (existing) => {
      const url = 'https://app.example/web/push-approval?challenge_id=c1';
      const sw = worker(existing ? url : undefined);
      await sw.dispatch('push', { data: { json: () => payload } });
      expect(sw.notifications).toHaveLength(1);
      const notice = sw.notifications[0];
      expect(notice.title).toContain('Acme Portal');
      for (const detail of ['Chrome', 'macOS', 'Lisbon', 'Portugal']) expect(notice.body).toContain(detail);
      expect(notice.title + ' ' + notice.body).not.toMatch(/\d{6}/);
      await sw.dispatch('notificationclick', { notification: { data: notice.data, close() {} } });
      expect(sw.visits).toEqual([(existing ? 'focus ' : 'open ') + url]);
    },
  );
  it('defaults the approval path when the registration URL has no query', async () => {
    const sw = worker(undefined, '');
    await sw.dispatch('push', { data: { json: () => payload } });
    await sw.dispatch('notificationclick', { notification: { data: sw.notifications[0].data, close() {} } });
    expect(sw.visits).toEqual(['open https://app.example/push-approval?challenge_id=c1']);
  });
  it('ignores unrelated messages and malformed JSON', async () => {
    const sw = worker();
    for (const json of [
      () => ({ ...payload, type: 'other' }),
      () => {
        throw SyntaxError();
      },
    ])
      await sw.dispatch('push', { data: { json } });
    expect(sw.notifications).toEqual([]);
  });
});
