import { useCallback, useEffect, useRef, useState } from 'react';
import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import type { OpenPromptLensPayload } from '../shared/types.js';

export interface HostCaps {
  serverTools: boolean;
  message: boolean;
  updateModelContext: boolean;
}

export interface UseMcpAppResult {
  connected: boolean;
  standalone: boolean;
  theme: 'light' | 'dark';
  capabilities: HostCaps;
  initialPayload: OpenPromptLensPayload | null;
  pendingInputPrompt: string | null;
  callTool: <T>(name: string, args?: Record<string, unknown>) => Promise<T>;
  sendToConversation: (text: string) => Promise<{ ok: boolean; error?: string }>;
  attachToComposer: (text: string) => Promise<{ ok: boolean; error?: string }>;
}

const DEFAULT_CAPS: HostCaps = {
  serverTools: false,
  message: false,
  updateModelContext: false,
};

function detectSystemTheme(): 'light' | 'dark' {
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export function useMcpApp(): UseMcpAppResult {
  const appRef = useRef<App | null>(null);
  const [connected, setConnected] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(detectSystemTheme);
  const [capabilities, setCapabilities] = useState<HostCaps>(DEFAULT_CAPS);
  const [initialPayload, setInitialPayload] = useState<OpenPromptLensPayload | null>(null);
  const [pendingInputPrompt, setPendingInputPrompt] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const app = new App({ name: 'Prompt Lens', version: '0.1.0' }, {});
    appRef.current = app;

    // Register handlers BEFORE connect() so no initial notification is missed.
    app.ontoolinput = ({ arguments: args }) => {
      if (cancelled) return;
      const p = args && typeof args === 'object' ? (args as { initialPrompt?: unknown }).initialPrompt : undefined;
      if (typeof p === 'string' && p.trim()) {
        setPendingInputPrompt(p.trim());
      }
    };

    app.ontoolresult = (result) => {
      if (cancelled) return;
      const structured = result?.structuredContent as unknown as OpenPromptLensPayload | undefined;
      if (structured && typeof structured === 'object' && ('presets' in structured || 'settingsSummary' in structured)) {
        setInitialPayload(structured);
        setPendingInputPrompt(null);
      }
    };

    app.ontoolcancelled = () => {
      if (cancelled) return;
      setPendingInputPrompt(null);
    };

    app.onhostcontextchanged = (ctx) => {
      if (cancelled) return;
      if (ctx.theme === 'dark' || ctx.theme === 'light') {
        setTheme(ctx.theme);
        applyDocumentTheme(ctx.theme);
        document.documentElement.dataset.theme = ctx.theme;
      }
      if (ctx.styles?.variables) {
        applyHostStyleVariables(ctx.styles.variables);
      }
    };

    const connectWithTimeout = async () => {
      // Detect non-iframe standalone dev preview quickly
      if (window.parent === window) {
        if (!cancelled) {
          document.documentElement.dataset.theme = detectSystemTheme();
          setStandalone(true);
        }
        return;
      }
      try {
        await Promise.race([
          app.connect(),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('connect timeout')), 4500)),
        ]);
        if (cancelled) return;
        const ctx = app.getHostContext();
        if (ctx?.theme === 'dark' || ctx?.theme === 'light') {
          setTheme(ctx.theme);
          applyDocumentTheme(ctx.theme);
          document.documentElement.dataset.theme = ctx.theme;
        } else {
          document.documentElement.dataset.theme = detectSystemTheme();
        }
        if (ctx?.styles?.variables) {
          applyHostStyleVariables(ctx.styles.variables);
        }
        const caps = app.getHostCapabilities();
        setCapabilities({
          serverTools: Boolean(caps?.serverTools),
          message: Boolean(caps?.message),
          updateModelContext: Boolean(caps?.updateModelContext),
        });
        setConnected(true);
      } catch (err) {
        console.warn('[prompt-lens] Host connect failed or timed out:', err);
        if (!cancelled) {
          document.documentElement.dataset.theme = detectSystemTheme();
          setStandalone(true);
        }
      }
    };

    void connectWithTimeout();

    return () => {
      cancelled = true;
    };
  }, []);

  const callTool = useCallback(async <T,>(name: string, args: Record<string, unknown> = {}): Promise<T> => {
    const app = appRef.current;
    if (!app) throw new Error('MCP App 尚未初始化');
    const result = await app.callServerTool({ name, arguments: args });
    if (result.isError) {
      const msg = result.content?.find((c) => c.type === 'text')?.text ?? '工具调用失败';
      throw new Error(msg);
    }
    return result.structuredContent as unknown as T;
  }, []);

  const sendToConversation = useCallback(async (text: string): Promise<{ ok: boolean; error?: string }> => {
    const app = appRef.current;
    if (!app || !capabilities.message) {
      return { ok: false, error: '当前视图不支持直接发送到对话，请使用复制按钮。' };
    }
    try {
      const res = await app.sendMessage({
        role: 'user',
        content: [{ type: 'text', text }],
      });
      if (res?.isError) {
        return { ok: false, error: '宿主拒绝了发送请求' };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }, [capabilities.message]);

  const attachToComposer = useCallback(async (text: string): Promise<{ ok: boolean; error?: string }> => {
    const app = appRef.current;
    if (!app || !capabilities.updateModelContext) {
      return { ok: false, error: '当前视图不支持挂载到输入框。' };
    }
    try {
      await app.updateModelContext({
        content: [
          {
            type: 'text',
            text,
            _meta: {
              'com.google.antigravity/ui': {
                label: '语镜 精修提示词',
                description: text.slice(0, 140),
              },
            },
          } as { type: 'text'; text: string },
        ],
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }, [capabilities.updateModelContext]);

  return {
    connected,
    standalone,
    theme,
    capabilities,
    initialPayload,
    pendingInputPrompt,
    callTool,
    sendToConversation,
    attachToComposer,
  };
}
