import {
  DEFAULT_BYPASS_LIST,
  LIMITS,
  MESSAGE_TYPES,
  MODES,
  ROUTES,
  createDefaultConfig,
  createDefaultProfile,
  createId,
  buildPacScript,
  findBypassMatch,
  findRuleForHost,
  normalizeBypassList,
  normalizePattern,
  runPacForHost,
  sanitizeSettingsDraft,
  validateAuto,
  validateSettingsDraft,
} from './core.js';
import { applyI18n, t } from './i18n.js';

const SCHEME_HELP_KEYS = Object.freeze({
  http: 'schemeHttpHelp',
  https: 'schemeHttpsHelp',
  socks4: 'schemeSocks4Help',
  socks5: 'schemeSocks5Help',
});

const SERVER_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4" width="17" height="7" rx="2.2"></rect><rect x="3.5" y="13" width="17" height="7" rx="2.2"></rect><path d="M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6"></path></svg>';
const PIN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v4"></path><path d="M9.6 3.5h4.8l-.6 4.3 2.8 3.1a1 1 0 0 1-.7 1.7H8.1a1 1 0 0 1-.7-1.7l2.8-3.1-.6-4.3Z"></path></svg>';
const TRASH_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"></path><path d="M9.5 4.5h5"></path><path d="M6.5 7l.8 12.2a1.8 1.8 0 0 0 1.8 1.7h5.8a1.8 1.8 0 0 0 1.8-1.7L17.5 7"></path><path d="M10.5 11v6M13.5 11v6"></path></svg>';
const MOVE_RIGHT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h15"></path><path d="m13.5 6.5 5.5 5.5-5.5 5.5"></path></svg>';
const MOVE_LEFT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12H5"></path><path d="m10.5 6.5-5.5 5.5 5.5 5.5"></path></svg>';

const EDITOR_TEMPLATE = `
  <div class="editor-head">
    <div class="editor-title-wrap">
      <div class="editor-title-row">
        <h3>${t('editorTitle')}</h3>
        <span class="badge badge-current" data-role="active-badge" hidden>${t('activeButton')}</span>
      </div>
      <p class="editor-subtitle" data-role="subtitle"></p>
    </div>
    <div class="editor-head-actions">
      <button class="chip-button" type="button" data-action="set-active"></button>
      <button class="danger-ghost-button compact" type="button" data-action="delete">${t('deleteProfileButton')}</button>
      <button class="icon-button editor-close" type="button" data-action="close" title="${t('editorCloseTitle')}" aria-label="${t('editorCloseTitle')}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>
      </button>
    </div>
  </div>
  <div class="form-grid">
    <div class="form-field full">
      <label for="profile-name">${t('fieldName')}</label>
      <input id="profile-name" data-field="name" type="text" maxlength="${LIMITS.MAX_NAME_LENGTH}" autocomplete="off" spellcheck="false" placeholder="Proxy">
      <p class="field-error" data-error-for="name"></p>
    </div>
    <div class="form-field scheme">
      <label for="profile-scheme">${t('fieldScheme')}</label>
      <select id="profile-scheme" data-field="scheme">
        <option value="http">HTTP</option>
        <option value="https">HTTPS</option>
        <option value="socks4">SOCKS4</option>
        <option value="socks5">SOCKS5</option>
      </select>
      <p class="field-help" data-role="scheme-help"></p>
      <p class="field-error" data-error-for="scheme"></p>
    </div>
    <div class="form-field host">
      <label for="profile-host">${t('fieldHost')}</label>
      <input id="profile-host" data-field="host" type="text" maxlength="${LIMITS.MAX_HOST_LENGTH}" autocomplete="off" spellcheck="false" placeholder="127.0.0.1">
      <p class="field-error" data-error-for="host"></p>
    </div>
    <div class="form-field port">
      <label for="profile-port">${t('fieldPort')}</label>
      <input id="profile-port" data-field="port" type="number" min="${LIMITS.MIN_PORT}" max="${LIMITS.MAX_PORT}" step="1" inputmode="numeric" placeholder="10808">
      <p class="field-error" data-error-for="port"></p>
    </div>
    <div class="form-field username">
      <label for="profile-username">${t('fieldUsername')} <span class="optional">${t('optional')}</span></label>
      <input id="profile-username" data-field="username" type="text" maxlength="${LIMITS.MAX_CREDENTIAL_LENGTH}" autocomplete="off" spellcheck="false">
      <p class="field-error" data-error-for="username"></p>
    </div>
    <div class="form-field password">
      <label for="profile-password">${t('fieldPassword')} <span class="optional">${t('optional')}</span></label>
      <div class="password-wrap">
        <input id="profile-password" data-field="password" type="password" maxlength="${LIMITS.MAX_CREDENTIAL_LENGTH}" autocomplete="new-password">
        <button class="reveal-button" type="button" data-action="toggle-password">${t('showPassword')}</button>
      </div>
      <p class="field-error" data-error-for="password"></p>
    </div>
    <div class="form-field full">
      <label for="profile-bypass">${t('fieldBypass')}</label>
      <textarea id="profile-bypass" data-field="bypassList" rows="4" spellcheck="false" placeholder="localhost"></textarea>
      <p class="field-help">${t('bypassHelp')}</p>
      <p class="field-error" data-error-for="bypassList"></p>
    </div>
  </div>
`;

