const scripts = new Map<string, Promise<void>>();

/** Forgets the load of one script, as a new page does. For tests, which share one page. */
export const forgetScriptLoad = (key: string) => {
  scripts.delete(key);
};

/**
 * Loads a third-party script once per page, keyed by `key`. A global that is already present (the host page or a
 * fake put it there) means no script is added. A failed load is forgotten, so the next call tries once more.
 * `dataset` is copied to the script tag, so the page can tell which part of the SDK added it.
 */
export const loadScriptOnce = (
  key: string,
  src: string,
  isLoaded: () => boolean,
  dataset: Record<string, string> = {},
): Promise<void> => {
  if (isLoaded()) return Promise.resolve();
  const existing = scripts.get(key);
  if (existing) return existing;

  const loading = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    Object.assign(script.dataset, dataset);
    script.addEventListener('load', () => resolve());
    script.addEventListener('error', () => {
      scripts.delete(key);
      script.remove();
      reject(new Error(`The script ${src} did not load`));
    });
    document.head.appendChild(script);
  });
  scripts.set(key, loading);
  return loading;
};
