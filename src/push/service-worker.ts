import source from './passflow-push-sw.js?raw';

/**
 * The source of the Passflow push service worker, for apps that serve it from a route instead of copying
 * `@passflow/react/passflow-push-sw.js` into their public folder. Serve it as `application/javascript` on the origin of
 * the approval page, and register it with that page's path in the `approval` query, for example
 * `navigator.serviceWorker.register('/passflow-push-sw.js?approval=/web/push-approval')`.
 */
export const PASSFLOW_PUSH_SERVICE_WORKER: string = source;