const els = {
  modePill: document.getElementById('mode-pill'),
  profileList: document.getElementById('profile-list'),
  profileCount: document.getElementById('profile-count'),
  profilesLayout: document.querySelector('.profiles-layout'),
  editorPanel: document.getElementById('editor-panel'),
  addProfile: document.getElementById('add-profile'),
  defaultRoute: document.getElementById('default-route'),
  autoTimeout: document.getElementById('auto-timeout'),
  timeoutError: document.getElementById('timeout-error'),
  routeTestInput: document.getElementById('route-test-input'),
  routeTestRun: document.getElementById('route-test-run'),
  routeTestResult: document.getElementById('route-test-result'),
  rulesCount: document.getElementById('rules-count'),
  exportConfig: document.getElementById('export-config'),
  importConfig: document.getElementById('import-config'),
  importFile: document.getElementById('import-file'),
  restoreDefaults: document.getElementById('restore-defaults'),
  saveBar: document.getElementById('save-bar'),
  saveDot: document.getElementById('save-dot'),
  saveStatusText: document.getElementById('save-status-text'),
  discardChanges: document.getElementById('discard-changes'),
  saveChanges: document.getElementById('save-changes'),
  toast: document.getElementById('toast'),
};

const navItems = Array.from(document.querySelectorAll('.nav-item'));
const routeButtons = Array.from(els.defaultRoute.querySelectorAll('button'));

const panels = {};
for (const root of document.querySelectorAll('.rule-panel')) {
  const route = root.dataset.route;
  panels[route] = {
    route,
    root,
    list: root.querySelector('[data-role="list"]'),
    count: root.querySelector('[data-role="count"]'),
    search: root.querySelector('[data-role="search"]'),
    input: root.querySelector('[data-role="input"]'),
    error: root.querySelector('[data-role="error"]'),
    add: root.querySelector('[data-action="add"]'),
    clear: root.querySelector('[data-action="clear"]'),
    query: '',
    message: '',
  };
}

let persistedMode = MODES.DIRECT;
let persisted = null;
let draft = null;
let selectedId = null;
let editorOpen = false;
let validationErrors = null;
let editorEls = null;
let busy = false;
let toastTimer = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function cloneSettings(config) {
  return {
    profiles: config.profiles.map((profile) => ({
      ...profile,
      bypassList: [...(profile.bypassList || [])],
    })),
    activeProfileId: config.activeProfileId,
    auto: {
      defaultRoute: config.auto?.defaultRoute === ROUTES.PROXY ? ROUTES.PROXY : ROUTES.DIRECT,
      timeoutSec: config.auto?.timeoutSec ?? LIMITS.DEFAULT_TIMEOUT_SEC,
      rules: (config.auto?.rules || []).map((rule) => ({ ...rule })),
    },
  };
}

function numberKey(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const number = Number(raw);
  return Number.isFinite(number) ? String(number) : raw;
}

// 地址名单与默认通道是即时保存的，这里只比较需要手动保存的代理配置
function serializeSettings(settings) {
  return JSON.stringify({
    activeProfileId: settings.activeProfileId,
    profiles: settings.profiles.map((profile) => ({
      id: profile.id,
      name: String(profile.name ?? '').trim(),
      scheme: profile.scheme,
      host: String(profile.host ?? '').trim(),
      port: numberKey(profile.port),
      username: String(profile.username ?? ''),
      password: String(profile.password ?? ''),
      bypassList: normalizeBypassList(profile.bypassList || []),
    })),
  });
}

function isDirty() {
  if (!draft || !persisted) return false;
  return serializeSettings(draft) !== serializeSettings(persisted);
}

function showToast(message) {
  clearTimeout(toastTimer);
  els.toast.textContent = message;
  els.toast.classList.add('visible');
  toastTimer = setTimeout(() => {
    els.toast.classList.remove('visible');
  }, 3200);
}

async function fetchState() {
  let response;
  try {
    response = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.GET_STATE });
  } catch {
    throw new Error(t('backgroundUnavailable'));
  }
  if (!response?.ok) throw new Error(response?.error || t('readStateFailed'));
  return response.state;
}

async function sendMessage(message) {
  try {
    return await chrome.runtime.sendMessage(message);
  } catch {
    throw new Error(t('backgroundUnavailable'));
  }
}

/**
 * 测试某个代理配置是否可达。结果缓存在 testResults 里，列表重绘后仍然保留。
 * 使用草稿里的配置，因此未保存的修改也会被测试。
 */
const testResults = new Map();

async function testProfileFromList(profile) {
  if (!profile || busy) return;
  if (testResults.get(profile.id)?.status === 'running') return;

  testResults.set(profile.id, { status: 'running' });
  renderProfileList();

  try {
    const response = await sendMessage({
      type: MESSAGE_TYPES.TEST_PROFILE,
      profile: {
        ...profile,
        bypassList: [...(profile.bypassList || [])],
      },
    });
    if (!response?.ok) throw new Error(response?.error || t('actionFailed'));

    const result = response.result || {};
    if (result.ok) {
      testResults.set(profile.id, {
        status: 'ok',
        text: t('testOk').replace('{MS}', String(result.latencyMs)),
      });
    } else {
      testResults.set(profile.id, {
        status: 'fail',
        text: t('testFail'),
        title: t('testFailDetail').replace('{MESSAGE}', result.error || 'unreachable'),
      });
    }
  } catch (error) {
    testResults.set(profile.id, {
      status: 'fail',
      text: t('testFail'),
      title: error?.message || '',
    });
  }
  renderProfileList();
}

function modeLabel(mode) {  const key = mode === MODES.PROXY ? 'modeProxy' : mode === MODES.AUTO ? 'modeAuto' : 'modeDirect';
  return t(key);
}

function getSelectedProfile() {
  if (!draft) return null;
  return draft.profiles.find((profile) => profile.id === selectedId) || null;
}

