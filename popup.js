import {
  AUTO_PHASES,
  MESSAGE_TYPES,
  MODES,
  computeRemainingMs,
  getActiveProfile,
} from './core.js';

const MODE_LABELS = Object.freeze({
  [MODES.DIRECT]: '直连',
  [MODES.PROXY]: '代理',
  [MODES.AUTO]: '自动',
});

const STATUS_ICONS = Object.freeze({
  globe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M3 12h18M12 3a14.5 14.5 0 0 1 0 18M12 3a14.5 14.5 0 0 0 0 18"></path></svg>',
  server: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4" width="17" height="7" rx="2.2"></rect><rect x="3.5" y="13" width="17" height="7" rx="2.2"></rect><path d="M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6"></path></svg>',
  timer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="7.5"></circle><path d="M12 9.5V13l2.4 1.5M9.5 2.5h5M12 2.5v3"></path></svg>',
  reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4v5h5"></path><path d="M5.5 9a7.5 7.5 0 1 1-.3 6.2"></path></svg>',
});

const els = {
  statusCard: document.getElementById('status-card'),
  profileSelect: document.getElementById('profile-select'),
  profileHint: document.getElementById('profile-hint'),
  modeButtons: Array.from(document.querySelectorAll('.mode-card')),
  openOptions: document.getElementById('open-options'),
  openOptionsFooter: document.getElementById('open-options-footer'),
  editProfiles: document.getElementById('edit-profiles'),
  toast: document.getElementById('toast'),
};

const state = {
  current: null,
  receivedAt: 0,
  remainingMsAtReceive: 0,
  busy: false,
  refreshInFlight: false,
  lastZeroRefreshAt: 0,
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

function buildFact(label, value) {
  const fact = el('div', 'fact');
  fact.append(el('span', 'fact-label', label), el('span', 'fact-value', value));
  return fact;
}

function buildEndpointRow(profile) {
  const row = el('div', 'endpoint-row');
  let host = profile.host || '';
  if (host.includes(':') && !host.startsWith('[')) host = `[${host}]`;
  row.append(el('span', 'endpoint-chip', `${profile.scheme.toUpperCase()} · ${host}:${profile.port}`));

  const bypassCount = Array.isArray(profile.bypassList) ? profile.bypassList.length : 0;
  row.append(el('span', 'bypass-note', bypassCount ? `绕过 ${bypassCount} 条` : '全部走代理'));
  return row;
}

function buildResetButton() {
  const button = el('button', 'soft-button');
  button.type = 'button';
  const icon = el('span');
  icon.innerHTML = STATUS_ICONS.reset;
  button.append(icon, document.createTextNode('重新计时'));
  button.addEventListener('click', () => {
    performAction(() => send({ type: MESSAGE_TYPES.RESET_AUTO }), '已重新计时');
  });
  return button;
}

function formatRemaining(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0.0';
  if (seconds >= 99.95) return String(Math.ceil(seconds));
  return seconds.toFixed(1);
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
    throw new Error('无法连接扩展后台，请重新加载扩展');
  }
  if (!response) throw new Error('扩展后台没有响应');
  if (!response.ok) throw new Error(response.error || '操作失败');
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
    els.profileHint.textContent = '切换至代理或自动模式时使用';
  } else if (config.mode === MODES.PROXY) {
    els.profileHint.textContent = '代理模式正在使用此配置';
  } else {
    els.profileHint.textContent = '自动模式倒计时结束后使用此配置';
  }
}

