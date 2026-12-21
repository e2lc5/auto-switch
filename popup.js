import { MESSAGE_TYPES, MODES, ROUTES, getActiveProfile } from './core.js';
import { applyI18n, t } from './i18n.js';

const STATUS_ICONS = Object.freeze({
  globe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M3 12h18M12 3a14.5 14.5 0 0 1 0 18M12 3a14.5 14.5 0 0 0 0 18"></path></svg>',
  server: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4" width="17" height="7" rx="2.2"></rect><rect x="3.5" y="13" width="17" height="7" rx="2.2"></rect><path d="M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6"></path></svg>',
  split: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6.5h7.5l-2.4-2.4M20 17.5h-7.5l2.4 2.4"></path><circle cx="17.5" cy="6.5" r="3"></circle><circle cx="6.5" cy="17.5" r="3"></circle></svg>',
  route: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 5v6a3 3 0 0 0 3 3h8"></path><path d="m13 11 3 3-3 3"></path></svg>',
});

const els = {
  statusCard: document.getElementById('status-card'),
  profileSelect: document.getElementById('profile-select'),
  profileHint: document.getElementById('profile-hint'),
  brandSub: document.getElementById('brand-sub'),
  modeButtons: Array.from(document.querySelectorAll('.mode-card')),
  openOptions: document.getElementById('open-options'),
  openOptionsFooter: document.getElementById('open-options-footer'),
  editProfiles: document.getElementById('edit-profiles'),
  toast: document.getElementById('toast'),
};

const state = {
  current: null,
  busy: false,
  refreshInFlight: false,
  profileSignature: '',
  toastTimer: null,
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function iconBubble(name) {
  const bubble = el('span', 'status-icon');
  bubble.innerHTML = STATUS_ICONS[name];
  return bubble;
}

function buildCopy(title, description) {
  const copy = el('div', 'status-copy');
  copy.append(el('h2', 'status-title', title), el('p', 'status-desc', description));
  return copy;
}

function buildEndpointRow(profile) {
  const row = el('div', 'endpoint-row');
  let host = profile.host || '';
  if (host.includes(':') && !host.startsWith('[')) host = `[${host}]`;
  row.append(el('span', 'endpoint-chip', `${profile.scheme.toUpperCase()} · ${host}:${profile.port}`));

  const bypassCount = Array.isArray(profile.bypassList) ? profile.bypassList.length : 0;
  row.append(el(
    'span',
    'bypass-note',
    bypassCount ? t('bypassCount').replace('{COUNT}', String(bypassCount)) : t('allProxied'),
  ));
  return row;
}

function buildStat(label, value) {
  const stat = el('div', 'stat');
  stat.append(el('span', 'stat-label', label), el('span', 'stat-value', value));
  return stat;
}

function showToast(message) {
  clearTimeout(state.toastTimer);
  els.toast.textContent = message;
  els.toast.classList.add('visible');
  state.toastTimer = setTimeout(() => {
    els.toast.classList.remove('visible');
  }, 3000);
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
  els.profileSelect.disabled = disabled || !state.current?.config.profiles.length;
}

function renderModes() {
  const currentMode = state.current?.config.mode;
  for (const button of els.modeButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === currentMode));
  }
}

function renderProfileSelect() {
  const config = state.current.config;
  const signature = config.profiles
    .map((profile) => [profile.id, profile.name, profile.scheme, profile.host, profile.port].join('|'))
    .join('||') + `::${config.activeProfileId}`;

  if (signature !== state.profileSignature) {
    state.profileSignature = signature;
    const options = config.profiles.map((profile) => {
      const option = document.createElement('option');
      option.value = profile.id;
      option.textContent = `${profile.name} · ${profile.scheme.toUpperCase()} ${profile.host}:${profile.port}`;
      return option;
    });
    els.profileSelect.replaceChildren(...options);
  }
  els.profileSelect.value = config.activeProfileId;

  if (config.mode === MODES.DIRECT) {
    els.profileHint.textContent = t('profileHintDirect');
  } else if (config.mode === MODES.PROXY) {
    els.profileHint.textContent = t('profileHintProxy');
  } else {
    els.profileHint.textContent = t('profileHintAuto');
  }
}