function renderModePill() {
  els.modePill.dataset.mode = persistedMode;
  els.modePill.textContent = t('modePill').replace('{MODE}', modeLabel(persistedMode));
}

function updateDirtyUi() {
  const dirty = Boolean(draft) && isDirty();
  els.saveChanges.disabled = !dirty || busy;
  els.discardChanges.disabled = !dirty || busy;
  els.saveBar.classList.toggle('dirty', dirty);
  els.saveDot.classList.toggle('dirty', dirty);
  if (!busy) {
    els.saveStatusText.textContent = dirty ? t('unsavedChanges') : t('savedAll');
  }
}

function setBusy(value) {
  busy = value;
  els.addProfile.disabled = busy;
  els.exportConfig.disabled = busy;
  els.importConfig.disabled = busy;
  els.restoreDefaults.disabled = busy;
  updateDirtyUi();
}

function formatHostPort(host, port) {
  const rawHost = String(host ?? '').trim();
  const rawPort = String(port ?? '').trim();
  if (!rawHost) return rawPort ? `:${rawPort}` : '—';
  let displayHost = rawHost;
  if (displayHost.includes(':') && !displayHost.startsWith('[')) {
    displayHost = `[${displayHost}]`;
  }
  return rawPort ? `${displayHost}:${rawPort}` : displayHost;
}

function renderProfileList() {
  if (!draft) return;
  const list = els.profileList;
  const previousScrollTop = list.scrollTop;
  list.replaceChildren();

  for (const profile of draft.profiles) {
    const selected = profile.id === selectedId;
    const item = el('div', `profile-item${selected ? ' selected' : ''}`);
    item.dataset.id = profile.id;
    item.tabIndex = 0;
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', String(selected));

    const icon = el('span', 'profile-item-icon');
    icon.dataset.scheme = profile.scheme;
    icon.innerHTML = SERVER_ICON;

    const main = el('span', 'profile-item-main');
    main.append(
      el('span', 'profile-item-name', String(profile.name ?? '').trim() || t('unnamedProfile')),
      el(
        'span',
        'profile-item-endpoint',
        `${String(profile.scheme || 'http').toUpperCase()} · ${formatHostPort(profile.host, profile.port)}`,
      ),
    );

    item.append(icon, main);
    if (profile.id === draft.activeProfileId) {
      item.append(el('span', 'badge badge-current', t('activeButton')));
    }

    // 明细右侧：测试该代理是否可达
    const result = testResults.get(profile.id);
    const actions = el('span', 'profile-item-actions');
    const test = el(
      'button',
      'profile-test',
      result?.status === 'running' ? t('testRunning') : t('testButton'),
    );
    test.type = 'button';
    test.disabled = result?.status === 'running';
    test.title = t('testProfileTitle');
    test.addEventListener('click', (event) => {
      event.stopPropagation();
      testProfileFromList(profile);
    });
    actions.append(test);

    if (result && result.status !== 'running') {
      const output = el('span', `profile-test-result ${result.status === 'ok' ? 'ok' : 'bad'}`, result.text);
      if (result.title) output.title = result.title;
      actions.append(output);
    }
    item.append(actions);

    item.addEventListener('click', () => selectProfile(profile.id));
    item.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      selectProfile(profile.id);
    });
    list.append(item);
  }

  list.scrollTop = previousScrollTop;
  const count = t('profileCount').replace('{COUNT}', String(draft.profiles.length));
  els.profileCount.textContent = editorOpen ? count : `${count} · ${t('listEditHint')}`;
}

function renderTimeoutError() {
  const message = validationErrors?.autoErrors?.fieldErrors?.timeoutSec || '';
  els.timeoutError.textContent = message;
  els.autoTimeout.classList.toggle('invalid', Boolean(message));
  if (message) {
    els.autoTimeout.setAttribute('aria-invalid', 'true');
  } else {
    els.autoTimeout.removeAttribute('aria-invalid');
  }
}

function renderFieldErrors() {
  if (!editorEls) return;
  const editor = els.editorPanel;
  editor.querySelectorAll('.field-error').forEach((node) => {
    node.textContent = '';
  });
  editor.querySelectorAll('[data-field]').forEach((node) => {
    node.classList.remove('invalid');
    node.removeAttribute('aria-invalid');
  });

  const errors = validationErrors?.fieldErrors?.[selectedId] || {};
  for (const [field, message] of Object.entries(errors)) {
    const errorNode = editor.querySelector(`[data-error-for="${field}"]`);
    if (errorNode) errorNode.textContent = message;
    const input = editor.querySelector(`[data-field="${field}"]`);
    if (input) {
      input.classList.add('invalid');
      input.setAttribute('aria-invalid', 'true');
    }
  }
}

function clearFieldError(profileId, field) {
  const errors = validationErrors?.fieldErrors?.[profileId];
  if (errors) delete errors[field];

  if (selectedId !== profileId || !editorEls) return;
  const errorNode = els.editorPanel.querySelector(`[data-error-for="${field}"]`);
  if (errorNode) errorNode.textContent = '';
  const input = els.editorPanel.querySelector(`[data-field="${field}"]`);
  if (input) {
    input.classList.remove('invalid');
    input.removeAttribute('aria-invalid');
  }
}

function renderDefaultRoute() {
  const route = draft?.auto?.defaultRoute === ROUTES.PROXY ? ROUTES.PROXY : ROUTES.DIRECT;
  for (const button of routeButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.route === route));
  }
}

