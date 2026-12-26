import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  DetectedDomain,
  MaskedProviderConfig,
  PolishMode,
  ProviderConfig,
  TermOption,
} from '../shared/types.js';

const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

const MAX_CACHE_ENTRIES = 300;

function resolveDataDir(): string {
  const arg = process.argv.find((item) => item.startsWith('--data-dir='));
  if (arg) {
    const value = arg.slice('--data-dir='.length).trim();
    if (value) return path.resolve(value);
  }
  const idx = process.argv.indexOf('--data-dir');
  if (idx !== -1 && process.argv[idx + 1]) {
    return path.resolve(process.argv[idx + 1]);
  }
  if (process.env.PROMPT_LENS_DATA_DIR) {
    return path.resolve(process.env.PROMPT_LENS_DATA_DIR);
  }
  return path.join(os.tmpdir(), 'prompt-lens-data');
}

function getDataDir(): string {
  return resolveDataDir();
}

function getSettingsFile(): string {
  return path.join(getDataDir(), 'settings.json');
}

function getCacheFile(): string {
  return path.join(getDataDir(), 'term_cache.json');
}

function ensureDataDir(): void {
  fs.mkdirSync(getDataDir(), { recursive: true });
}

export function maskSecret(key?: string): string {
  if (!key) return '';
  const trimmed = key.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '••••' + trimmed.slice(-2);
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

function getEnvDefaults(): { config: ProviderConfig; envSource?: string } {
  if (process.env.PROMPT_LENS_API_KEY) {
    const provider =
      process.env.PROMPT_LENS_PROVIDER === 'gemini' ? 'gemini' : 'openai-compatible';
    return {
      envSource: 'PROMPT_LENS_API_KEY',
      config: {
        mode: 'auto',
        polishMode: 'manual',
        provider,
        baseUrl:
          process.env.PROMPT_LENS_BASE_URL ||
          (provider === 'gemini' ? DEFAULT_GEMINI_BASE_URL : DEFAULT_OPENAI_BASE_URL),
        model:
          process.env.PROMPT_LENS_MODEL ||
          (provider === 'gemini' ? DEFAULT_GEMINI_MODEL : DEFAULT_OPENAI_MODEL),
        apiKey: process.env.PROMPT_LENS_API_KEY,
      },
    };
  }
  if (process.env.GEMINI_API_KEY) {
    return {
      envSource: 'GEMINI_API_KEY',
      config: {
        mode: 'auto',
        polishMode: 'manual',
        provider: 'gemini',
        baseUrl: DEFAULT_GEMINI_BASE_URL,
        model: process.env.PROMPT_LENS_MODEL || DEFAULT_GEMINI_MODEL,
        apiKey: process.env.GEMINI_API_KEY,
      },
    };
  }
  if (process.env.OPENAI_API_KEY) {
    return {
      envSource: 'OPENAI_API_KEY',
      config: {
        mode: 'auto',
        polishMode: 'manual',
        provider: 'openai-compatible',
        baseUrl: process.env.OPENAI_BASE_URL || DEFAULT_OPENAI_BASE_URL,
        model: process.env.PROMPT_LENS_MODEL || DEFAULT_OPENAI_MODEL,
        apiKey: process.env.OPENAI_API_KEY,
      },
    };
  }
  return {
    config: {
      mode: 'auto',
      polishMode: 'manual',
      provider: 'openai-compatible',
      baseUrl: DEFAULT_OPENAI_BASE_URL,
      model: DEFAULT_OPENAI_MODEL,
    },
  };
}

export function loadSettings(): { config: ProviderConfig; envSource?: string } {
  const defaults = getEnvDefaults();
  try {
    const settingsFile = getSettingsFile();
    if (!fs.existsSync(settingsFile)) {
      return defaults;
    }
    const raw = fs.readFileSync(settingsFile, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ProviderConfig>;
    const provider = parsed.provider === 'gemini' ? 'gemini' : 'openai-compatible';
    const savedKey = typeof parsed.apiKey === 'string' && parsed.apiKey.trim() ? parsed.apiKey.trim() : undefined;
    const effectiveKey = savedKey || defaults.config.apiKey;
    const polishMode: PolishMode =
      parsed.polishMode === 'auto' || parsed.polishMode === 'off' ? parsed.polishMode : 'manual';
    return {
      envSource: savedKey ? undefined : defaults.envSource,
      config: {
        mode: parsed.mode === 'demo' || parsed.mode === 'live' ? parsed.mode : 'auto',
        polishMode,
        provider,
        baseUrl:
          typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim()
            ? parsed.baseUrl.trim().replace(/\/+$/, '')
            : provider === 'gemini'
              ? DEFAULT_GEMINI_BASE_URL
              : DEFAULT_OPENAI_BASE_URL,
        model:
          typeof parsed.model === 'string' && parsed.model.trim()
            ? parsed.model.trim()
            : provider === 'gemini'
              ? DEFAULT_GEMINI_MODEL
              : DEFAULT_OPENAI_MODEL,
        apiKey: effectiveKey,
      },
    };
  } catch (err) {
    console.error('[prompt-lens] Failed to load settings:', err);
    return defaults;
  }
}

export function getEffectiveMode(config: ProviderConfig): 'demo' | 'live' {
  if (config.mode === 'demo') return 'demo';
  if (config.mode === 'live') return 'live';
  return config.apiKey && config.apiKey.trim().length > 0 ? 'live' : 'demo';
}

export function toMaskedSettings(config: ProviderConfig, envSource?: string): MaskedProviderConfig {
  const hasKey = Boolean(config.apiKey && config.apiKey.trim());
  return {
    mode: config.mode,
    polishMode: config.polishMode,
    provider: config.provider,
    baseUrl: config.baseUrl,
    model: config.model,
    hasApiKey: hasKey,
    maskedApiKey: maskSecret(config.apiKey),
    envSource,
    effectiveMode: getEffectiveMode(config),
  };
}

export interface SaveSettingsInput {
  mode?: 'auto' | 'demo' | 'live';
  polishMode?: PolishMode;
  provider?: 'openai-compatible' | 'gemini';
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  clearApiKey?: boolean;
}

export function saveSettings(input: SaveSettingsInput): MaskedProviderConfig {
  ensureDataDir();
  const current = loadSettings();
  let apiKey = current.config.apiKey;
  if (input.clearApiKey) {
    apiKey = undefined;
  } else if (typeof input.apiKey === 'string' && input.apiKey.trim().length > 0) {
    apiKey = input.apiKey.trim();
  }

  const nextProvider = input.provider ?? current.config.provider;
  const next: ProviderConfig = {
    mode: input.mode ?? current.config.mode,
    polishMode: input.polishMode ?? current.config.polishMode,
    provider: nextProvider,
    baseUrl:
      typeof input.baseUrl === 'string' && input.baseUrl.trim()
        ? input.baseUrl.trim().replace(/\/+$/, '')
        : current.config.baseUrl,
    model:
      typeof input.model === 'string' && input.model.trim()
        ? input.model.trim()
        : current.config.model,
    ...(apiKey ? { apiKey } : {}),
  };

  fs.writeFileSync(getSettingsFile(), JSON.stringify(next, null, 2), 'utf8');
  return toMaskedSettings(next, input.apiKey?.trim() ? undefined : current.envSource);
}

interface CacheFileShape {
  entries: Record<string, { options: TermOption[]; updatedAt: number }>;
}

function cacheKey(domain: DetectedDomain, term: string): string {
  return `${domain}::${term.trim().toLowerCase()}`;
}

function readCache(): CacheFileShape {
  try {
    const cacheFile = getCacheFile();
    if (!fs.existsSync(cacheFile)) return { entries: {} };
    const raw = fs.readFileSync(cacheFile, 'utf8');
    const parsed = JSON.parse(raw) as CacheFileShape;
    if (parsed && typeof parsed.entries === 'object' && parsed.entries) {
      return parsed;
    }
  } catch (err) {
    console.error('[prompt-lens] Failed to read term cache:', err);
  }
  return { entries: {} };
}

function writeCache(cache: CacheFileShape): void {
  try {
    ensureDataDir();
    const keys = Object.keys(cache.entries);
    if (keys.length > MAX_CACHE_ENTRIES) {
      keys
        .sort((a, b) => cache.entries[a].updatedAt - cache.entries[b].updatedAt)
        .slice(0, keys.length - MAX_CACHE_ENTRIES)
        .forEach((k) => {
          delete cache.entries[k];
        });
    }
    fs.writeFileSync(getCacheFile(), JSON.stringify(cache), 'utf8');
  } catch (err) {
    console.error('[prompt-lens] Failed to write term cache:', err);
  }
}

export function getCachedTermOptions(
  domain: DetectedDomain,
  term: string,
): TermOption[] | undefined {
  const cache = readCache();
  const entry = cache.entries[cacheKey(domain, term)];
  if (!entry || !Array.isArray(entry.options) || entry.options.length === 0) {
    return undefined;
  }
  return entry.options;
}

export function setCachedTermOptions(
  domain: DetectedDomain,
  term: string,
  options: TermOption[],
): void {
  if (!options.length) return;
  const cache = readCache();
  cache.entries[cacheKey(domain, term)] = {
    options,
    updatedAt: Date.now(),
  };
  writeCache(cache);
}