function renderStatus() {
  const { config, auto, now } = state.current;
  const mode = config.mode;
  const profile = getActiveProfile(config);
  const card = els.statusCard;

  card.dataset.mode = mode;
  if (mode === MODES.AUTO) {
    card.dataset.phase = auto.phase;
  } else {
    delete card.dataset.phase;
  }
  card.replaceChildren();

  const top = el('div', 'status-top');
  const pill = el('span', 'status-pill');
  pill.append(el('span', 'status-dot'), document.createTextNode('当前状态'));
  top.append(pill, el('span', 'status-mode', MODE_LABELS[mode]));
  card.append(top);

  if (mode === MODES.DIRECT) {
    const main = el('div', 'status-main');
    main.append(iconBubble('globe'), buildCopy('直连模式已启用', '所有流量直接连接，不经过代理服务器。'));
    const actions = el('div', 'status-actions');
    actions.append(el('span', 'auto-note', '切换模式后立即生效，无需刷新页面'));
    card.append(main, actions);
    return;
  }

  if (mode === MODES.PROXY) {
    const main = el('div', 'status-main');
    main.append(iconBubble('server'), buildCopy('代理已启用', profile ? profile.name : '未选择代理配置'));
    card.append(main);
    if (profile) card.append(buildEndpointRow(profile));
    const actions = el('div', 'status-actions');
    actions.append(el('span', 'auto-note', '代理设置立即生效，无需刷新页面'));
    card.append(actions);
    return;
  }

  if (auto.phase === AUTO_PHASES.WAITING) {
    const main = el('div', 'status-main');
    main.append(iconBubble('timer'), buildCopy('倒计时中', `触发请求：${auto.triggerHost || '未知地址'}`));
    card.append(main);

    const panel = el('div', 'countdown-panel');
    const head = el('div', 'countdown-head');
    head.append(
      el('span', 'countdown-value', formatRemaining(computeRemainingMs(auto, now) / 1000)),
      el('span', 'countdown-unit', `秒后切换到「${profile ? profile.name : '代理'}」`),
    );
    const progress = el('div', 'progress');
    progress.append(el('div', 'progress-fill'));
    panel.append(head, progress);
    card.append(panel);

    const actions = el('div', 'status-actions');
    actions.append(el('span', 'auto-note', '倒计时期间保持直连'), buildResetButton());
    card.append(actions);
    return;
  }

  if (auto.phase === AUTO_PHASES.PROXIED) {
    const main = el('div', 'status-main');
    main.append(iconBubble('server'), buildCopy('已切换到代理', profile ? profile.name : '未选择代理配置'));
    card.append(main);
    if (profile) card.append(buildEndpointRow(profile));
    const actions = el('div', 'status-actions');
    actions.append(el('span', 'auto-note', `触发请求：${auto.triggerHost || '未知地址'}`), buildResetButton());
    card.append(actions);
    return;
  }

  const main = el('div', 'status-main');
  main.append(
    iconBubble('timer'),
    buildCopy('等待请求', `发起网页请求后开始 ${config.autoDelaySec} 秒倒计时，结束后自动切换到代理。`),
  );
  card.append(main);

  const facts = el('div', 'auto-facts');
  facts.append(
    buildFact('等待时间', `${config.autoDelaySec} 秒`),
    buildFact('目标代理', profile ? profile.name : '未配置'),
  );
  card.append(facts);
}

function updateCountdown() {
  const current = state.current;
  if (!current) return;
  const { config, auto } = current;
  if (config.mode !== MODES.AUTO || auto.phase !== AUTO_PHASES.WAITING) return;

  const elapsed = performance.now() - state.receivedAt;
  const remainingMs = Math.max(0, state.remainingMsAtReceive - elapsed);
  const valueEl = els.statusCard.querySelector('.countdown-value');
  const fillEl = els.statusCard.querySelector('.progress-fill');

  if (valueEl) valueEl.textContent = formatRemaining(remainingMs / 1000);
  if (fillEl) {
    const total = Math.max(1, auto.deadline - auto.triggerAt);
    const ratio = Math.max(0, Math.min(1, remainingMs / total));
    fillEl.style.transform = `scaleX(${ratio})`;
  }

  if (remainingMs <= 0 && !state.refreshInFlight && performance.now() - state.lastZeroRefreshAt > 500) {
    state.lastZeroRefreshAt = performance.now();
    refresh({ silent: true });
  }
}

function render() {
  if (!state.current) return;
  renderModes();
  renderProfileSelect();
  renderStatus();
  syncBusy();
  updateCountdown();
}

function applyState(nextState) {
  if (!nextState) return;
  state.current = nextState;
  state.receivedAt = performance.now();
  state.remainingMsAtReceive = computeRemainingMs(nextState.auto, nextState.now);
  render();
}

async function refresh(options = {}) {
  if (state.refreshInFlight) return;
  state.refreshInFlight = true;
  try {
    const nextState = await send({ type: MESSAGE_TYPES.GET_STATE });
    applyState(nextState);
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
    const nextState = await action();
    applyState(nextState);
    if (successMessage) showToast(successMessage);
  } catch (error) {
    showToast(error?.message || '操作失败');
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

function openOptions() {
  chrome.runtime.openOptionsPage();
}

els.openOptions.addEventListener('click', openOptions);
els.openOptionsFooter.addEventListener('click', openOptions);
els.editProfiles.addEventListener('click', openOptions);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refresh({ silent: true });
});

window.addEventListener('focus', () => {
  refresh({ silent: true });
});

setInterval(updateCountdown, 100);
setInterval(() => {
  const current = state.current;
  if (!current || state.refreshInFlight || state.busy) return;
  if (current.config.mode !== MODES.AUTO) return;
  if (current.auto.phase === AUTO_PHASES.PROXIED) return;
  refresh({ silent: true });
}, 500);
refresh();