function buildRuleRow(rule, route) {
  const row = el('div', 'rule-row');

  // 方向箭头放在最前面，明确表示点击后移动到哪一侧
  const move = el('button', `rule-icon move${rule.locked ? ' blocked' : ''}`);
  move.type = 'button';
  move.innerHTML = route === ROUTES.DIRECT ? MOVE_RIGHT_ICON : MOVE_LEFT_ICON;
  move.title = rule.locked
    ? t('ruleLockedBlocked')
    : t(route === ROUTES.DIRECT ? 'moveToProxyTitle' : 'moveToDirectTitle');
  move.setAttribute('aria-label', move.title);
  move.disabled = Boolean(rule.locked);
  move.addEventListener('click', () => moveRule(rule));
  row.append(move);

  row.append(el('span', 'rule-pattern', rule.pattern));

  if (rule.auto) row.append(el('span', 'rule-tag', t('tagAuto')));

  const actions = el('div', 'rule-actions');

  const pin = el('button', `rule-icon${rule.locked ? ' pinned' : ''}`);
  pin.type = 'button';
  pin.innerHTML = PIN_ICON;
  pin.title = t(rule.locked ? 'pinLockedTitle' : 'pinUnlockedTitle');
  pin.setAttribute('aria-pressed', String(Boolean(rule.locked)));
  pin.addEventListener('click', () => togglePin(rule));
  actions.append(pin);

  const remove = el('button', 'rule-icon danger');
  remove.type = 'button';
  remove.innerHTML = TRASH_ICON;
  remove.title = t('deleteRuleTitle');
  remove.addEventListener('click', () => deleteRule(rule));
  actions.append(remove);

  row.append(actions);
  return row;
}

function renderRulePanels() {
  if (!draft) return;
  const rules = draft.auto.rules;
  const ruleErrors = validationErrors?.autoErrors?.ruleErrors || {};

  for (const panel of Object.values(panels)) {
    const route = panel.route;
    const all = rules.filter((rule) => rule.route === route);
    const query = panel.query.trim().toLowerCase();
    const visible = query ? all.filter((rule) => rule.pattern.includes(query)) : all;

    panel.count.textContent = t('ruleCount').replace('{COUNT}', String(all.length));
    panel.list.replaceChildren();

    if (!visible.length) {
      const emptyKey = all.length ? 'emptySearch' : route === ROUTES.DIRECT ? 'emptyDirect' : 'emptyProxy';
      panel.list.append(el('div', 'rule-empty', t(emptyKey)));
    } else {
      for (const rule of visible) {
        panel.list.append(buildRuleRow(rule, route));
      }
    }

    let message = '';
    for (const [index, text] of Object.entries(ruleErrors)) {
      const rule = rules[Number(index)];
      if (rule && rule.route === route) {
        message = text;
        break;
      }
    }
    if (panel.message) message = panel.message;
    panel.error.textContent = message;
  }

  // 折叠时也能看到路由数量
  if (els.rulesCount) {
    els.rulesCount.textContent = t('rulesCount').replace('{COUNT}', String(rules.length));
  }
}

function renderAutoSettings() {
  if (!draft) return;
  els.autoTimeout.value = draft.auto?.timeoutSec ?? '';
  if (!els.routeTestInput.value) {
    const firstProxy = draft.auto.rules.find((rule) => rule.route === ROUTES.PROXY);
    els.routeTestInput.value = firstProxy ? firstProxy.pattern.replace(/^\*\./, '') : 'x.com';
  }
  renderDefaultRoute();
  renderTimeoutError();
  renderRulePanels();
}

/**
 * 路由自检：用当前草稿配置生成 PAC 并在本地求值，
 * 同时显示 Chrome 侧真实控制权，便于判断规则为什么没生效。
 */
async function runRouteTest() {
  if (!draft) return;
  const host = els.routeTestInput.value.trim();
  if (!host) {
    els.routeTestResult.textContent = t('routeTestPlaceholder');
    els.routeTestResult.classList.add('bad');
    return;
  }

  let pac = '';
  let pacError = '';
  try {
    pac = buildPacScript({
      profiles: draft.profiles,
      activeProfileId: draft.activeProfileId,
      auto: draft.auto,
    });
  } catch (error) {
    pacError = error?.message || t('actionFailed');
  }

  const result = pac ? runPacForHost(pac, host) : '';
  let control = 'unknown';
  let appliedMode = 'unknown';
  try {
    const info = await chrome.proxy.settings.get({ incognito: false });
    control = info.levelOfControl || 'unknown';
    appliedMode = info.value?.mode || 'unknown';
  } catch {}

  const lines = [];
  const matched = findRuleForHost(draft.auto.rules, host);
  const route = matched ? matched.route : draft.auto.defaultRoute;
  const routeLabel = route === ROUTES.PROXY ? t('modeProxy') : t('modeDirect');
  const activeProfile = draft.profiles.find((profile) => profile.id === draft.activeProfileId);
  const bypassHit = findBypassMatch(activeProfile?.bypassList, host);
  const effective = bypassHit ? ROUTES.DIRECT : route;

  if (persistedMode !== MODES.AUTO) {
    lines.push(t('routeTestNotAuto'));
  }
  lines.push(
    matched
      ? t('routeTestMatch').replace('{PATTERN}', matched.pattern).replace('{ROUTE}', routeLabel)
      : t('routeTestNoMatch').replace('{ROUTE}', routeLabel),
  );
  if (bypassHit) {
    lines.push(t('routeTestBypass').replace('{PATTERN}', bypassHit));
  }
  lines.push(t('routeTestExpect')
    .replace('{ROUTE}', effective === ROUTES.PROXY ? t('modeProxy') : t('modeDirect')));

  if (pacError) {
    lines.push(t('routeTestPacError').replace('{MESSAGE}', pacError));
  } else if (!result) {
    lines.push(t('routeTestEmpty'));
  } else {
    lines.push(t('routeTestResult').replace('{RESULT}', result));
    const pacProxy = !result.toUpperCase().startsWith('DIRECT');
    if (pacProxy !== (effective === ROUTES.PROXY)) {
      lines.push(t('routeTestMismatch'));
    }
  }

  lines.push(t('routeTestLists')
    .replace('{DIRECT}', String(draft.auto.rules.filter((rule) => rule.route === ROUTES.DIRECT).length))
    .replace('{PROXY}', String(draft.auto.rules.filter((rule) => rule.route === ROUTES.PROXY).length)));
  lines.push(t('routeTestChrome')
    .replace('{CONTROL}', control)
    .replace('{MODE}', appliedMode));

  els.routeTestResult.textContent = lines.join('\n');
  els.routeTestResult.classList.toggle(
    'bad',
    Boolean(pacError) || persistedMode !== MODES.AUTO || effective === ROUTES.DIRECT,
  );
}

