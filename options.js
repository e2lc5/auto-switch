import {
  DEFAULT_BYPASS_LIST,
  LIMITS,
  MESSAGE_TYPES,
  MODES,
  createDefaultConfig,
  createDefaultProfile,
  createId,
  normalizeBypassList,
  sanitizeSettingsDraft,
  validateSettingsDraft,
} from './core.js';

const MODE_LABELS = Object.freeze({
  [MODES.DIRECT]: '直连',
  [MODES.PROXY]: '代理',
  [MODES.AUTO]: '自动',
});

const SCHEME_HELP = Object.freeze({
  http: '最常用的代理协议，支持 HTTPS 站点。',
  https: '通过 TLS 加密连接代理服务器。',
  socks4: '仅支持 IPv4 与 TCP。',
  socks5: '支持 TCP，并由代理解析目标域名。',
});

const SERVER_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4" width="17" height="7" rx="2.2"></rect><rect x="3.5" y="13" width="17" height="7" rx="2.2"></rect><path d="M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6"></path></svg>';

const EDITOR_TEMPLATE = `
  <div class="editor-head">
    <div class="editor-title-wrap">
      <div class="editor-title-row">
        <h3>编辑配置</h3>
        <span class="badge badge-current" data-role="active-badge" hidden>当前</span>
      </div>
      <p class="editor-subtitle" data-role="subtitle"></p>
    </div>
    <div class="editor-head-actions">
      <button class="chip-button" type="button" data-action="set-active">设为当前</button>
      <button class="danger-ghost-button compact" type="button" data-action="delete">删除</button>
    </div>
  </div>
  <div class="form-grid">
    <div class="form-field full">
      <label for="profile-name">配置名称</label>
      <input id="profile-name" data-field="name" type="text" maxlength="${LIMITS.MAX_NAME_LENGTH}" autocomplete="off" spellcheck="false" placeholder="例如：公司代理">
      <p class="field-error" data-error-for="name"></p>
    </div>
    <div class="form-field scheme">
      <label for="profile-scheme">代理协议</label>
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
      <label for="profile-host">服务器地址</label>
      <input id="profile-host" data-field="host" type="text" maxlength="${LIMITS.MAX_HOST_LENGTH}" autocomplete="off" spellcheck="false" placeholder="127.0.0.1 或 proxy.example.com">
      <p class="field-error" data-error-for="host"></p>
    </div>
    <div class="form-field port">
      <label for="profile-port">端口</label>
      <input id="profile-port" data-field="port" type="number" min="${LIMITS.MIN_PORT}" max="${LIMITS.MAX_PORT}" step="1" inputmode="numeric" placeholder="7890">
      <p class="field-error" data-error-for="port"></p>
    </div>
    <div class="form-field username">
      <label for="profile-username">用户名 <span class="optional">可选</span></label>
      <input id="profile-username" data-field="username" type="text" maxlength="${LIMITS.MAX_CREDENTIAL_LENGTH}" autocomplete="off" spellcheck="false" placeholder="代理认证用户名">
      <p class="field-error" data-error-for="username"></p>
    </div>
    <div class="form-field password">
      <label for="profile-password">密码 <span class="optional">可选</span></label>
      <div class="password-wrap">
        <input id="profile-password" data-field="password" type="password" maxlength="${LIMITS.MAX_CREDENTIAL_LENGTH}" autocomplete="new-password" placeholder="代理认证密码">
        <button class="reveal-button" type="button" data-action="toggle-password">显示</button>
      </div>
      <p class="field-error" data-error-for="password"></p>
    </div>
    <div class="form-field full">
      <label for="profile-bypass">不使用代理的地址</label>
      <textarea id="profile-bypass" data-field="bypassList" rows="4" spellcheck="false" placeholder="每行一条，例如：&#10;localhost&#10;127.0.0.1&#10;*.local"></textarea>
      <p class="field-help">每行一条，支持 localhost、127.0.0.1、*.local 等 Chrome 绕过规则；留空表示全部走代理。</p>
      <p class="field-error" data-error-for="bypassList"></p>
    </div>
  </div>
`;

