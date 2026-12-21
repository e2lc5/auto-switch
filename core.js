export const MODES = Object.freeze({
  DIRECT: 'direct',
  PROXY: 'proxy',
  AUTO: 'auto',
});

export const AUTO_PHASES = Object.freeze({
  IDLE: 'idle',
  WAITING: 'waiting',
  PROXIED: 'proxied',
});

export const PROXY_SCHEMES = Object.freeze(['http', 'https', 'socks4', 'socks5']);

export const DEFAULT_BYPASS_LIST = Object.freeze(['localhost', '127.0.0.1']);

export const LIMITS = Object.freeze({
  MIN_PORT: 1,
  MAX_PORT: 65535,
  MIN_DELAY_SEC: 1,
  MAX_DELAY_SEC: 86400,
  MAX_PROFILES: 50,
  MAX_NAME_LENGTH: 40,
  MAX_HOST_LENGTH: 253,
  MAX_CREDENTIAL_LENGTH: 255,
  MAX_BYPASS_ENTRIES: 200,
  MAX_BYPASS_LENGTH: 255,
});

export const STORAGE_KEYS = Object.freeze({
  CONFIG: 'as_config',
  AUTO: 'as_auto',
});

export const MESSAGE_TYPES = Object.freeze({
  GET_STATE: 'GET_STATE',
  SET_MODE: 'SET_MODE',
  SET_ACTIVE_PROFILE: 'SET_ACTIVE_PROFILE',
  SAVE_SETTINGS: 'SAVE_SETTINGS',
  RESET_AUTO: 'RESET_AUTO',
});

export function createId() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createDefaultProfile(overrides = {}) {
  return {
    id: 'default',
    name: '默认代理',
    scheme: 'http',
    host: '127.0.0.1',
    port: 7890,
    username: '',
    password: '',
    bypassList: [...DEFAULT_BYPASS_LIST],
    ...overrides,
  };
}

export function createDefaultConfig() {
  const profile = createDefaultProfile();
  return {
    mode: MODES.DIRECT,
    profiles: [profile],
    activeProfileId: profile.id,
    autoDelaySec: 10,
  };
}

export function createIdleAuto() {
  return {
    phase: AUTO_PHASES.IDLE,
    triggerAt: null,
    deadline: null,
    triggerHost: '',
  };
}

export function normalizeBypassList(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const result = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const line = item.trim();
    if (!line || seen.has(line)) continue;
    seen.add(line);
    result.push(line.slice(0, LIMITS.MAX_BYPASS_LENGTH));
    if (result.length >= LIMITS.MAX_BYPASS_ENTRIES) break;
  }
  return result;
}