function renderEditor() {
  if (!draft) return;

  // 编辑面板默认收起：点左侧条目才展开，避免占满右半屏
  els.profilesLayout.classList.toggle('editor-closed', !editorOpen);
  els.editorPanel.hidden = !editorOpen;

  const selected = getSelectedProfile();
  if (!editorOpen || !selected) {
    editorEls = null;
    if (editorOpen) {
      els.editorPanel.replaceChildren(el('div', 'empty-state', t('selectProfileHint')));
    }
    return;
  }

  els.editorPanel.innerHTML = EDITOR_TEMPLATE;
  const editor = els.editorPanel;
  const query = (selector) => editor.querySelector(selector);

  editorEls = {
    name: query('[data-field="name"]'),
    scheme: query('[data-field="scheme"]'),
    host: query('[data-field="host"]'),
    port: query('[data-field="port"]'),
    username: query('[data-field="username"]'),
    password: query('[data-field="password"]'),
    bypass: query('[data-field="bypassList"]'),
    schemeHelp: query('[data-role="scheme-help"]'),
    subtitle: query('[data-role="subtitle"]'),
    activeBadge: query('[data-role="active-badge"]'),
    setActive: query('[data-action="set-active"]'),
    close: query('[data-action="close"]'),
    deleteButton: query('[data-action="delete"]'),
    togglePassword: query('[data-action="toggle-password"]'),
  };

  const isActive = selected.id === draft.activeProfileId;
  editorEls.name.value = selected.name ?? '';
  editorEls.scheme.value = selected.scheme || 'http';
  editorEls.host.value = selected.host ?? '';
  editorEls.port.value = selected.port ?? '';
  editorEls.username.value = selected.username ?? '';
  editorEls.password.value = selected.password ?? '';
  editorEls.bypass.value = Array.isArray(selected.bypassList) ? selected.bypassList.join('\n') : '';
  editorEls.schemeHelp.textContent = t(SCHEME_HELP_KEYS[selected.scheme] || 'schemeHttpHelp');
  editorEls.activeBadge.hidden = !isActive;
  editorEls.setActive.disabled = isActive;
  editorEls.setActive.textContent = isActive ? t('activeButton') : t('setActiveButton');
  editorEls.deleteButton.disabled = draft.profiles.length <= 1;
  editorEls.subtitle.textContent = isActive ? t('subtitleActive') : t('subtitleInactive');

  editorEls.name.addEventListener('input', () => {
    updateSelectedField('name', editorEls.name.value, true);
  });
  editorEls.scheme.addEventListener('change', () => {
    updateSelectedField('scheme', editorEls.scheme.value, true);
    editorEls.schemeHelp.textContent = t(SCHEME_HELP_KEYS[editorEls.scheme.value] || 'schemeHttpHelp');
  });
  editorEls.host.addEventListener('input', () => {
    updateSelectedField('host', editorEls.host.value, true);
  });
  editorEls.port.addEventListener('input', () => {
    updateSelectedField('port', editorEls.port.value, true);
  });
  editorEls.username.addEventListener('input', () => {
    updateSelectedField('username', editorEls.username.value, false);
  });
  editorEls.password.addEventListener('input', () => {
    updateSelectedField('password', editorEls.password.value, false);
  });
  editorEls.bypass.addEventListener('input', () => {
    const selectedProfile = getSelectedProfile();
    if (!selectedProfile) return;
    selectedProfile.bypassList = editorEls.bypass.value.split(/\r?\n/);
    clearFieldError(selectedProfile.id, 'bypassList');
    updateDirtyUi();
  });

  editorEls.setActive.addEventListener('click', setActiveProfileInDraft);
  editorEls.close.addEventListener('click', () => {
    editorOpen = false;
    renderEditor();
    renderProfileList();
  });
  editorEls.deleteButton.addEventListener('click', deleteSelectedProfile);
  editorEls.togglePassword.addEventListener('click', () => {
    const reveal = editorEls.password.type === 'password';
    editorEls.password.type = reveal ? 'text' : 'password';
    editorEls.togglePassword.textContent = reveal ? t('hidePassword') : t('showPassword');
  });

  renderFieldErrors();
}

function updateSelectedField(field, value, affectsList) {
  const selected = getSelectedProfile();
  if (!selected) return;
  selected[field] = value;
  clearFieldError(selected.id, field);
  if (affectsList) renderProfileList();
  updateDirtyUi();
}

function selectProfile(profileId) {
  if (!draft) return;
  if (profileId === selectedId && editorOpen) return;
  selectedId = profileId;
  editorOpen = true;
  renderProfileList();
  renderEditor();
}

