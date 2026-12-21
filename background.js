import {
  LIMITS,
  MESSAGE_TYPES,
  MODES,
  ROUTES,
  STORAGE_KEYS,
  buildPacScript,
  buildProxyConfig,
  createId,
  findRuleForHost,
  getActiveProfile,
  getRequestHost,
  hasErrors,
  isLocalHost,
  normalizeConfig,
  normalizePattern,
  normalizeRuntime,
  resolveRoute,
  sanitizeSettingsDraft,
  toBaseDomain,
  validateProfile,
  validateSettingsDraft,
} from './core.js';

const DIRECT_CONFIG = Object.freeze({ mode: 'direct' });
const REQUEST_FILTER = Object.freeze({
  urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'],
});
const MAX_PENDING = 200;

let initialized = false;
let queue = Promise.resolve();
let cachedConfig = null;
const pending = new Map();
const authAttempted = new Set();

function tr(key, fallback) {
  try {
    return chrome.i18n.getMessage(key) || fallback;
  } catch {
    return fallback;
  }
}

function userError(message, details) {
  const error = new Error(message);
  error.expected = true;
  if (details) error.details = details;
  return error;
}

function enqueue(task) {
  const run = queue.then(task, task);
  queue = run.then(
    () => undefined,
    (error) => {
      if (!error?.expected) console.error('[Auto Switch]', error);
    },
  );
  return run;
}

function run(task) {
  return enqueue(async () => {
    if (!initialized) {
      await initialize();
      initialized = true;
    }
    return task();
  });
}

async function readConfig() {
  const key = STORAGE_KEYS.CONFIG;
  const stored = await chrome.storage.local.get(key);
  const raw = stored[key];
  const config = normalizeConfig(raw);
  if (!raw || JSON.stringify(config) !== JSON.stringify(raw)) {
    await chrome.storage.local.set({ [key]: config });
  }
  cachedConfig = config;
  return config;
}

async function writeConfig(config) {
  cachedConfig = config;
  await chrome.storage.local.set({ [STORAGE_KEYS.CONFIG]: config });
}

async function readRuntime() {
  const key = STORAGE_KEYS.RUNTIME;
  const stored = await chrome.storage.session.get(key);
  return normalizeRuntime(stored[key]);
}

async function writeRuntime(runtime) {
  await chrome.storage.session.set({ [STORAGE_KEYS.RUNTIME]: runtime });
}

function updateBadge(config) {
  const mode = config.mode;
  let text = 'D';
  let color = '#16a34a';
  let title = chrome.i18n.getMessage('badgeDirect') || 'Auto Switch · 直连';

  if (mode === MODES.PROXY) {
    const profile = getActiveProfile(config);
    text = 'P';
    color = '#2563eb';
    title = profile
      ? `${chrome.i18n.getMessage('badgeProxy') || 'Auto Switch · 代理'} · ${profile.name}`
      : chrome.i18n.getMessage('badgeProxy') || 'Auto Switch · 代理';
  } else if (mode === MODES.AUTO) {
    text = 'A';
    color = '#7c3aed';
    const count = config.auto?.rules?.length || 0;
    const template = chrome.i18n.getMessage('badgeAuto') || 'Auto Switch · 自动（{COUNT} 条规则）';
    title = template.replace('{COUNT}', String(count));
  }

  const tasks = [
    chrome.action.setBadgeText({ text }),
    chrome.action.setBadgeBackgroundColor({ color }),
    chrome.action.setTitle({ title }),
  ];
  if (chrome.action.setBadgeTextColor) {
    tasks.push(chrome.action.setBadgeTextColor({ color: '#ffffff' }));
  }
  return Promise.all(tasks).catch((error) => {
    console.error('[Auto Switch] 更新图标徽标失败', error);
  });
}

async function setChromeProxy(proxyConfig) {
  await chrome.proxy.settings.set({ value: proxyConfig, scope: 'regular' });
}

/**
 * 读取 Chrome 侧真实的代理控制权：若被其他扩展或系统策略接管，
 * 本扩展写入的 PAC 不会生效，界面需要提示用户。
 */
async function getProxyStatus() {
  try {
    const { levelOfControl, value } = await chrome.proxy.settings.get({ incognito: false });
    return { levelOfControl: levelOfControl || 'unknown', mode: value?.mode || 'unknown' };
  } catch (error) {
    console.error('[Auto Switch] 读取代理控制权失败', error);
    return { levelOfControl: 'unknown', mode: 'unknown' };
  }
}

