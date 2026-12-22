export const MODES = Object.freeze({
  DIRECT: 'direct',
  PROXY: 'proxy',
  AUTO: 'auto',
});

export const ROUTES = Object.freeze({
  DIRECT: 'direct',
  PROXY: 'proxy',
});

export const PROXY_SCHEMES = Object.freeze(['http', 'https', 'socks4', 'socks5']);

export const DEFAULT_BYPASS_LIST = Object.freeze(['localhost', '127.0.0.1']);

export const LIMITS = Object.freeze({
  MIN_PORT: 1,
  MAX_PORT: 65535,
  MAX_PROFILES: 50,
  MAX_NAME_LENGTH: 40,
  MAX_HOST_LENGTH: 253,
  MAX_CREDENTIAL_LENGTH: 255,
  MAX_BYPASS_ENTRIES: 200,
  MAX_BYPASS_LENGTH: 255,
  MAX_RULES: 500,
  MAX_PATTERN_LENGTH: 253,
  MIN_TIMEOUT_SEC: 3,
  MAX_TIMEOUT_SEC: 120,
  DEFAULT_TIMEOUT_SEC: 10,
  MAX_FAILURES: 50,
});

export const STORAGE_KEYS = Object.freeze({
  CONFIG: 'as_config',
  RUNTIME: 'as_runtime',
});

export const MESSAGE_TYPES = Object.freeze({
  GET_STATE: 'GET_STATE',
  SET_MODE: 'SET_MODE',
  SET_ACTIVE_PROFILE: 'SET_ACTIVE_PROFILE',
  SAVE_SETTINGS: 'SAVE_SETTINGS',
  ADD_RULE: 'ADD_RULE',
  DELETE_RULE: 'DELETE_RULE',
  CLEAR_RULES: 'CLEAR_RULES',
  SET_RULE_ROUTE: 'SET_RULE_ROUTE',
  TOGGLE_RULE_LOCK: 'TOGGLE_RULE_LOCK',
  TEST_PROFILE: 'TEST_PROFILE',
  SET_AUTO_DEFAULT: 'SET_AUTO_DEFAULT',
  SET_AUTO_TIMEOUT: 'SET_AUTO_TIMEOUT',
  CLEAR_FAILURES: 'CLEAR_FAILURES',
});

const ENGLISH_UI = (() => {
  try {
    const language = String(globalThis.chrome?.i18n?.getUILanguage?.() || '').toLowerCase();
    return Boolean(language) && !language.startsWith('zh');
  } catch {
    return false;
  }
})();

function L(zh, en) {
  return ENGLISH_UI ? en : zh;
}

// 常见二级后缀，用于把 www.api.github.com 归并到 github.com
const MULTI_LEVEL_SUFFIXES = new Set([
  'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'edu.cn', 'ac.cn',
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'me.uk',
  'co.jp', 'ne.jp', 'or.jp', 'ac.jp',
  'com.au', 'net.au', 'org.au', 'edu.au',
  'com.br', 'com.tw', 'com.hk', 'com.sg', 'com.mx', 'com.tr', 'com.ru',
  'co.kr', 'co.in', 'co.nz', 'co.za', 'com.ar', 'com.pl',
]);

export function createId() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createDefaultProfile(overrides = {}) {
  return {
    id: 'default',
    name: L('默认代理', 'Default proxy'),
    scheme: 'http',
    host: '127.0.0.1',
    port: 10808,
    username: '',
    password: '',
    bypassList: [...DEFAULT_BYPASS_LIST],
    ...overrides,
  };
}

export function createDefaultAuto() {
  return {
    defaultRoute: ROUTES.DIRECT,
    timeoutSec: LIMITS.DEFAULT_TIMEOUT_SEC,
    rules: [],
  };
}

export function createDefaultConfig() {
  const profile = createDefaultProfile();
  return {
    mode: MODES.DIRECT,
    profiles: [profile],
    activeProfileId: profile.id,
    auto: createDefaultAuto(),
  };
}