function setActiveProfileInDraft() {
  const selected = getSelectedProfile();
  if (!selected || selected.id === draft.activeProfileId) return;
  draft.activeProfileId = selected.id;
  renderProfileList();
  renderEditor();
  updateDirtyUi();
  showToast(t('activeProfileSet').replace('{NAME}', selected.name?.trim() || t('unnamedProfile')));
}

function deleteSelectedProfile() {
  const selected = getSelectedProfile();
  if (!selected || busy) return;
  if (draft.profiles.length <= 1) {
    showToast(t('keepOneProfile'));
    return;
  }

  const label = selected.name?.trim() || t('unnamedProfile');
  if (!window.confirm(t('deleteProfileConfirm').replace('{NAME}', label))) return;

  const index = draft.profiles.findIndex((profile) => profile.id === selected.id);
  draft.profiles.splice(index, 1);
  if (draft.activeProfileId === selected.id) {
    draft.activeProfileId = draft.profiles[0].id;
  }
  selectedId = draft.profiles[Math.min(index, draft.profiles.length - 1)].id;
  validationErrors = { fieldErrors: {}, autoErrors: { errors: [], fieldErrors: {}, ruleErrors: {} } };
  renderAll();
  showToast(t('profileDeleted'));
}

function addProfile() {
  if (!draft || busy) return;
  if (draft.profiles.length >= LIMITS.MAX_PROFILES) {
    showToast(t('maxProfiles').replace('{MAX}', String(LIMITS.MAX_PROFILES)));
    return;
  }

  const existingNames = new Set(draft.profiles.map((profile) => String(profile.name ?? '').trim()));
  let number = draft.profiles.length + 1;
  let name = t('newProfileName').replace('{NUMBER}', String(number));
  while (existingNames.has(name)) {
    number += 1;
    name = t('newProfileName').replace('{NUMBER}', String(number));
  }

  const profile = createDefaultProfile({ id: createId(), name, bypassList: [...DEFAULT_BYPASS_LIST] });
  draft.profiles.push(profile);
  selectedId = profile.id;
  editorOpen = true;
  renderAll();

  requestAnimationFrame(() => {
    const selectedItem = els.profileList.querySelector('.profile-item.selected');
    if (selectedItem) selectedItem.scrollIntoView({ block: 'nearest' });
    if (editorEls?.name) {
      editorEls.name.focus();
      editorEls.name.select();
    }
  });
}

/**
 * 地址名单 / 默认通道 / 判定时间都是即时保存：成功后用服务器返回的配置刷新右侧状态，
 * 不会影响尚未保存的代理配置草稿。
 */
async function runAutoAction(message, successMessage) {
  let response;
  try {
    response = await chrome.runtime.sendMessage(message);
  } catch {
    showToast(t('backgroundUnavailable'));
    return false;
  }
  if (!response) {
    showToast(t('backgroundNoResponse'));
    return false;
  }
  if (!response.ok) {
    showToast(response.error || t('actionFailed'));
    return false;
  }

  const server = cloneSettings(response.state.config);
  persisted = server;
  persistedMode = response.state.config.mode;
  if (draft) {
    draft.auto = server.auto;
    if (!draft.profiles.some((profile) => profile.id === draft.activeProfileId)) {
      draft.activeProfileId = server.activeProfileId;
      selectedId = server.activeProfileId;
    }
  }
  renderAutoSettings();
  renderModePill();
  updateDirtyUi();
  if (successMessage) showToast(successMessage);
  return true;
}

async function moveRule(rule) {
  if (rule.locked) {
    showToast(t('ruleLockedBlocked'));
    return;
  }
  const target = rule.route === ROUTES.PROXY ? ROUTES.DIRECT : ROUTES.PROXY;
  const ok = await runAutoAction(
    { type: MESSAGE_TYPES.SET_RULE_ROUTE, ruleId: rule.id, route: target },
    target === ROUTES.PROXY ? t('ruleMovedProxy') : t('ruleMovedDirect'),
  );
  if (ok) renderRulePanels();
}

async function togglePin(rule) {
  const ok = await runAutoAction(
    { type: MESSAGE_TYPES.TOGGLE_RULE_LOCK, ruleId: rule.id },
    t(rule.locked ? 'ruleUnpinned' : 'rulePinned'),
  );
  if (ok) renderRulePanels();
}

async function deleteRule(rule) {
  if (!draft) return;
  const ok = await runAutoAction(
    { type: MESSAGE_TYPES.DELETE_RULE, ruleId: rule.id },
    t('ruleDeleted'),
  );
  if (ok) renderRulePanels();
}

async function addRule(route) {
  const panel = panels[route];
  if (!draft || !panel) return;
  const pattern = normalizePattern(panel.input.value);
  panel.message = '';

  if (!pattern) {
    panel.message = t('ruleInvalid');
    renderRulePanels();
    panel.input.focus();
    return;
  }
  if (draft.auto.rules.some((rule) => rule.pattern === pattern)) {
    panel.message = t('ruleDuplicate');
    renderRulePanels();
    panel.input.focus();
    return;
  }
  if (draft.auto.rules.length >= LIMITS.MAX_RULES) {
    showToast(t('errRuleLimit').replace('{MAX}', String(LIMITS.MAX_RULES)));
    return;
  }

  const ok = await runAutoAction(
    { type: MESSAGE_TYPES.ADD_RULE, pattern, route },
    t('ruleAdded'),
  );
  if (!ok) return;

  panel.input.value = '';
  panel.query = '';
  panel.search.value = '';
  renderRulePanels();
  panel.input.focus();
}