async function applyProxy(config) {
  if (config.mode === MODES.DIRECT) {
    await setChromeProxy(DIRECT_CONFIG);
    return;
  }
  if (config.mode === MODES.PROXY) {
    await setChromeProxy(buildProxyConfig(MODES.PROXY, getActiveProfile(config)));
    return;
  }
  await setChromeProxy({
    mode: 'pac_script',
    pacScript: { data: buildPacScript(config), mandatory: true },
  });
}

function assertModeUsable(config) {
  if (config.mode === MODES.DIRECT) return;
  buildPacScript(config);
}

function buildState(config, runtime) {
  return {
    config,
    runtime: { ...runtime, pending: pending.size },
    now: Date.now(),
  };
}

async function initialize() {
  const config = await readConfig();
  pending.clear();
  try {
    await applyProxy(config);
  } catch (error) {
    console.error('[Auto Switch] 应用代理配置失败', error);
    await setChromeProxy(DIRECT_CONFIG);
  }
  updateBadge(config);
  await writeRuntime(await readRuntime());
}

function clearPending(requestId) {
  const item = pending.get(requestId);
  if (!item) return false;
  clearTimeout(item.timer);
  pending.delete(requestId);
  return true;
}

/**
 * 请求登记（同步）：需要在 onBeforeRequest 中立即登记，否则 onCompleted
 * 可能先于异步读配置返回，导致已完成的请求被误判为超时。
 */
function trackRequestSync(details) {
  if (!cachedConfig || cachedConfig.mode !== MODES.AUTO) return;

  const host = getRequestHost(details.url);
  if (!host || isLocalHost(host)) return;
  if (resolveRoute(cachedConfig, host) !== ROUTES.DIRECT) return;
  if (details.requestId && pending.has(details.requestId)) return;
  if (pending.size >= MAX_PENDING) return;

  const timeoutSec = cachedConfig.auto?.timeoutSec || LIMITS.DEFAULT_TIMEOUT_SEC;
  const requestId = details.requestId || `anon-${Date.now()}-${Math.random()}`;
  const timer = setTimeout(() => {
    pending.delete(requestId);
    run(() => handleTimeout(host)).catch(() => {});
  }, timeoutSec * 1000);

  pending.set(requestId, { host, timer, startedAt: Date.now() });
}

/**
 * 直连连接超时：把该域名（归并到主域名）迁移到代理地址区。
 * 被固定（locked）的规则保持用户选择，不再自动迁移。
 */
async function handleTimeout(host) {
  const config = await readConfig();
  if (config.mode !== MODES.AUTO) return;

  const rules = config.auto.rules;
  const existing = findRuleForHost(rules, host);
  if (existing) {
    if (existing.locked) return;
    if (existing.route === ROUTES.PROXY) return;
    existing.route = ROUTES.PROXY;
    existing.auto = true;
  } else {
    if (config.auto.defaultRoute === ROUTES.PROXY) return;
    const base = toBaseDomain(host);
    if (!base) return;
    const pattern = `*.${base}`;
    if (rules.length >= LIMITS.MAX_RULES) return;
    if (rules.some((rule) => rule.pattern === pattern)) return;
    rules.push({
      id: createId(),
      pattern,
      route: ROUTES.PROXY,
      locked: false,
      auto: true,
    });
  }

  if (!Object.values(MODES).includes(config.mode)) return;

  await writeConfig(config);
  try {
    await applyProxy(config);
  } catch (error) {
    console.error('[Auto Switch] 自动迁移后应用 PAC 失败', error);
  }
  updateBadge(config);

  const runtime = await readRuntime();
  const pattern = existing ? existing.pattern : `*.${toBaseDomain(host)}`;
  runtime.learned = [
    { pattern, host, at: Date.now() },
    ...runtime.learned.filter((item) => item.pattern !== pattern),
  ].slice(0, LIMITS.MAX_LEARNED_EVENTS);
  runtime.lastLearnedAt = Date.now();
  await writeRuntime(runtime);
}

async function setMode(mode) {
  if (!Object.values(MODES).includes(mode)) {
    throw userError(tr('errInvalidMode', '无效的模式'));
  }

  const config = await readConfig();
  const nextConfig = { ...config, mode };
  assertModeUsable(nextConfig);

  pending.forEach((item) => clearTimeout(item.timer));
  pending.clear();

  await applyProxy(nextConfig);
  await writeConfig(nextConfig);
  updateBadge(nextConfig);

  const runtime = await readRuntime();
  if (mode !== MODES.AUTO) {
    runtime.pending = 0;
    await writeRuntime(runtime);
  }
  return buildState(nextConfig, runtime);
}

