import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Loader2, PlugZap, Save, Trash2, X } from 'lucide-react';
import type {
  EngineModeSetting,
  MaskedProviderConfig,
  PolishMode,
  ProviderKind,
  TestConnectionResult,
} from '../shared/types.js';

interface SettingsDrawerProps {
  settings: MaskedProviderConfig;
  onSave: (input: {
    mode: EngineModeSetting;
    polishMode: PolishMode;
    provider: ProviderKind;
    baseUrl: string;
    model: string;
    apiKey?: string;
    clearApiKey?: boolean;
  }) => Promise<MaskedProviderConfig>;
  onTest: (input: {
    provider: ProviderKind;
    baseUrl: string;
    model: string;
    apiKey?: string;
  }) => Promise<TestConnectionResult>;
  onClose: () => void;
}

const URL_PRESETS: Array<{
  label: string;
  provider: ProviderKind;
  baseUrl: string;
  model: string;
}> = [
  {
    label: 'OpenAI',
    provider: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
  {
    label: 'DeepSeek',
    provider: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  },
  {
    label: 'OpenRouter',
    provider: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'google/gemini-2.5-flash',
  },
  {
    label: 'Gemini',
    provider: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    model: 'gemini-2.5-flash',
  },
  {
    label: 'Ollama',
    provider: 'openai-compatible',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5:7b',
  },
];

export function SettingsDrawer({ settings, onSave, onTest, onClose }: SettingsDrawerProps) {
  const [mode, setMode] = useState<EngineModeSetting>(settings.mode);
  const [polishMode, setPolishMode] = useState<PolishMode>(settings.polishMode);
  const [provider, setProvider] = useState<ProviderKind>(settings.provider);
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl);
  const [model, setModel] = useState(settings.model);
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestConnectionResult | null>(null);

  useEffect(() => {
    setMode(settings.mode);
    setPolishMode(settings.polishMode);
    setProvider(settings.provider);
    setBaseUrl(settings.baseUrl);
    setModel(settings.model);
  }, [settings]);

  const handleSave = async () => {
    setSaving(true);
    setTestResult(null);
    try {
      await onSave({
        mode,
        polishMode,
        provider,
        baseUrl: baseUrl.trim(),
        model: model.trim(),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      });
      setApiKey('');
      onClose();
    } catch (err) {
      setTestResult({
        ok: false,
        latencyMs: 0,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleClearKey = async () => {
    setSaving(true);
    try {
      await onSave({
        mode,
        polishMode,
        provider,
        baseUrl: baseUrl.trim(),
        model: model.trim(),
        clearApiKey: true,
      });
      setApiKey('');
      setTestResult({ ok: true, latencyMs: 0, message: '已清除保存的 API Key。' });
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await onTest({
        provider,
        baseUrl: baseUrl.trim(),
        model: model.trim(),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      });
      setTestResult(res);
    } catch (err) {
      setTestResult({
        ok: false,
        latencyMs: 0,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <>
      <motion.div
        className="pl-drawer-backdrop"
        data-pl-interactive="true"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
      />
      <motion.aside
        className="pl-drawer"
        data-pl-interactive="true"
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={{ type: 'spring', stiffness: 420, damping: 36 }}
      >
        <div className="pl-drawer-head">
          <span>引擎与 API 设置</span>
          <button type="button" className="pl-icon-btn" onClick={onClose} aria-label="关闭设置">
            <X size={16} />
          </button>
        </div>

        <div className="pl-drawer-body">
          <div className="pl-field">
            <label className="pl-field-label">运行模式</label>
            <select
              className="pl-select"
              value={mode}
              onChange={(e) => setMode(e.target.value as EngineModeSetting)}
            >
              <option value="auto">自动（有 Key 走 Live LLM，否则离线 Demo）</option>
              <option value="demo">仅离线 Demo（内置示例词库，零延迟）</option>
              <option value="live">强制 Live LLM API</option>
            </select>
          </div>

          <div className="pl-field">
            <label className="pl-field-label">一致性润色</label>
            <select
              className="pl-select"
              value={polishMode}
              onChange={(e) => setPolishMode(e.target.value as PolishMode)}
            >
              <option value="auto">始终开启（改词后自动微调衔接语）</option>
              <option value="manual">手动（需要时点击「立即润色」）</option>
              <option value="off">关闭（仅做精确局部替换）</option>
            </select>
          </div>

          <div className="pl-field">
            <label className="pl-field-label">快捷预设</label>
            <div className="pl-chip-row">
              {URL_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  className="pl-mini-pill"
                  onClick={() => {
                    setProvider(preset.provider);
                    setBaseUrl(preset.baseUrl);
                    setModel(preset.model);
                  }}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pl-field">
            <label className="pl-field-label">接口协议</label>
            <select
              className="pl-select"
              value={provider}
              onChange={(e) => {
                const next = e.target.value as ProviderKind;
                setProvider(next);
                if (next === 'gemini') {
                  setBaseUrl('https://generativelanguage.googleapis.com/v1beta');
                  setModel('gemini-2.5-flash');
                } else {
                  setBaseUrl('https://api.openai.com/v1');
                  setModel('gpt-4o-mini');
                }
              }}
            >
              <option value="openai-compatible">OpenAI 兼容 API</option>
              <option value="gemini">Google Gemini API</option>
            </select>
          </div>

          <div className="pl-field">
            <label className="pl-field-label">Base URL</label>
            <input
              className="pl-input"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://api.openai.com/v1"
            />
          </div>

          <div className="pl-field">
            <label className="pl-field-label">模型名称</label>
            <input
              className="pl-input"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="gpt-4o-mini / gemini-2.5-flash"
            />
          </div>

          <div className="pl-field">
            <label className="pl-field-label">
              API Key
              {settings.hasApiKey && (
                <span style={{ fontWeight: 400, marginLeft: 6, color: 'var(--pl-text-muted)' }}>
                  已保存 {settings.maskedApiKey}
                  {settings.envSource ? `（来自环境变量 ${settings.envSource}）` : ''}
                </span>
              )}
            </label>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                type="password"
                className="pl-input"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={settings.hasApiKey ? '留空保持当前 Key 不变' : '输入 API Key（保存在本地插件数据目录）'}
              />
              {settings.hasApiKey && !settings.envSource && (
                <button
                  type="button"
                  className="pl-icon-btn"
                  onClick={handleClearKey}
                  title="清除已保存的 API Key"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          </div>

          {testResult && (
            <div className={`pl-test-msg ${testResult.ok ? 'is-ok' : 'is-err'}`}>
              {testResult.message}
            </div>
          )}

          <p className="pl-hint" style={{ margin: 0, lineHeight: 1.55 }}>
            Key 仅保存在 MCP Server 的本地数据目录中，不会发送给对话模型。
          </p>
        </div>

        <div className="pl-drawer-foot">
          <button
            type="button"
            className="pl-btn-ghost"
            onClick={handleTest}
            disabled={testing || saving}
          >
            {testing ? <Loader2 size={13} className="pl-spin" /> : <PlugZap size={13} />}
            测试连接
          </button>
          <button
            type="button"
            className="pl-btn-primary"
            onClick={handleSave}
            disabled={saving}
          >
            {saving ? <Loader2 size={13} className="pl-spin" /> : <Save size={13} />}
            保存设置
          </button>
        </div>
      </motion.aside>
    </>
  );
}