async function clearRules(route) {
  if (!draft) return;
  const panel = panels[route];
  const rules = draft.auto.rules.filter((rule) => rule.route === route);
  if (!rules.length) return;
  const confirmKey = route === ROUTES.DIRECT ? 'clearConfirmDirect' : 'clearConfirmProxy';
  if (!window.confirm(t(confirmKey))) return;

  panel.message = '';
  const ok = await runAutoAction({ type: MESSAGE_TYPES.CLEAR_RULES, route }, t('rulesCleared'));
  if (ok) renderRulePanels();
}

function renderAll() {
  if (!draft) return;
  renderModePill();
  renderProfileList();
  renderEditor();
  renderAutoSettings();
  updateDirtyUi();
}

function adoptState(state) {
  persistedMode = state.config.mode;
  persisted = cloneSettings(state.config);
  draft = cloneSettings(state.config);
  selectedId = draft.activeProfileId;
  validationErrors = null;
  for (const panel of Object.values(panels)) {
    panel.query = '';
    panel.search.value = '';
    panel.message = '';
  }
  renderAll();
}

async function syncFromBackground() {
  if (busy) return;
  try {
    const state = await fetchState();
    const server = cloneSettings(state.config);
    persistedMode = state.config.mode;
    if (!draft) {
      adoptState(state);
      return;
    }

    const wasDirty = isDirty();
    persisted = server;
    if (!wasDirty) {
      draft = cloneSettings(server);
      if (!draft.profiles.some((profile) => profile.id === selectedId)) {
        selectedId = draft.activeProfileId;
      }
      validationErrors = null;
      renderAll();
    } else {
      renderModePill();
      updateDirtyUi();
    }
  } catch {
    // 后台短暂不可用时保持当前界面，不打断编辑。
  }
}

function focusField(field) {
  const input = els.editorPanel.querySelector(`[data-field="${field}"]`);
  if (!input) return;
  input.scrollIntoView({ block: 'nearest' });
  input.focus();
}

async function saveChanges() {
  if (!draft || busy) return;

  const validation = validateSettingsDraft(draft);
  validationErrors = validation;
  if (validation.errors.length) {
    const firstInvalid = draft.profiles.find((profile) => validation.fieldErrors[profile.id]);
    if (firstInvalid && firstInvalid.id !== selectedId) {
      selectedId = firstInvalid.id;
      editorOpen = true;
      renderProfileList();
      renderEditor();
    } else if (firstInvalid && !editorOpen) {
      editorOpen = true;
      renderEditor();
    } else {
      renderFieldErrors();
    }
    renderTimeoutError();
    renderRulePanels();
    updateDirtyUi();

    showToast(
      firstInvalid
        ? t('profileInvalid').replace('{NAME}', firstInvalid.name?.trim() || t('unnamedProfile'))
        : validation.errors[0],
    );

    if (firstInvalid) {
      const firstField = Object.keys(validation.fieldErrors[firstInvalid.id])[0];
      if (firstField) focusField(firstField);
    } else if (validation.autoErrors?.fieldErrors?.timeoutSec) {
      els.autoTimeout.scrollIntoView({ block: 'center' });
      els.autoTimeout.focus();
    }
    return;
  }

  setBusy(true);
  els.saveStatusText.textContent = t('saving');
  els.saveChanges.textContent = t('saving');

  try {
    const response = await chrome.runtime.sendMessage({
      type: MESSAGE_TYPES.SAVE_SETTINGS,
      settings: {
        profiles: draft.profiles,
        activeProfileId: draft.activeProfileId,
        auto: draft.auto,
      },
    });
    if (!response?.ok) throw new Error(response?.error || t('actionFailed'));

    persistedMode = response.state.config.mode;
    persisted = cloneSettings(response.state.config);
    draft = cloneSettings(response.state.config);
    if (!draft.profiles.some((profile) => profile.id === selectedId)) {
      selectedId = draft.activeProfileId;
    }
    validationErrors = null;
    renderAll();
    showToast(
      persistedMode !== MODES.AUTO && draft.auto.rules.length
        ? t('rulesInactiveHint')
        : t('settingsSaved'),
    );
  } catch (error) {
    showToast(error?.message || t('actionFailed'));
  } finally {
    setBusy(false);
    els.saveChanges.textContent = t('saveSettings');
    updateDirtyUi();
  }
}

function discardChanges() {
  if (!persisted || busy) return;
  draft = cloneSettings(persisted);
  selectedId = draft.activeProfileId;
  validationErrors = null;
  renderAll();
  showToast(t('discarded'));
}

