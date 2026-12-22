import { MESSAGE_TYPES, MODES } from './core.js';
import { applyI18n, t } from './i18n.js';

const els = {
  modeButtons: Array.from(document.querySelectorAll('.mode-card')),
  failList: document.getElementById('fail-list'),
  failCount: document.getElementById('fail-count'),
  clearFailures: document.getElementById('clear-failures'),
  openOptions: document.getElementById('open-options'),
  openOptionsFooter: document.getElementById('open-options-footer'),
  brandSub: document.getElementById('brand-sub'),
  toast: document.getElementById('toast'),
};

const state = {
  current: null,
  busy: false,
  refreshInFlight: false,
  toastTimer: null,
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function showToast(message) {
  clearTimeout(state.toastTimer);
  els.toast.textContent = message;
  els.toast.classList.add('visible');
  state.toastTimer = setTimeout(() => {
    els.toast.classList.remove('visible');
  }, 2600);
}

async function send(message) {
  let response;
  try {
    response = await chrome.runtime.sendMessage(message);
  } catch {
    throw new Error(t('backgroundUnavailable'));
  }
  if (!response) throw new Error(t('backgroundNoResponse'));
  if (!response.ok) throw new Error(response.error || t('actionFailed'));
  return response.state;
}

function syncBusy() {
  const disabled = state.busy || !state.current;
  for (const button of els.modeButtons) {
    button.disabled = disabled;
  }
  if (disabled) {
    els.clearFailures.disabled = true;
  }
}

function renderModes() {
  const currentMode = state.current?.config.mode;
  for (const button of els.modeButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === currentMode));
  }
}

function renderFailures() {
  const current = state.current;
  if (!current) return;

  const failures = current.runtime?.failures || [];
  const mode = current.config.mode;

  els.failCount.textContent = String(failures.length);
  els.failCount.classList.toggle('active', failures.length > 0);
  els.clearFailures.disabled = state.busy || failures.length === 0;

  els.failList.replaceChildren();

  if (!failures.length) {
    els.failList.append(el('div', 'fail-empty', mode === MODES.AUTO ? t('failEmpty') : t('failNeedAuto')));
    return;
  }

  for (const item of failures) {
    const row = el('div', 'fail-row');

    row.append(el(
      'span',
      `fail-kind ${item.kind === 'timeout' ? 'timeout' : 'reset'}`,
      item.kind === 'timeout' ? t('failKindTimeout') : t('failKindReset'),
    ));

    const main = el('div', 'fail-main');
    main.append(el('span', 'fail-pattern', item.pattern));
    if (item.count > 1) main.append(el('span', 'fail-times', `×${item.count}`));
    row.append(main);

    const add = el('button', 'fail-add', t('failAdd'));
    add.type = 'button';
    add.disabled = state.busy;
    add.title = t('failAddTitle');
    add.addEventListener('click', async () => {
      const ok = await performAction(
        () => send({ type: MESSAGE_TYPES.ADD_RULE, pattern: item.pattern, route: 'proxy' }),
        t('ruleAdded'),
      );
      // 规则已写入并重建 PAC，刷新出问题的页面让它立即走代理
      if (ok) reloadTab(item.tabId);
    });
    row.append(add);

    els.failList.append(row);
  }
}

function render() {
  if (!state.current) return;
  renderModes();
  renderFailures();
  syncBusy();
}

function applyState(nextState) {
  if (!nextState) return;
  state.current = nextState;
  render();
}

async function refresh({ silent = true } = {}) {
  if (state.refreshInFlight) return;
  state.refreshInFlight = true;
  try {
    applyState(await send({ type: MESSAGE_TYPES.GET_STATE }));
  } catch (error) {
    if (!silent) showToast(error.message);
  } finally {
    state.refreshInFlight = false;
  }
}

async function performAction(action, successMessage) {
  if (state.busy) return false;
  state.busy = true;
  render();
  try {
    applyState(await action());
    if (successMessage) showToast(successMessage);
    return true;
  } catch (error) {
    showToast(error?.message || t('actionFailed'));
    return false;
  } finally {
    state.busy = false;
    render();
  }
}

/**
 * 刷新记录失败的那个标签页，让新规则立即生效。
 */
function reloadTab(tabId) {
  if (!Number.isInteger(tabId) || tabId < 0) return;
  try {
    chrome.tabs.reload(tabId, {}, () => {
      void chrome.runtime.lastError;
    });
  } catch {}
}

for (const button of els.modeButtons) {
  button.addEventListener('click', () => {
    const mode = button.dataset.mode;
    if (!state.current || state.busy || state.current.config.mode === mode) return;
    performAction(() => send({ type: MESSAGE_TYPES.SET_MODE, mode }));
  });
}

els.clearFailures.addEventListener('click', () => {
  if (!state.current || state.busy) return;
  performAction(() => send({ type: MESSAGE_TYPES.CLEAR_FAILURES }), t('failCleared'));
});

function openOptions() {
  const url = chrome.runtime.getURL('options.html#auto');
  if (chrome.tabs?.create) {
    chrome.tabs.create({ url }).catch(() => chrome.runtime.openOptionsPage());
  } else {
    chrome.runtime.openOptionsPage();
  }
}

els.openOptions.addEventListener('click', openOptions);
els.openOptionsFooter.addEventListener('click', openOptions);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refresh();
});

window.addEventListener('focus', () => refresh());

setInterval(() => {
  if (!state.current || state.refreshInFlight || state.busy) return;
  refresh();
}, 1500);

applyI18n();
els.brandSub.textContent = t('brandSub');
refresh({ silent: false });
