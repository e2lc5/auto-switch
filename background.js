import {
  AUTO_PHASES,
  MESSAGE_TYPES,
  MODES,
  STORAGE_KEYS,
  buildProxyConfig,
  createIdleAuto,
  getActiveProfile,
  getRequestHost,
  normalizeAutoState,
  normalizeConfig,
  sanitizeSettingsDraft,
  validateSettingsDraft,
} from './core.js';

const ALARM_NAME = 'auto-switch-deadline';
const DIRECT_CONFIG = Object.freeze({ mode: 'direct' });
const REQUEST_FILTER = Object.freeze({
  urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'],
});

let initialized = false;
let queue = Promise.resolve();
let autoTimer = null;
const authAttempted = new Set();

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
  return config;
}

async function writeConfig(config) {
  await chrome.storage.local.set({ [STORAGE_KEYS.CONFIG]: config });
}

async function readAuto() {
  const key = STORAGE_KEYS.AUTO;
  const stored = await chrome.storage.session.get(key);
  return normalizeAutoState(stored[key]);
}

async function writeAuto(config, auto) {
  await chrome.storage.session.set({ [STORAGE_KEYS.AUTO]: auto });
  await updateBadge(config, auto);
}

function updateBadge(config, auto) {
  const mode = config.mode;
  const activeProfile = getActiveProfile(config);
  let text = '直';
  let color = '#16a34a';
  let title = 'Auto Switch · 直连模式';

  if (mode === MODES.PROXY) {
    text = '代';
    color = '#2563eb';
    title = activeProfile
      ? `Auto Switch · 代理模式 · ${activeProfile.name}（${activeProfile.host}:${activeProfile.port}）`
      : 'Auto Switch · 代理模式';
  } else if (mode === MODES.AUTO) {
    text = '自';
    if (auto.phase === AUTO_PHASES.PROXIED) {
      color = '#7c3aed';
      title = activeProfile
        ? `Auto Switch · 自动模式 · 已切换到 ${activeProfile.name}`
        : 'Auto Switch · 自动模式 · 已切换到代理';
    } else if (auto.phase === AUTO_PHASES.WAITING) {
      color = '#d97706';
      title = 'Auto Switch · 自动模式 · 倒计时中';
    } else {
      color = '#d97706';
      title = 'Auto Switch · 自动模式 · 等待请求';
    }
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

function clearAutoTimeout() {
  if (autoTimer !== null) {
    clearTimeout(autoTimer);
    autoTimer = null;
  }
}

function clearAutoTimer() {
  clearAutoTimeout();
  chrome.alarms.clear(ALARM_NAME).catch(() => {});
}

function scheduleAuto(auto) {
  clearAutoTimeout();
  if (auto.phase !== AUTO_PHASES.WAITING || !Number.isFinite(auto.deadline)) {
    clearAutoTimer();
    return;
  }

  const delay = Math.max(0, auto.deadline - Date.now());
  autoTimer = setTimeout(() => {
    autoTimer = null;
    run(() => handleDeadline()).catch(() => {});
  }, delay);
  // 同名闹钟会被 Chrome 直接替换，用于 Service Worker 被回收后的兜底唤醒。
  chrome.alarms.create(ALARM_NAME, { when: auto.deadline });
}

async function setChromeProxy(proxyConfig) {
  await chrome.proxy.settings.set({ value: proxyConfig, scope: 'regular' });
}

async function applyConfigToChrome(config, auto) {
  const shouldUseProxy = config.mode === MODES.PROXY
    || (config.mode === MODES.AUTO && auto.phase === AUTO_PHASES.PROXIED);

  if (shouldUseProxy) {
    await setChromeProxy(buildProxyConfig(MODES.PROXY, getActiveProfile(config)));
  } else {
    await setChromeProxy(DIRECT_CONFIG);
  }
}

function buildState(config, auto) {
  return {
    config,
    auto,
    now: Date.now(),
  };
}

async function initialize() {
  const config = await readConfig();
  const auto = await readAuto();

  if (config.mode !== MODES.AUTO) {
    const idleAuto = createIdleAuto();
    await applyConfigToChrome(config, idleAuto);
    clearAutoTimer();
    await writeAuto(config, idleAuto);
    return;
  }

  if (auto.phase === AUTO_PHASES.WAITING && Date.now() >= auto.deadline) {
    await activateAutoProxy(config, auto);
    return;
  }

  await applyConfigToChrome(config, auto);
  if (auto.phase === AUTO_PHASES.WAITING) {
    scheduleAuto(auto);
  } else {
    clearAutoTimer();
  }
  await writeAuto(config, auto);
}

async function activateAutoProxy(config, auto) {
  let proxyConfig;
  try {
    proxyConfig = buildProxyConfig(MODES.PROXY, getActiveProfile(config));
    await setChromeProxy(proxyConfig);
  } catch (error) {
    console.error('[Auto Switch] 自动切换代理失败', error);
    clearAutoTimer();
    await writeAuto(config, createIdleAuto());
    return;
  }

  clearAutoTimer();
  await writeAuto(config, { ...auto, phase: AUTO_PHASES.PROXIED });
}

async function handleDeadline() {
  const config = await readConfig();
  const auto = await readAuto();

  if (config.mode !== MODES.AUTO || auto.phase !== AUTO_PHASES.WAITING) {
    clearAutoTimer();
    return;
  }

  if (Date.now() < auto.deadline) {
    scheduleAuto(auto);
    return;
  }

  await activateAutoProxy(config, auto);
}

async function handleRequest(details) {
  const config = await readConfig();
  if (config.mode !== MODES.AUTO) return;

  const auto = await readAuto();
  const now = Date.now();

  if (auto.phase === AUTO_PHASES.WAITING) {
    if (now >= auto.deadline) {
      await activateAutoProxy(config, auto);
    }
    return;
  }

  if (auto.phase !== AUTO_PHASES.IDLE) return;

  const nextAuto = {
    phase: AUTO_PHASES.WAITING,
    triggerAt: now,
    deadline: now + config.autoDelaySec * 1000,
    triggerHost: getRequestHost(details.url),
  };
  await writeAuto(config, nextAuto);
  scheduleAuto(nextAuto);
}

async function setMode(mode) {
  if (!Object.values(MODES).includes(mode)) {
    throw userError('无效的模式');
  }

  const config = await readConfig();
  const nextConfig = { ...config, mode };

  if (mode !== MODES.DIRECT) {
    buildProxyConfig(MODES.PROXY, getActiveProfile(nextConfig));
  }

  const nextAuto = createIdleAuto();
  await applyConfigToChrome(nextConfig, nextAuto);
  clearAutoTimer();
  await writeConfig(nextConfig);
  await writeAuto(nextConfig, nextAuto);
  return buildState(nextConfig, nextAuto);
}

async function setActiveProfile(profileId) {
  const config = await readConfig();
  const profile = config.profiles.find((item) => item.id === profileId);
  if (!profile) {
    throw userError('代理配置不存在');
  }

  const nextConfig = { ...config, activeProfileId: profileId };
  const auto = await readAuto();

  if (config.mode !== MODES.DIRECT) {
    buildProxyConfig(MODES.PROXY, profile);
  }

  const shouldApply = config.mode === MODES.PROXY
    || (config.mode === MODES.AUTO && auto.phase === AUTO_PHASES.PROXIED);
  if (shouldApply) {
    await setChromeProxy(buildProxyConfig(MODES.PROXY, profile));
  }

  await writeConfig(nextConfig);
  await writeAuto(nextConfig, auto);
  return buildState(nextConfig, auto);
}

async function saveSettings(payload) {
  const draft = {
    profiles: payload?.profiles,
    activeProfileId: payload?.activeProfileId,
    autoDelaySec: payload?.autoDelaySec,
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
    autoDelaySec: clean.autoDelaySec,
  };

  let oldAuto = await readAuto();
  if (nextConfig.mode !== MODES.AUTO && oldAuto.phase !== AUTO_PHASES.IDLE) {
    oldAuto = createIdleAuto();
  }

  const activeProfile = getActiveProfile(nextConfig);
  if (nextConfig.mode !== MODES.DIRECT) {
    buildProxyConfig(MODES.PROXY, activeProfile);
  }

  const shouldApplyNow = nextConfig.mode === MODES.PROXY
    || (nextConfig.mode === MODES.AUTO && oldAuto.phase === AUTO_PHASES.PROXIED);
  if (shouldApplyNow) {
    await setChromeProxy(buildProxyConfig(MODES.PROXY, activeProfile));
  }

  await writeConfig(nextConfig);

  if (nextConfig.mode === MODES.AUTO && oldAuto.phase === AUTO_PHASES.WAITING) {
    const deadline = oldAuto.triggerAt + nextConfig.autoDelaySec * 1000;
    const delayChanged = deadline !== oldAuto.deadline;
    if (delayChanged) {
      const nextAuto = { ...oldAuto, deadline };
      if (Date.now() >= deadline) {
        clearAutoTimer();
        await activateAutoProxy(nextConfig, nextAuto);
      } else {
        await writeAuto(nextConfig, nextAuto);
        scheduleAuto(nextAuto);
      }
    } else {
      await writeAuto(nextConfig, oldAuto);
    }
  } else {
    await writeAuto(nextConfig, oldAuto);
  }

  const finalAuto = await readAuto();
  return buildState(nextConfig, finalAuto);
}

async function resetAuto() {
  const config = await readConfig();
  const auto = createIdleAuto();

  if (config.mode === MODES.AUTO) {
    await setChromeProxy(DIRECT_CONFIG);
  }
  clearAutoTimer();
  await writeAuto(config, auto);
  return buildState(config, auto);
}

async function getState() {
  const config = await readConfig();
  let auto = await readAuto();

  if (config.mode !== MODES.AUTO) {
    if (auto.phase !== AUTO_PHASES.IDLE) {
      auto = createIdleAuto();
      await writeAuto(config, auto);
    }
  } else if (auto.phase === AUTO_PHASES.WAITING && Date.now() >= auto.deadline) {
    await activateAutoProxy(config, auto);
    auto = await readAuto();
  }

  return buildState(config, auto);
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
    case MESSAGE_TYPES.RESET_AUTO:
      return { state: await resetAuto() };
    default:
      throw userError('未知操作');
  }
}

async function resolveProxyAuth() {
  const config = await readConfig();
  if (config.mode === MODES.DIRECT) return null;

  if (config.mode === MODES.AUTO) {
    const auto = await readAuto();
    if (auto.phase !== AUTO_PHASES.PROXIED) return null;
  }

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
    .then((result) => {
      sendResponse({ ok: true, ...result });
    })
    .catch((error) => {
      sendResponse({
        ok: false,
        error: error?.message || '操作失败',
        details: error?.details,
      });
    });
  return true;
});

chrome.webRequest.onBeforeRequest.addListener((details) => {
  if (details.tabId < 0) return;
  run(() => handleRequest(details)).catch(() => {});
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

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== ALARM_NAME) return;
  run(() => handleDeadline()).catch(() => {});
});

chrome.runtime.onInstalled.addListener(() => {
  run(async () => {
    clearAutoTimer();
    const config = await readConfig();
    const auto = createIdleAuto();
    await applyConfigToChrome(config, auto);
    await writeConfig(config);
    await writeAuto(config, auto);
  }).catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  run(async () => {
    clearAutoTimer();
    const config = await readConfig();
    const auto = createIdleAuto();
    await applyConfigToChrome(config, auto);
    await writeAuto(config, auto);
  }).catch(() => {});
});

run(async () => {}).catch(() => {});
