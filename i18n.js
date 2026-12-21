const cache = new Map();

export function t(key, substitutions) {
  const cacheKey = substitutions === undefined ? key : `${key}::${JSON.stringify(substitutions)}`;
  if (cache.has(cacheKey)) return cache.get(cacheKey);

  let message = '';
  try {
    message = chrome.i18n?.getMessage?.(key, substitutions) || '';
  } catch {
    message = '';
  }
  const value = message || key;
  cache.set(cacheKey, value);
  return value;
}

export function applyI18n(root = document) {
  for (const node of root.querySelectorAll('[data-i18n]')) {
    node.textContent = t(node.dataset.i18n);
  }
  for (const node of root.querySelectorAll('[data-i18n-title]')) {
    node.title = t(node.dataset.i18nTitle);
  }
  for (const node of root.querySelectorAll('[data-i18n-aria]')) {
    node.setAttribute('aria-label', t(node.dataset.i18nAria));
  }
  for (const node of root.querySelectorAll('[data-i18n-placeholder]')) {
    node.placeholder = t(node.dataset.i18nPlaceholder);
  }
  const language = chrome.i18n?.getUILanguage?.();
  if (language) document.documentElement.lang = language;
}