function exportConfig() {
  if (busy || !draft) return;
  if (isDirty()) {
    showToast(t('exportDirty'));
    return;
  }

  const payload = {
    format: 'auto-switch-settings',
    version: 2,
    exportedAt: new Date().toISOString(),
    settings: {
      profiles: draft.profiles.map((profile) => ({
        ...profile,
        bypassList: [...(profile.bypassList || [])],
      })),
      activeProfileId: draft.activeProfileId,
      auto: {
        defaultRoute: draft.auto.defaultRoute,
        timeoutSec: draft.auto.timeoutSec,
        rules: draft.auto.rules.map((rule) => ({ ...rule })),
      },
    },
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  link.href = url;
  link.download = `auto-switch-settings-${stamp}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(t('exportDone'));
}

function extractSettings(parsed) {
  if (!parsed || typeof parsed !== 'object') return null;
  const candidate = parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : parsed;
  if (!Array.isArray(candidate.profiles)) return null;
  const auto = candidate.auto && typeof candidate.auto === 'object' ? candidate.auto : {};
  return {
    profiles: candidate.profiles,
    activeProfileId: candidate.activeProfileId,
    auto: {
      defaultRoute: auto.defaultRoute === ROUTES.PROXY ? ROUTES.PROXY : ROUTES.DIRECT,
      timeoutSec: auto.timeoutSec ?? LIMITS.DEFAULT_TIMEOUT_SEC,
      rules: Array.isArray(auto.rules) ? auto.rules : [],
    },
  };
}

async function handleImportFile() {
  const file = els.importFile.files?.[0];
  els.importFile.value = '';
  if (!file || busy) return;
  if (file.size > 1024 * 1024) {
    showToast(t('importTooLarge'));
    return;
  }

  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    showToast(t('importBadJson'));
    return;
  }

  const settings = extractSettings(parsed);
  if (!settings) {
    showToast(t('importInvalid'));
    return;
  }

  const validation = validateSettingsDraft(settings);
  if (validation.errors.length) {
    showToast(t('importFailed').replace('{MESSAGE}', validation.errors[0]));
    return;
  }

  draft = sanitizeSettingsDraft(settings);
  selectedId = draft.activeProfileId;
  validationErrors = null;
  for (const panel of Object.values(panels)) {
    panel.query = '';
    panel.search.value = '';
    panel.message = '';
  }
  renderAll();
  showToast(t('importLoaded'));
}

function restoreDefaults() {
  if (busy) return;
  if (!window.confirm(t('restoreConfirm'))) return;
  const defaults = createDefaultConfig();
  draft = cloneSettings(defaults);
  selectedId = draft.activeProfileId;
  validationErrors = null;
  renderAll();
  showToast(t('defaultsLoaded'));
}

function setActiveNav(targetId) {
  for (const item of navItems) {
    item.classList.toggle('active', item.dataset.target === targetId);
  }
}

function updateNavOnScroll() {
  let currentId = navItems[0]?.dataset.target;
  for (const item of navItems) {
    const section = document.getElementById(item.dataset.target);
    if (section && section.getBoundingClientRect().top <= 150) {
      currentId = item.dataset.target;
    }
  }
  if (currentId) setActiveNav(currentId);
}

function bindStaticEvents() {
  els.addProfile.addEventListener('click', addProfile);
  els.saveChanges.addEventListener('click', saveChanges);
  els.discardChanges.addEventListener('click', discardChanges);
  els.exportConfig.addEventListener('click', exportConfig);
  els.importConfig.addEventListener('click', () => {
    if (!busy) els.importFile.click();
  });
  els.importFile.addEventListener('change', handleImportFile);
  els.restoreDefaults.addEventListener('click', restoreDefaults);

  els.routeTestRun.addEventListener('click', () => {
    runRouteTest().catch(() => {});
  });
  els.routeTestInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      runRouteTest().catch(() => {});
    }
  });

  // 判定时间也是即时保存：输入时仅做本地校验，失焦/回车时提交
  els.autoTimeout.addEventListener('input', () => {
    if (!draft) return;
    const autoErrors = validateAuto({ ...draft.auto, timeoutSec: els.autoTimeout.value });
    validationErrors = { ...(validationErrors || {}), autoErrors };
    renderTimeoutError();
  });

  els.autoTimeout.addEventListener('change', async () => {
    if (!draft) return;
    const value = els.autoTimeout.value;
    const autoErrors = validateAuto({ ...draft.auto, timeoutSec: value });
    if (autoErrors.fieldErrors.timeoutSec) {
      validationErrors = { ...(validationErrors || {}), autoErrors };
      renderTimeoutError();
      return;
    }
    if (Number(value) !== Number(draft.auto.timeoutSec)) {
      const ok = await runAutoAction(
        { type: MESSAGE_TYPES.SET_AUTO_TIMEOUT, timeoutSec: value },
        t('settingsSaved'),
      );
      if (!ok) renderAutoSettings();
    }
  });

  for (const button of routeButtons) {
    button.addEventListener('click', async () => {
      if (!draft) return;
      const route = button.dataset.route === ROUTES.PROXY ? ROUTES.PROXY : ROUTES.DIRECT;
      if (draft.auto.defaultRoute === route) return;
      await runAutoAction({ type: MESSAGE_TYPES.SET_AUTO_DEFAULT, route }, t('settingsSaved'));
    });
  }

  for (const panel of Object.values(panels)) {
    panel.add.addEventListener('click', () => addRule(panel.route));
    panel.clear.addEventListener('click', () => clearRules(panel.route));
    panel.input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        addRule(panel.route);
      }
    });
    panel.input.addEventListener('input', () => {
      if (!panel.message) return;
      panel.message = '';
      renderRulePanels();
    });
    panel.search.addEventListener('input', () => {
      panel.query = panel.search.value;
      renderRulePanels();
    });
  }

  for (const item of navItems) {
    item.addEventListener('click', () => setActiveNav(item.dataset.target));
  }
  window.addEventListener('scroll', updateNavOnScroll, { passive: true });
  window.addEventListener('focus', syncFromBackground);
}

async function init() {
  applyI18n();
  els.saveChanges.textContent = t('saveSettings');
  els.discardChanges.textContent = t('discardChanges');
  els.saveStatusText.textContent = t('savedAll');
  bindStaticEvents();
  updateNavOnScroll();

  const hash = window.location.hash.replace('#', '');
  if (hash) setActiveNav(hash);

  try {
    adoptState(await fetchState());
  } catch (error) {
    els.profileList.replaceChildren(el('div', 'empty-state', t('readStateFailed')));
    els.editorPanel.replaceChildren(el('div', 'empty-state', t('backgroundUnavailable')));
    showToast(error?.message || t('readStateFailed'));
  }
}

init();