function renderStatus() {
  const { config, runtime } = state.current;
  const mode = config.mode;
  const profile = getActiveProfile(config);
  const card = els.statusCard;

  card.dataset.mode = mode;
  card.replaceChildren();

  const top = el('div', 'status-top');
  const pill = el('span', 'status-pill');
  pill.append(el('span', 'status-dot'), document.createTextNode(t('statusCurrent')));
  top.append(pill, el('span', 'status-mode', t(`mode${mode.charAt(0).toUpperCase()}${mode.slice(1)}`)));
  card.append(top);

  const control = state.current.proxy?.levelOfControl;
  if (control && control !== 'controlled_by_this_extension') {
    const warn = el('div', 'proxy-warning');
    warn.append(
      el('strong', 'proxy-warning-title', t('proxyWarningTitle')),
      el('span', 'proxy-warning-desc', t('proxyWarningDesc').replace('{CONTROL}', control)),
    );
    card.append(warn);
  }

  if (mode === MODES.DIRECT) {
    const main = el('div', 'status-main');
    main.append(iconBubble('globe'), buildCopy(t('directTitle'), t('directDesc')));
    card.append(main);
    return;
  }

  if (mode === MODES.PROXY) {
    const main = el('div', 'status-main');
    main.append(iconBubble('server'), buildCopy(t('proxyTitle'), profile ? profile.name : t('proxyNoProfile')));
    card.append(main);
    if (profile) card.append(buildEndpointRow(profile));
    return;
  }

  const rules = config.auto?.rules || [];
  const directCount = rules.filter((rule) => rule.route === ROUTES.DIRECT).length;
  const proxyCount = rules.length - directCount;
  const learned = runtime?.learned?.[0];

  const main = el('div', 'status-main');
  main.append(iconBubble('split'), buildCopy(t('autoTitle'), t('autoDesc')));
  card.append(main);

  const stats = el('div', 'auto-stats');
  stats.append(
    buildStat(t('autoStatDirect'), `${directCount}`),
    buildStat(t('autoStatProxy'), `${proxyCount}`),
  );
  card.append(stats);

  const learnRow = el('div', 'learn-row');
  const learnIcon = iconBubble('route');
  learnIcon.classList.add('learn-icon');
  learnRow.append(learnIcon);
  learnRow.append(el(
    'span',
    learned ? 'learn-text learned' : 'learn-text',
    learned
      ? t('autoLastLearned').replace('{PATTERN}', learned.pattern)
      : t('autoNoLearned'),
  ));
  card.append(learnRow);

  const actions = el('div', 'status-actions');
  actions.append(
    el('span', 'auto-note', t('autoTimeoutNote').replace('{SEC}', String(config.auto?.timeoutSec ?? 10))),
  );
  const manage = el('button', 'soft-button');
  manage.type = 'button';
  manage.textContent = t('autoManage');
  manage.addEventListener('click', () => openOptions('auto'));
  actions.append(manage);
  card.append(actions);
}

function render() {
  if (!state.current) return;
  renderModes();
  renderProfileSelect();
  renderStatus();
  syncBusy();
}

function applyState(nextState) {
  if (!nextState) return;
  state.current = nextState;
  render();
}

async function refresh(options = {}) {
  if (state.refreshInFlight) return;
  state.refreshInFlight = true;
  try {
    applyState(await send({ type: MESSAGE_TYPES.GET_STATE }));
  } catch (error) {
    if (!options.silent) showToast(error.message);
  } finally {
    state.refreshInFlight = false;
  }
}

async function performAction(action, successMessage) {
  if (state.busy) return;
  state.busy = true;
  syncBusy();
  try {
    applyState(await action());
    if (successMessage) showToast(successMessage);
  } catch (error) {
    showToast(error?.message || t('actionFailed'));
    render();
  } finally {
    state.busy = false;
    syncBusy();
  }
}

for (const button of els.modeButtons) {
  button.addEventListener('click', () => {
    const mode = button.dataset.mode;
    if (!state.current || state.busy || state.current.config.mode === mode) return;
    performAction(() => send({ type: MESSAGE_TYPES.SET_MODE, mode }));
  });
}

els.profileSelect.addEventListener('change', () => {
  const profileId = els.profileSelect.value;
  if (!state.current || state.busy || state.current.config.activeProfileId === profileId) return;
  performAction(() => send({ type: MESSAGE_TYPES.SET_ACTIVE_PROFILE, profileId }));
});

function openOptions(section) {
  const url = chrome.runtime.getURL(`options.html${section ? `#${section}` : ''}`);
  if (chrome.tabs?.create) {
    chrome.tabs.create({ url }).catch(() => chrome.runtime.openOptionsPage());
  } else {
    chrome.runtime.openOptionsPage();
  }
}

els.openOptions.addEventListener('click', () => openOptions(''));
els.openOptionsFooter.addEventListener('click', () => openOptions(''));
els.editProfiles.addEventListener('click', () => openOptions('profiles'));

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refresh({ silent: true });
});

window.addEventListener('focus', () => refresh({ silent: true }));

setInterval(() => {
  const current = state.current;
  if (!current || state.refreshInFlight || state.busy) return;
  if (current.config.mode !== MODES.AUTO) return;
  refresh({ silent: true });
}, 1000);

applyI18n();
els.brandSub.textContent = t('brandSub');
refresh();