const els = {
  modePill: document.getElementById('mode-pill'),
  profileList: document.getElementById('profile-list'),
  profileCount: document.getElementById('profile-count'),
  editorPanel: document.getElementById('editor-panel'),
  addProfile: document.getElementById('add-profile'),
  autoDelay: document.getElementById('auto-delay'),
  delayError: document.getElementById('delay-error'),
  delayPresets: document.getElementById('delay-presets'),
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
const presetButtons = Array.from(els.delayPresets.querySelectorAll('.preset'));

let persistedMode = MODES.DIRECT;
let persisted = null;
let draft = null;
let selectedId = null;
let validationErrors = { fieldErrors: {}, delayError: null };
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
    autoDelaySec: config.autoDelaySec,
  };
}

function numberKey(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const number = Number(raw);
  return Number.isFinite(number) ? String(number) : raw;
}

function serializeSettings(settings) {
  return JSON.stringify({
    activeProfileId: settings.activeProfileId,
    autoDelaySec: numberKey(settings.autoDelaySec),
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
    throw new Error('无法连接扩展后台，请重新加载扩展');
  }
  if (!response?.ok) throw new Error(response?.error || '读取状态失败');
  return response.state;
}

function getSelectedProfile() {
  if (!draft) return null;
  return draft.profiles.find((profile) => profile.id === selectedId) || null;
}

function renderModePill() {
  els.modePill.dataset.mode = persistedMode;
  els.modePill.textContent = `当前模式：${MODE_LABELS[persistedMode] || '未知'}`;
}

function updateDirtyUi() {
  const dirty = Boolean(draft) && isDirty();
  els.saveChanges.disabled = !dirty || busy;
  els.discardChanges.disabled = !dirty || busy;
  els.saveBar.classList.toggle('dirty', dirty);
  els.saveDot.classList.toggle('dirty', dirty);
  if (!busy) {
    els.saveStatusText.textContent = dirty ? '有未保存的更改' : '所有更改已保存';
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
  if (!rawHost) return rawPort ? `:${rawPort}` : '未填写地址';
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
  const previousScrollLeft = list.scrollLeft;
  list.replaceChildren();

  for (const profile of draft.profiles) {
    const selected = profile.id === selectedId;
    const item = el('button', `profile-item${selected ? ' selected' : ''}`);
    item.type = 'button';
    item.dataset.id = profile.id;
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', String(selected));

    const icon = el('span', 'profile-item-icon');
    icon.dataset.scheme = profile.scheme;
    icon.innerHTML = SERVER_ICON;

    const main = el('span', 'profile-item-main');
    main.append(
      el('span', 'profile-item-name', String(profile.name ?? '').trim() || '未命名代理'),
      el(
        'span',
        'profile-item-endpoint',
        `${String(profile.scheme || 'http').toUpperCase()} · ${formatHostPort(profile.host, profile.port)}`,
      ),
    );

    item.append(icon, main);
    if (profile.id === draft.activeProfileId) {
      item.append(el('span', 'badge badge-current', '当前'));
    }
    item.addEventListener('click', () => selectProfile(profile.id));
    list.append(item);
  }

  list.scrollTop = previousScrollTop;
  list.scrollLeft = previousScrollLeft;
  els.profileCount.textContent = `共 ${draft.profiles.length} 个配置`;
}

function renderDelayError() {
  const message = validationErrors.delayError || '';
  els.delayError.textContent = message;
  els.autoDelay.classList.toggle('invalid', Boolean(message));
  if (message) {
    els.autoDelay.setAttribute('aria-invalid', 'true');
  } else {
    els.autoDelay.removeAttribute('aria-invalid');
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

  const errors = validationErrors.fieldErrors?.[selectedId] || {};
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
  const errors = validationErrors.fieldErrors?.[profileId];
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

function clearDelayError() {
  validationErrors.delayError = null;
  renderDelayError();
}

function updatePresetState() {
  const current = String(els.autoDelay.value ?? '').trim();
  for (const button of presetButtons) {
    button.classList.toggle('active', button.dataset.seconds === current);
  }
}

function renderAutoSettings() {
  if (!draft) return;
  els.autoDelay.value = draft.autoDelaySec ?? '';
  updatePresetState();
  renderDelayError();
}

function renderEditor() {
  if (!draft) return;
  const selected = getSelectedProfile();
  if (!selected) {
    editorEls = null;
    els.editorPanel.replaceChildren(el('div', 'empty-state', '请选择或新建一个代理配置。'));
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
  editorEls.schemeHelp.textContent = SCHEME_HELP[selected.scheme] || '';
  editorEls.activeBadge.hidden = !isActive;
  editorEls.setActive.disabled = isActive;
  editorEls.setActive.textContent = isActive ? '当前使用中' : '设为当前';
  editorEls.deleteButton.disabled = draft.profiles.length <= 1;
  editorEls.subtitle.textContent = isActive
    ? '此配置已设为当前，保存后用于代理模式与自动模式。'
    : '保存后可在弹窗中切换使用此配置。';

  editorEls.name.addEventListener('input', () => {
    updateSelectedField('name', editorEls.name.value, true);
  });
  editorEls.scheme.addEventListener('change', () => {
    updateSelectedField('scheme', editorEls.scheme.value, true);
    editorEls.schemeHelp.textContent = SCHEME_HELP[editorEls.scheme.value] || '';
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
  editorEls.deleteButton.addEventListener('click', deleteSelectedProfile);
  editorEls.togglePassword.addEventListener('click', () => {
    const reveal = editorEls.password.type === 'password';
    editorEls.password.type = reveal ? 'text' : 'password';
    editorEls.togglePassword.textContent = reveal ? '隐藏' : '显示';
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
  if (!draft || profileId === selectedId) return;
  selectedId = profileId;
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
  showToast(`已将「${selected.name?.trim() || '未命名代理'}」设为当前配置，保存后生效`);
}

function deleteSelectedProfile() {
  const selected = getSelectedProfile();
  if (!selected || busy) return;
  if (draft.profiles.length <= 1) {
    showToast('至少需要保留一个代理配置');
    return;
  }

  const label = selected.name?.trim() || '未命名代理';
  if (!window.confirm(`确定删除代理配置「${label}」吗？`)) return;

  const index = draft.profiles.findIndex((profile) => profile.id === selected.id);
  draft.profiles.splice(index, 1);
  if (draft.activeProfileId === selected.id) {
    draft.activeProfileId = draft.profiles[0].id;
  }
  selectedId = draft.profiles[Math.min(index, draft.profiles.length - 1)].id;
  validationErrors = { fieldErrors: {}, delayError: validationErrors.delayError };
  renderAll();
  showToast('已删除配置，保存后生效');
}

function addProfile() {
  if (!draft || busy) return;
  if (draft.profiles.length >= LIMITS.MAX_PROFILES) {
    showToast(`最多只能创建 ${LIMITS.MAX_PROFILES} 个代理配置`);
    return;
  }

  const existingNames = new Set(draft.profiles.map((profile) => String(profile.name ?? '').trim()));
  let number = draft.profiles.length + 1;
  let name = `新代理 ${number}`;
  while (existingNames.has(name)) {
    number += 1;
    name = `新代理 ${number}`;
  }

  const profile = createDefaultProfile({
    id: createId(),
    name,
    bypassList: [...DEFAULT_BYPASS_LIST],
  });
  draft.profiles.push(profile);
  selectedId = profile.id;
  validationErrors = { fieldErrors: {}, delayError: validationErrors.delayError };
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
  validationErrors = { fieldErrors: {}, delayError: null };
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
      validationErrors = { fieldErrors: {}, delayError: null };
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
      renderProfileList();
      renderEditor();
    } else {
      renderFieldErrors();
    }
    renderDelayError();
    updateDirtyUi();

    showToast(
      firstInvalid
        ? `请先修正配置「${firstInvalid.name?.trim() || '未命名代理'}」`
        : validation.errors[0],
    );

    if (firstInvalid) {
      const firstField = Object.keys(validation.fieldErrors[firstInvalid.id])[0];
      if (firstField) focusField(firstField);
    } else if (validation.delayError) {
      els.autoDelay.scrollIntoView({ block: 'center' });
      els.autoDelay.focus();
    }
    return;
  }

  setBusy(true);
  els.saveStatusText.textContent = '正在保存…';
  els.saveChanges.textContent = '正在保存…';
  updateDirtyUi();

  try {
    const response = await chrome.runtime.sendMessage({
      type: MESSAGE_TYPES.SAVE_SETTINGS,
      settings: {
        profiles: draft.profiles,
        activeProfileId: draft.activeProfileId,
        autoDelaySec: draft.autoDelaySec,
      },
    });
    if (!response?.ok) throw new Error(response?.error || '保存失败');

    persistedMode = response.state.config.mode;
    persisted = cloneSettings(response.state.config);
    draft = cloneSettings(response.state.config);
    if (!draft.profiles.some((profile) => profile.id === selectedId)) {
      selectedId = draft.activeProfileId;
    }
    validationErrors = { fieldErrors: {}, delayError: null };
    renderAll();
    showToast('设置已保存');
  } catch (error) {
    showToast(error?.message || '保存失败');
  } finally {
    setBusy(false);
    els.saveChanges.textContent = '保存设置';
    updateDirtyUi();
  }
}

function discardChanges() {
  if (!persisted || busy) return;
  draft = cloneSettings(persisted);
  selectedId = draft.activeProfileId;
  validationErrors = { fieldErrors: {}, delayError: null };
  renderAll();
  showToast('已撤销未保存的更改');
}

function exportConfig() {
  if (busy || !draft) return;
  if (isDirty()) {
    showToast('请先保存设置后再导出');
    return;
  }

  const payload = {
    format: 'auto-switch-settings',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: {
      profiles: draft.profiles.map((profile) => ({
        ...profile,
        bypassList: [...(profile.bypassList || [])],
      })),
      activeProfileId: draft.activeProfileId,
      autoDelaySec: draft.autoDelaySec,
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
  showToast('配置已导出');
}

function extractSettings(parsed) {
  if (!parsed || typeof parsed !== 'object') return null;
  const candidate = parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : parsed;
  if (!Array.isArray(candidate.profiles)) return null;
  return {
    profiles: candidate.profiles,
    activeProfileId: candidate.activeProfileId,
    autoDelaySec: candidate.autoDelaySec,
  };
}

async function handleImportFile() {
  const file = els.importFile.files?.[0];
  els.importFile.value = '';
  if (!file || busy) return;
  if (file.size > 1024 * 1024) {
    showToast('配置文件过大（最大 1 MB）');
    return;
  }

  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    showToast('无法解析 JSON 文件');
    return;
  }

  const settings = extractSettings(parsed);
  if (!settings) {
    showToast('不是有效的 Auto Switch 配置文件');
    return;
  }

  const validation = validateSettingsDraft(settings);
  if (validation.errors.length) {
    showToast(`导入失败：${validation.errors[0]}`);
    return;
  }

  draft = sanitizeSettingsDraft(settings);
  selectedId = draft.activeProfileId;
  validationErrors = { fieldErrors: {}, delayError: null };
  renderAll();
  showToast('已载入配置，请点击“保存设置”使其生效');
}

function restoreDefaults() {
  if (busy) return;
  if (!window.confirm('确定恢复默认配置吗？恢复后仍需点击“保存设置”才会生效。')) return;
  const defaults = createDefaultConfig();
  draft = {
    profiles: defaults.profiles.map((profile) => ({ ...profile, bypassList: [...profile.bypassList] })),
    activeProfileId: defaults.activeProfileId,
    autoDelaySec: defaults.autoDelaySec,
  };
  selectedId = draft.activeProfileId;
  validationErrors = { fieldErrors: {}, delayError: null };
  renderAll();
  showToast('已载入默认配置，请点击“保存设置”使其生效');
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

  els.autoDelay.addEventListener('input', () => {
    if (!draft) return;
    draft.autoDelaySec = els.autoDelay.value;
    clearDelayError();
    updatePresetState();
    updateDirtyUi();
  });

  for (const button of presetButtons) {
    button.addEventListener('click', () => {
      if (!draft) return;
      els.autoDelay.value = button.dataset.seconds;
      draft.autoDelaySec = button.dataset.seconds;
      clearDelayError();
      updatePresetState();
      updateDirtyUi();
    });
  }

  for (const item of navItems) {
    item.addEventListener('click', () => setActiveNav(item.dataset.target));
  }
  window.addEventListener('scroll', updateNavOnScroll, { passive: true });
  window.addEventListener('focus', syncFromBackground);
}

async function init() {
  bindStaticEvents();
  updateNavOnScroll();
  try {
    const state = await fetchState();
    adoptState(state);
  } catch (error) {
    els.profileList.replaceChildren(el('div', 'empty-state', '无法读取配置，请刷新页面重试。'));
    els.editorPanel.replaceChildren(el('div', 'empty-state', '扩展后台暂不可用。'));
    showToast(error?.message || '读取配置失败');
  }
}

init();