export function createEmptyRuntime() {
  return {
    pending: 0,
    failures: [],
    lastFailureAt: 0,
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

/**
 * 归一化域名规则：支持 example.com、*.example.com、.example.com、带协议的 URL。
 * 统一返回 example.com 或 *.example.com；无效时返回空字符串。
 */
export function normalizePattern(input) {
  if (typeof input !== 'string') return '';
  let value = input.trim().toLowerCase();
  if (!value) return '';
  value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  value = value.split(/[/?#]/)[0];
  value = value.replace(/:\d+$/, '');

  let wildcard = false;
  if (value.startsWith('*')) {
    wildcard = true;
    value = value.replace(/^\*+/, '').replace(/^\./, '');
  } else if (value.startsWith('.')) {
    wildcard = true;
    value = value.slice(1);
  }

  value = value.replace(/\.+$/, '');
  if (!value) return '';
  if (/[\s*/:#?@]/.test(value)) return '';
  if (value.length > LIMITS.MAX_PATTERN_LENGTH) return '';
  return wildcard ? `*.${value}` : value;
}

export function patternMatchesHost(pattern, host) {
  if (!pattern || !host) return false;
  const target = String(host).trim().toLowerCase().replace(/\.$/, '');
  const rule = String(pattern).trim().toLowerCase();
  if (!target || !rule) return false;
  if (rule.startsWith('*.')) {
    const base = rule.slice(2);
    return target === base || target.endsWith(`.${base}`);
  }
  return target === rule;
}

export function isLocalHost(host) {
  if (!host) return true;
  const value = String(host).toLowerCase();
  if (value === 'localhost' || value.endsWith('.localhost')) return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(value)) return true;
  if (value.includes(':')) return true;
  return false;
}

export function toBaseDomain(host) {
  const value = String(host || '').trim().toLowerCase().replace(/\.$/, '');
  if (!value) return '';
  if (isLocalHost(value)) return value;
  const parts = value.split('.');
  if (parts.length <= 2) return value;
  const lastTwo = parts.slice(-2).join('.');
  if (MULTI_LEVEL_SUFFIXES.has(lastTwo)) return parts.slice(-3).join('.');
  return lastTwo;
}

export function findRuleForHost(rules, host) {
  if (!Array.isArray(rules) || !host) return null;
  let best = null;
  for (const rule of rules) {
    if (!rule || !patternMatchesHost(rule.pattern, host)) continue;
    // 精确规则优先级最高
    if (!rule.pattern.startsWith('*.')) return rule;
    if (!best || rule.pattern.length > best.pattern.length) best = rule;
  }
  return best;
}

export function resolveRoute(config, host) {
  const rule = findRuleForHost(config?.auto?.rules, host);
  if (rule) return rule.route;
  return config?.auto?.defaultRoute === ROUTES.PROXY ? ROUTES.PROXY : ROUTES.DIRECT;
}

export function validateProfile(profile) {
  const errors = {};
  if (!profile || typeof profile !== 'object') {
    errors.general = L('代理配置格式无效', 'Invalid proxy profile');
    return errors;
  }

  const name = typeof profile.name === 'string' ? profile.name.trim() : '';
  if (!name) {
    errors.name = L('请填写配置名称', 'Enter a profile name');
  } else if (name.length > LIMITS.MAX_NAME_LENGTH) {
    errors.name = L(
      `配置名称不能超过 ${LIMITS.MAX_NAME_LENGTH} 个字符`,
      `Name must be at most ${LIMITS.MAX_NAME_LENGTH} characters`,
    );
  }

  if (!PROXY_SCHEMES.includes(profile.scheme)) {
    errors.scheme = L('请选择受支持的代理协议', 'Choose a supported protocol');
  }

  const host = typeof profile.host === 'string' ? profile.host.trim() : '';
  if (!host) {
    errors.host = L('请填写服务器地址', 'Enter the server address');
  } else if (host.length > LIMITS.MAX_HOST_LENGTH) {
    errors.host = L(
      `服务器地址不能超过 ${LIMITS.MAX_HOST_LENGTH} 个字符`,
      `Server address must be at most ${LIMITS.MAX_HOST_LENGTH} characters`,
    );
  } else if (/[\s/?#@]/.test(host) || host.includes('://')) {
    errors.host = L(
      '只填写主机名或 IP，不要包含协议、路径、空格或 @',
      'Enter host or IP only, without protocol, path, spaces or @',
    );
  }

  const port = Number(profile.port);
  if (!Number.isInteger(port) || port < LIMITS.MIN_PORT || port > LIMITS.MAX_PORT) {
    errors.port = L(
      `端口需为 ${LIMITS.MIN_PORT}–${LIMITS.MAX_PORT} 的整数`,
      `Port must be an integer between ${LIMITS.MIN_PORT} and ${LIMITS.MAX_PORT}`,
    );
  }

  for (const field of ['username', 'password']) {
    const value = profile[field];
    if (value == null) continue;
    if (typeof value !== 'string') {
      errors[field] = L('格式无效', 'Invalid value');
    } else if (value.length > LIMITS.MAX_CREDENTIAL_LENGTH) {
      errors[field] = L(
        `不能超过 ${LIMITS.MAX_CREDENTIAL_LENGTH} 个字符`,
        `At most ${LIMITS.MAX_CREDENTIAL_LENGTH} characters`,
      );
    }
  }

  if (profile.bypassList != null && !Array.isArray(profile.bypassList)) {
    errors.bypassList = L('绕过列表格式无效', 'Invalid bypass list');
  } else if (Array.isArray(profile.bypassList)) {
    const lines = profile.bypassList.filter((item) => typeof item === 'string' && item.trim());
    if (lines.length > LIMITS.MAX_BYPASS_ENTRIES) {
      errors.bypassList = L(
        `绕过列表最多 ${LIMITS.MAX_BYPASS_ENTRIES} 条`,
        `At most ${LIMITS.MAX_BYPASS_ENTRIES} bypass entries`,
      );
    } else if (lines.some((item) => item.trim().length > LIMITS.MAX_BYPASS_LENGTH)) {
      errors.bypassList = L(
        `单条绕过规则不能超过 ${LIMITS.MAX_BYPASS_LENGTH} 个字符`,
        `A bypass entry must be at most ${LIMITS.MAX_BYPASS_LENGTH} characters`,
      );
    } else if (profile.bypassList.some((item) => item != null && typeof item !== 'string')) {
      errors.bypassList = L('绕过列表格式无效', 'Invalid bypass list');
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

export function sanitizeRule(rule, seen = new Set()) {
  const pattern = normalizePattern(rule?.pattern);
  const id = typeof rule?.id === 'string' && rule.id && !seen.has(rule.id) ? rule.id : createId();
  seen.add(id);
  return {
    id,
    pattern,
    route: rule?.route === ROUTES.PROXY ? ROUTES.PROXY : ROUTES.DIRECT,
    locked: Boolean(rule?.locked),
    auto: Boolean(rule?.auto),
  };
}

export function normalizeRules(raw) {
  if (!Array.isArray(raw)) return [];
  const rules = [];
  const patterns = new Set();
  const ids = new Set();

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    if (rules.length >= LIMITS.MAX_RULES) break;
    const pattern = normalizePattern(item.pattern);
    if (!pattern || patterns.has(pattern)) continue;
    patterns.add(pattern);
    rules.push(sanitizeRule({ ...item, pattern }, ids));
  }

  return rules;
}

export function normalizeAuto(raw) {
  const defaults = createDefaultAuto();
  if (!raw || typeof raw !== 'object') return defaults;

  const defaultRoute = raw.defaultRoute === ROUTES.PROXY ? ROUTES.PROXY : ROUTES.DIRECT;
  const timeout = Number(raw.timeoutSec);
  const timeoutSec = Number.isInteger(timeout)
    && timeout >= LIMITS.MIN_TIMEOUT_SEC
    && timeout <= LIMITS.MAX_TIMEOUT_SEC
    ? timeout
    : defaults.timeoutSec;

  return {
    defaultRoute,
    timeoutSec,
    rules: normalizeRules(raw.rules),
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
      name: name ? name.slice(0, LIMITS.MAX_NAME_LENGTH) : L(`代理 ${profiles.length + 1}`, `Proxy ${profiles.length + 1}`),
      scheme: PROXY_SCHEMES.includes(item.scheme) ? item.scheme : 'http',
      host: validHost ? host : '127.0.0.1',
      port: validPort ? port : 10808,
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

  return { mode, profiles, activeProfileId, auto: normalizeAuto(raw.auto) };
}

export function validateAuto(auto) {
  const errors = [];
  const fieldErrors = {};
  const ruleErrors = {};
  const value = auto && typeof auto === 'object' ? auto : {};

  if (!Object.values(ROUTES).includes(value.defaultRoute)) {
    fieldErrors.defaultRoute = L('默认通道无效', 'Invalid default route');
    errors.push(fieldErrors.defaultRoute);
  }

  const timeout = Number(value.timeoutSec);
  if (!Number.isInteger(timeout) || timeout < LIMITS.MIN_TIMEOUT_SEC || timeout > LIMITS.MAX_TIMEOUT_SEC) {
    fieldErrors.timeoutSec = L(
      `超时时间需为 ${LIMITS.MIN_TIMEOUT_SEC}–${LIMITS.MAX_TIMEOUT_SEC} 之间的整数（秒）`,
      `Timeout must be an integer between ${LIMITS.MIN_TIMEOUT_SEC} and ${LIMITS.MAX_TIMEOUT_SEC} seconds`,
    );
    errors.push(fieldErrors.timeoutSec);
  }

  const rules = Array.isArray(value.rules) ? value.rules : [];
  if (rules.length > LIMITS.MAX_RULES) {
    errors.push(L(
      `最多只能记录 ${LIMITS.MAX_RULES} 条地址规则`,
      `At most ${LIMITS.MAX_RULES} address rules are allowed`,
    ));
  }

  const patterns = new Set();
  rules.forEach((rule, index) => {
    const pattern = normalizePattern(rule?.pattern);
    if (!pattern) {
      ruleErrors[index] = L(
        '地址格式无效，请填写 *.example.com 或 example.com',
        'Invalid address. Use *.example.com or example.com',
      );
      errors.push(L(`第 ${index + 1} 条规则：`, `Rule ${index + 1}: `) + ruleErrors[index]);
      return;
    }
    if (patterns.has(pattern)) {
      ruleErrors[index] = L('地址重复', 'Duplicate address');
      errors.push(L(`规则「${pattern}」重复`, `Duplicate rule "${pattern}"`));
      return;
    }
    patterns.add(pattern);
    if (!Object.values(ROUTES).includes(rule?.route)) {
      ruleErrors[index] = L('通道无效', 'Invalid route');
      errors.push(L(
        `规则「${pattern}」的通道无效`,
        `Rule "${pattern}" has an invalid route`,
      ));
    }
  });

  return { errors, fieldErrors, ruleErrors };
}

export function validateSettingsDraft(draft) {
  const fieldErrors = {};

  if (!draft || typeof draft !== 'object') {
    return {
      errors: [L('设置格式无效', 'Invalid settings')],
      fieldErrors,
      autoErrors: { errors: [], fieldErrors: {}, ruleErrors: {} },
    };
  }

  const errors = [];
  const profiles = Array.isArray(draft.profiles) ? draft.profiles : [];
  if (!profiles.length) {
    errors.push(L('至少需要保留一个代理配置', 'Keep at least one proxy profile'));
  }
  if (profiles.length > LIMITS.MAX_PROFILES) {
    errors.push(L(
      `最多只能创建 ${LIMITS.MAX_PROFILES} 个代理配置`,
      `At most ${LIMITS.MAX_PROFILES} proxy profiles are allowed`,
    ));
  }

  const ids = new Set();
  profiles.forEach((profile, index) => {
    const label = typeof profile?.name === 'string' && profile.name.trim()
      ? profile.name.trim()
      : L(`配置 ${index + 1}`, `Profile ${index + 1}`);
    const profileErrors = validateProfile(profile);
    if (hasErrors(profileErrors)) {
      const key = profile?.id || `index-${index}`;
      fieldErrors[key] = profileErrors;
      errors.push(L(`配置「${label}」：`, `Profile "${label}": `) + Object.values(profileErrors)[0]);
    }
    if (typeof profile?.id !== 'string' || !profile.id) {
      errors.push(L(`配置「${label}」缺少 ID`, `Profile "${label}" is missing an ID`));
    } else if (ids.has(profile.id)) {
      errors.push(L(`配置「${label}」的 ID 重复`, `Profile "${label}" has a duplicate ID`));
    } else {
      ids.add(profile.id);
    }
  });

  if (!ids.has(draft.activeProfileId)) {
    errors.push(L('当前代理配置不存在，请重新选择', 'The current proxy profile no longer exists'));
  }

  const autoErrors = validateAuto(draft.auto);
  errors.push(...autoErrors.errors);

  return { errors, fieldErrors, autoErrors };
}

export function sanitizeSettingsDraft(draft) {
  return {
    profiles: draft.profiles.map(sanitizeProfile),
    activeProfileId: draft.activeProfileId,
    auto: {
      defaultRoute: draft.auto?.defaultRoute === ROUTES.PROXY ? ROUTES.PROXY : ROUTES.DIRECT,
      timeoutSec: Number(draft.auto?.timeoutSec),
      rules: (Array.isArray(draft.auto?.rules) ? draft.auto.rules : []).map((rule) => sanitizeRule(rule)),
    },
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
    throw new Error(L('未找到可用的代理配置', 'No proxy profile available'));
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

export function formatHostPort(host, port) {
  const rawHost = String(host ?? '').trim();
  if (!rawHost) return '';
  let displayHost = rawHost;
  if (displayHost.includes(':') && !displayHost.startsWith('[')) displayHost = `[${displayHost}]`;
  return `${displayHost}:${port}`;
}

export function getRequestHost(url) {
  try {
    return new URL(url).hostname || String(url).slice(0, 255);
  } catch {
    return String(url).slice(0, 255);
  }
}

function pacProxyString(profile) {
  const keywords = { http: 'PROXY', https: 'HTTPS', socks4: 'SOCKS', socks5: 'SOCKS5' };
  const keyword = keywords[profile.scheme] || 'PROXY';
  return `${keyword} ${formatHostPort(profile.host, profile.port)}`;
}

/**
 * 生成 PAC：精确规则优先，其次是最长 *.suffix，最后使用默认通道。
 */
export function buildPacScript(config) {
  const profile = getActiveProfile(config);
  if (!profile) throw new Error(L('未找到可用的代理配置', 'No proxy profile available'));

  const errors = validateProfile(profile);
  if (hasErrors(errors)) throw new Error(Object.values(errors)[0]);

  const rules = [...(config.auto?.rules || [])]
    .map((rule) => {
      // PAC 里 host 统一小写，规则也必须是 JSON 字符串，大小写要一致
      const pattern = String(rule.pattern || '').trim().toLowerCase();
      return {
        h: pattern.startsWith('*.') ? pattern.slice(2) : pattern,
        w: pattern.startsWith('*.'),
        r: rule.route,
      };
    })
    .filter((rule) => rule.h)
    .sort((a, b) => {
      if (a.w !== b.w) return a.w ? 1 : -1;
      return b.h.length - a.h.length;
    });

  const bypass = normalizeBypassList(profile.bypassList).map((item) => item.toLowerCase());
  const defaultRoute = config.auto?.defaultRoute === ROUTES.PROXY ? ROUTES.PROXY : ROUTES.DIRECT;

  return [
    `var AS_RULES = ${JSON.stringify(rules)};`,
    `var AS_BYPASS = ${JSON.stringify(bypass)};`,
    `var AS_DEFAULT = ${JSON.stringify(defaultRoute)};`,
    `var AS_PROXY = ${JSON.stringify(pacProxyString(profile))};`,
    'function FindProxyForURL(url, host) {',
    '  host = String(host || "").toLowerCase();',
    '  var best = null, bestLen = -1;',
    '  for (var i = 0; i < AS_RULES.length; i++) {',
    '    var rule = AS_RULES[i];',
    '    if (rule.w) {',
    '      if (host === rule.h || (host.length > rule.h.length && host.slice(-1 * (rule.h.length + 1)) === "." + rule.h)) {',
    '        if (rule.h.length > bestLen) { best = rule; bestLen = rule.h.length; }',
    '      }',
    '    } else if (host === rule.h) {',
    '      best = rule;',
    '      break;',
    '    }',
    '  }',
    '  var route = best ? best.r : AS_DEFAULT;',
    '  if (route !== "proxy") return "DIRECT";',
    '  for (var j = 0; j < AS_BYPASS.length; j++) {',
    '    if (shExpMatch(host, AS_BYPASS[j])) return "DIRECT";',
    '  }',
    '  return AS_PROXY;',
    '}',
  ].join('\n');
}

/**
 * 判断域名是否命中绕过列表（与 PAC 里的 shExpMatch 语义一致）。
 */
export function findBypassMatch(bypassList, host) {
  const target = String(host || '').trim().toLowerCase().replace(/\.$/, '');
  if (!target || !Array.isArray(bypassList)) return '';
  for (const raw of bypassList) {
    const pattern = String(raw || '').trim().toLowerCase();
    if (!pattern) continue;
    const escaped = pattern
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.');
    if (new RegExp(`^${escaped}$`).test(target)) return pattern;
  }
  return '';
}

/**
 * 在本地执行 PAC，用于界面自检：输入域名即可看到 Chrome 会怎么走。
 */export function runPacForHost(pacScript, host) {
  if (!pacScript || !host) return '';
  const target = String(host)
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .split(/[/?#]/)[0]
    .replace(/:\d+$/, '');
  if (!target) return '';

  const shExpMatch = (value, pattern) => {
    const escaped = String(pattern)
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.');
    return new RegExp(`^${escaped}$`).test(String(value));
  };

  try {
    const find = new Function('shExpMatch', `${pacScript}\nreturn FindProxyForURL;`)(shExpMatch);
    return String(find(`http://${target}/`, target));
  } catch {
    return '';
  }
}

export function normalizeRuntime(raw) {
  const defaults = createEmptyRuntime();
  if (!raw || typeof raw !== 'object') return defaults;

  const pending = Number(raw.pending);
  const lastFailureAt = Number(raw.lastFailureAt);
  const seen = new Set();
  const failures = [];

  if (Array.isArray(raw.failures)) {
    for (const item of raw.failures) {
      if (!item || typeof item !== 'object') continue;
      if (failures.length >= LIMITS.MAX_FAILURES) break;
      const pattern = normalizePattern(item.pattern);
      if (!pattern || seen.has(pattern)) continue;
      seen.add(pattern);
      failures.push({
        pattern,
        host: typeof item.host === 'string' ? item.host.slice(0, LIMITS.MAX_HOST_LENGTH) : '',
        kind: item.kind === 'timeout' ? 'timeout' : 'reset',
        tabId: Number.isInteger(Number(item.tabId)) && Number(item.tabId) >= 0 ? Number(item.tabId) : -1,
        at: Number(item.at) || 0,
        count: Number.isFinite(Number(item.count)) && Number(item.count) > 0 ? Math.floor(Number(item.count)) : 1,
      });
    }
  }

  return {
    pending: Number.isInteger(pending) && pending > 0 ? pending : 0,
    failures: failures.sort((a, b) => b.at - a.at),
    lastFailureAt: Number.isFinite(lastFailureAt) && lastFailureAt > 0 ? lastFailureAt : 0,
  };
}

/**
 * 需要用户处理的直连失败域名：已经被规则覆盖的不再展示。
 */
export function visibleFailures(config, runtime) {
  const rules = config?.auto?.rules || [];
  const list = runtime?.failures || [];
  return list.filter((item) => !rules.some((rule) => rule.pattern === item.pattern));
}