async function setActiveProfile(profileId) {
  const config = await readConfig();
  const profile = config.profiles.find((item) => item.id === profileId);
  if (!profile) {
    throw userError(tr('errProfileMissing', '代理配置不存在'));
  }

  const nextConfig = { ...config, activeProfileId: profileId };
  assertModeUsable(nextConfig);

  if (config.mode !== MODES.DIRECT) {
    await applyProxy(nextConfig);
  }

  await writeConfig(nextConfig);
  updateBadge(nextConfig);
  return buildState(nextConfig, await readRuntime());
}

async function saveSettings(payload) {
  const draft = {
    profiles: payload?.profiles,
    activeProfileId: payload?.activeProfileId,
    auto: payload?.auto,
  };
  const validation = validateSettingsDraft(draft);
  if (validation.errors.length) {
    throw userError(validation.errors[0], validation);
  }

  const clean = sanitizeSettingsDraft(draft);
  const config = await readConfig();
  const nextConfig = {
    ...config,
    profiles: clean.profiles,
    activeProfileId: clean.activeProfileId,
    auto: clean.auto,
  };

  await writeConfig(nextConfig);
  await applyProxy(nextConfig);
  updateBadge(nextConfig);
  return buildState(nextConfig, await readRuntime());
}

async function addRule(payload) {
  const pattern = normalizePattern(payload?.pattern);
  if (!pattern) throw userError(tr('errPatternInvalid', '地址格式无效，请填写 *.example.com 或 example.com'));
  const route = payload?.route === ROUTES.PROXY ? ROUTES.PROXY : ROUTES.DIRECT;

  const config = await readConfig();
  if (config.auto.rules.some((rule) => rule.pattern === pattern)) {
    throw userError(tr('errRuleExists', `地址「${pattern}」已存在`).replace('{PATTERN}', pattern));
  }
  if (config.auto.rules.length >= LIMITS.MAX_RULES) {
    throw userError(tr('errRuleLimit', `最多只能记录 ${LIMITS.MAX_RULES} 条地址规则`).replace('{MAX}', String(LIMITS.MAX_RULES)));
  }

  config.auto.rules.push({ id: createId(), pattern, route, locked: Boolean(payload?.locked), auto: false });
  await writeConfig(config);
  if (config.mode === MODES.AUTO) await applyProxy(config);
  updateBadge(config);
  return buildState(config, await readRuntime());
}

async function deleteRule(ruleId) {
  const config = await readConfig();
  const index = config.auto.rules.findIndex((rule) => rule.id === ruleId);
  if (index < 0) throw userError(tr('errRuleMissing', '规则不存在'));

  config.auto.rules.splice(index, 1);
  await writeConfig(config);
  if (config.mode === MODES.AUTO) await applyProxy(config);
  updateBadge(config);
  return buildState(config, await readRuntime());
}

async function clearRules(route) {
  if (!Object.values(ROUTES).includes(route)) throw userError(tr('errRouteInvalid', '通道无效'));

  const config = await readConfig();
  const before = config.auto.rules.length;
  config.auto.rules = config.auto.rules.filter((rule) => rule.route !== route);
  if (config.auto.rules.length === before) {
    return buildState(config, await readRuntime());
  }

  await writeConfig(config);
  if (config.mode === MODES.AUTO) await applyProxy(config);
  updateBadge(config);
  return buildState(config, await readRuntime());
}

/**
 * 手动指定通道：同时标记为固定，避免被 10 秒失败检测再次迁移。
 */
async function setRuleRoute(payload) {
  const ruleId = payload?.ruleId;
  const route = payload?.route;
  if (!Object.values(ROUTES).includes(route)) throw userError(tr('errRouteInvalid', '通道无效'));

  const config = await readConfig();
  const rule = config.auto.rules.find((item) => item.id === ruleId);
  if (!rule) throw userError(tr('errRuleMissing', '规则不存在'));

  rule.route = route;
  rule.locked = true;
  rule.auto = false;

  await writeConfig(config);
  if (config.mode === MODES.AUTO) await applyProxy(config);
  updateBadge(config);
  return buildState(config, await readRuntime());
}

async function toggleRuleLock(payload) {
  const config = await readConfig();
  const rule = config.auto.rules.find((item) => item.id === payload?.ruleId);
  if (!rule) throw userError(tr('errRuleMissing', '规则不存在'));

  rule.locked = !rule.locked;
  if (rule.locked) rule.auto = false;

  await writeConfig(config);
  if (config.mode === MODES.AUTO) await applyProxy(config);
  updateBadge(config);
  return buildState(config, await readRuntime());
}

async function getState() {
  const config = await readConfig();
  return buildState(config, await readRuntime());
}

const TEST_TARGETS = Object.freeze([
  'http://www.gstatic.com/generate_204',
  'https://www.gstatic.com/generate_204',
]);
const TEST_TIMEOUT_MS = 6000;