export function validateProfile(profile) {
  const errors = {};
  if (!profile || typeof profile !== 'object') {
    errors.general = '代理配置格式无效';
    return errors;
  }

  const name = typeof profile.name === 'string' ? profile.name.trim() : '';
  if (!name) {
    errors.name = '请填写配置名称';
  } else if (name.length > LIMITS.MAX_NAME_LENGTH) {
    errors.name = `配置名称不能超过 ${LIMITS.MAX_NAME_LENGTH} 个字符`;
  }

  if (!PROXY_SCHEMES.includes(profile.scheme)) {
    errors.scheme = '请选择受支持的代理协议';
  }

  const host = typeof profile.host === 'string' ? profile.host.trim() : '';
  if (!host) {
    errors.host = '请填写服务器地址';
  } else if (host.length > LIMITS.MAX_HOST_LENGTH) {
    errors.host = `服务器地址不能超过 ${LIMITS.MAX_HOST_LENGTH} 个字符`;
  } else if (/[\s/?#@]/.test(host) || host.includes('://')) {
    errors.host = '只填写主机名或 IP，不要包含协议、路径、空格或 @';
  }

  const port = Number(profile.port);
  if (!Number.isInteger(port) || port < LIMITS.MIN_PORT || port > LIMITS.MAX_PORT) {
    errors.port = `端口需为 ${LIMITS.MIN_PORT}–${LIMITS.MAX_PORT} 的整数`;
  }

  for (const field of ['username', 'password']) {
    const value = profile[field];
    if (value == null) continue;
    if (typeof value !== 'string') {
      errors[field] = '格式无效';
    } else if (value.length > LIMITS.MAX_CREDENTIAL_LENGTH) {
      errors[field] = `不能超过 ${LIMITS.MAX_CREDENTIAL_LENGTH} 个字符`;
    }
  }

  if (profile.bypassList != null && !Array.isArray(profile.bypassList)) {
    errors.bypassList = '绕过列表格式无效';
  } else if (Array.isArray(profile.bypassList)) {
    const lines = profile.bypassList.filter((item) => typeof item === 'string' && item.trim());
    if (lines.length > LIMITS.MAX_BYPASS_ENTRIES) {
      errors.bypassList = `绕过列表最多 ${LIMITS.MAX_BYPASS_ENTRIES} 条`;
    } else if (lines.some((item) => item.trim().length > LIMITS.MAX_BYPASS_LENGTH)) {
      errors.bypassList = `单条绕过规则不能超过 ${LIMITS.MAX_BYPASS_LENGTH} 个字符`;
    } else if (profile.bypassList.some((item) => item != null && typeof item !== 'string')) {
      errors.bypassList = '绕过列表格式无效';
    }
  }

  return errors;
}

export function hasErrors(errors) {
  return Object.keys(errors).length > 0;
}

export function sanitizeProfile(profile) {
  return {
    id: typeof profile.id === 'string' && profile.id ? profile.id : createId(),
    name: typeof profile.name === 'string' ? profile.name.trim() : '',
    scheme: PROXY_SCHEMES.includes(profile.scheme) ? profile.scheme : 'http',
    host: typeof profile.host === 'string' ? profile.host.trim() : '',
    port: Number(profile.port),
    username: typeof profile.username === 'string' ? profile.username : '',
    password: typeof profile.password === 'string' ? profile.password : '',
    bypassList: normalizeBypassList(profile.bypassList),
  };
}

export function normalizeConfig(raw) {
  const defaults = createDefaultConfig();
  if (!raw || typeof raw !== 'object') return defaults;

  const rawProfiles = Array.isArray(raw.profiles) ? raw.profiles : [];
  const profiles = [];
  const seen = new Set();

  for (const item of rawProfiles) {
    if (!item || typeof item !== 'object' || profiles.length >= LIMITS.MAX_PROFILES) continue;

    let id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : createId();
    while (seen.has(id)) id = createId();
    seen.add(id);

    const host = typeof item.host === 'string' ? item.host.trim() : '';
    const validHost = host && host.length <= LIMITS.MAX_HOST_LENGTH && !/[\s/?#@]/.test(host) && !host.includes('://');
    const port = Number(item.port);
    const validPort = Number.isInteger(port) && port >= LIMITS.MIN_PORT && port <= LIMITS.MAX_PORT;
    const name = typeof item.name === 'string' ? item.name.trim() : '';

    profiles.push({
      id,
      name: name ? name.slice(0, LIMITS.MAX_NAME_LENGTH) : `代理 ${profiles.length + 1}`,
      scheme: PROXY_SCHEMES.includes(item.scheme) ? item.scheme : 'http',
      host: validHost ? host : '127.0.0.1',
      port: validPort ? port : 7890,
      username: typeof item.username === 'string' ? item.username.slice(0, LIMITS.MAX_CREDENTIAL_LENGTH) : '',
      password: typeof item.password === 'string' ? item.password.slice(0, LIMITS.MAX_CREDENTIAL_LENGTH) : '',
      bypassList: Array.isArray(item.bypassList)
        ? normalizeBypassList(item.bypassList)
        : [...DEFAULT_BYPASS_LIST],
    });
  }

  if (!profiles.length) profiles.push(createDefaultProfile());

  let activeProfileId = typeof raw.activeProfileId === 'string' ? raw.activeProfileId : '';
  if (!profiles.some((profile) => profile.id === activeProfileId)) {
    activeProfileId = profiles[0].id;
  }

  const mode = Object.values(MODES).includes(raw.mode) ? raw.mode : MODES.DIRECT;
  const delay = Number(raw.autoDelaySec);
  const autoDelaySec = Number.isInteger(delay) && delay >= LIMITS.MIN_DELAY_SEC && delay <= LIMITS.MAX_DELAY_SEC
    ? delay
    : defaults.autoDelaySec;

  return { mode, profiles, activeProfileId, autoDelaySec };
}

export function validateSettingsDraft(draft) {
  const errors = [];
  const fieldErrors = {};
  let delayError = null;

  if (!draft || typeof draft !== 'object') {
    return { errors: ['设置格式无效'], fieldErrors, delayError };
  }

  const profiles = Array.isArray(draft.profiles) ? draft.profiles : [];
  if (!profiles.length) {
    errors.push('至少需要保留一个代理配置');
  }
  if (profiles.length > LIMITS.MAX_PROFILES) {
    errors.push(`最多只能创建 ${LIMITS.MAX_PROFILES} 个代理配置`);
  }

  const ids = new Set();
  profiles.forEach((profile, index) => {
    const label = typeof profile?.name === 'string' && profile.name.trim()
      ? profile.name.trim()
      : `配置 ${index + 1}`;
    const profileErrors = validateProfile(profile);
    if (hasErrors(profileErrors)) {
      const key = profile?.id || `index-${index}`;
      fieldErrors[key] = profileErrors;
      errors.push(`配置「${label}」：${Object.values(profileErrors)[0]}`);
    }
    if (typeof profile?.id !== 'string' || !profile.id) {
      errors.push(`配置「${label}」缺少 ID`);
    } else if (ids.has(profile.id)) {
      errors.push(`配置「${label}」的 ID 重复`);
    } else {
      ids.add(profile.id);
    }
  });

  if (!ids.has(draft.activeProfileId)) {
    errors.push('当前代理配置不存在，请重新选择');
  }

  const delay = Number(draft.autoDelaySec);
  if (!Number.isInteger(delay) || delay < LIMITS.MIN_DELAY_SEC || delay > LIMITS.MAX_DELAY_SEC) {
    delayError = `等待时间需为 ${LIMITS.MIN_DELAY_SEC}–${LIMITS.MAX_DELAY_SEC} 之间的整数（秒）`;
    errors.push(delayError);
  }

  return { errors, fieldErrors, delayError };
}

export function sanitizeSettingsDraft(draft) {
  return {
    profiles: draft.profiles.map(sanitizeProfile),
    activeProfileId: draft.activeProfileId,
    autoDelaySec: Number(draft.autoDelaySec),
  };
}

export function getActiveProfile(config) {
  if (!config || !Array.isArray(config.profiles)) return null;
  return config.profiles.find((profile) => profile.id === config.activeProfileId) || config.profiles[0] || null;
}

export function buildProxyConfig(mode, profile) {
  if (mode === MODES.DIRECT) {
    return { mode: 'direct' };
  }

  if (!profile) {
    throw new Error('未找到可用的代理配置');
  }

  const errors = validateProfile(profile);
  if (hasErrors(errors)) {
    throw new Error(Object.values(errors)[0]);
  }

  const rules = {
    singleProxy: {
      scheme: profile.scheme,
      host: profile.host.trim(),
      port: Number(profile.port),
    },
  };
  const bypassList = normalizeBypassList(profile.bypassList);
  if (bypassList.length) {
    rules.bypassList = bypassList;
  }

  return { mode: 'fixed_servers', rules };
}

export function getProfileEndpoint(profile) {
  if (!profile) return '';
  let host = profile.host || '';
  if (host.includes(':') && !host.startsWith('[')) host = `[${host}]`;
  return `${profile.scheme}://${host}:${profile.port}`;
}

export function getRequestHost(url) {
  try {
    return new URL(url).hostname || String(url).slice(0, 255);
  } catch {
    return String(url).slice(0, 255);
  }
}

export function normalizeAutoState(raw) {
  if (!raw || typeof raw !== 'object') return createIdleAuto();
  const phase = Object.values(AUTO_PHASES).includes(raw.phase) ? raw.phase : AUTO_PHASES.IDLE;
  if (phase === AUTO_PHASES.IDLE) return createIdleAuto();

  const triggerAt = Number(raw.triggerAt);
  const deadline = Number(raw.deadline);
  if (!Number.isFinite(triggerAt) || !Number.isFinite(deadline) || deadline < triggerAt) {
    return createIdleAuto();
  }

  return {
    phase,
    triggerAt,
    deadline,
    triggerHost: typeof raw.triggerHost === 'string' ? raw.triggerHost.slice(0, 255) : '',
  };
}

export function computeRemainingMs(auto, now = Date.now()) {
  if (!auto || auto.phase !== AUTO_PHASES.WAITING) return 0;
  return Math.max(0, Number(auto.deadline) - now);
}