async function fetchWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      mode: 'no-cors',
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 测试代理可达性：临时把 Chrome 代理指向待测配置，请求一个轻量探测地址，
 * 无论成功失败都会恢复原来的代理设置。
 */
async function testProfile(rawProfile) {
  const profile = {
    ...rawProfile,
    name: String(rawProfile?.name || '').trim() || 'test',
    bypassList: [],
  };
  const errors = validateProfile(profile);
  if (hasErrors(errors)) throw userError(Object.values(errors)[0]);

  const config = await readConfig();
  let applied = false;
  let lastError = 'unreachable';

  try {
    await setChromeProxy(buildProxyConfig(MODES.PROXY, profile));
    applied = true;

    for (const target of TEST_TARGETS) {
      const started = Date.now();
      try {
        await fetchWithTimeout(target, TEST_TIMEOUT_MS);
        return { ok: true, latencyMs: Date.now() - started, target };
      } catch (error) {
        lastError = error?.name === 'AbortError' ? 'timeout' : (error?.message || 'failed');
      }
    }

    return { ok: false, error: lastError };
  } finally {
    if (applied) {
      try {
        await applyProxy(config);
      } catch (error) {
        console.error('[Auto Switch] 测试后恢复代理设置失败', error);
      }
    }
  }
}

async function handleMessage(message) {
  switch (message.type) {
    case MESSAGE_TYPES.GET_STATE:
      return { state: await getState() };
    case MESSAGE_TYPES.SET_MODE:
      return { state: await setMode(message.mode) };
    case MESSAGE_TYPES.SET_ACTIVE_PROFILE:
      return { state: await setActiveProfile(message.profileId) };
    case MESSAGE_TYPES.SAVE_SETTINGS:
      return { state: await saveSettings(message.settings) };
    case MESSAGE_TYPES.ADD_RULE:
      return { state: await addRule(message) };
    case MESSAGE_TYPES.DELETE_RULE:
      return { state: await deleteRule(message.ruleId) };
    case MESSAGE_TYPES.CLEAR_RULES:
      return { state: await clearRules(message.route) };
    case MESSAGE_TYPES.SET_RULE_ROUTE:
      return { state: await setRuleRoute(message) };
    case MESSAGE_TYPES.TOGGLE_RULE_LOCK:
      return { state: await toggleRuleLock(message) };
    case MESSAGE_TYPES.TEST_PROFILE:
      return { result: await testProfile(message.profile) };
    default:
      throw userError(tr('errUnknownAction', '未知操作'));
  }
}

async function resolveProxyAuth() {
  const config = await readConfig();
  if (config.mode === MODES.DIRECT) return null;

  const profile = getActiveProfile(config);
  if (!profile || (!profile.username && !profile.password)) return null;
  return {
    username: profile.username || '',
    password: profile.password || '',
  };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !message || typeof message.type !== 'string') {
    return false;
  }

  run(() => handleMessage(message))
    .then(async (result) => {
      if (result?.state) {
        result.state.proxy = await getProxyStatus();
      }
      sendResponse({ ok: true, ...result });
    })
    .catch((error) => {
      sendResponse({
        ok: false,
        error: error?.message || tr('actionFailed', '操作失败'),
        details: error?.details,
      });
    });
  return true;
});

chrome.webRequest.onBeforeRequest.addListener((details) => {
  if (details.tabId < 0) return;
  trackRequestSync(details);
}, REQUEST_FILTER);

chrome.webRequest.onCompleted.addListener((details) => {
  clearPending(details.requestId);
}, REQUEST_FILTER);

chrome.webRequest.onErrorOccurred.addListener((details) => {
  clearPending(details.requestId);
}, REQUEST_FILTER);

chrome.webRequest.onAuthRequired.addListener(
  (details, callback) => {
    if (!details.isProxy || authAttempted.has(details.requestId)) {
      callback({});
      return;
    }

    resolveProxyAuth()
      .then((credentials) => {
        if (!credentials) {
          callback({});
          return;
        }
        authAttempted.add(details.requestId);
        if (authAttempted.size > 500) {
          authAttempted.delete(authAttempted.values().next().value);
        }
        callback({ authCredentials: credentials });
      })
      .catch((error) => {
        console.error('[Auto Switch] 读取代理认证信息失败', error);
        callback({});
      });
  },
  { urls: ['<all_urls>'] },
  ['asyncBlocking'],
);

chrome.runtime.onInstalled.addListener(() => {
  run(async () => {
    pending.forEach((item) => clearTimeout(item.timer));
    pending.clear();
    await initialize();
  }).catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  run(async () => {
    pending.forEach((item) => clearTimeout(item.timer));
    pending.clear();
    await initialize();
  }).catch(() => {});
});

run(async () => {}).catch(() => {});
