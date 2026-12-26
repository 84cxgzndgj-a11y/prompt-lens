import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import {
  app,
  BrowserWindow,
  clipboard,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  screen,
  Tray,
} from 'electron';

// Point shared storage.ts at a persistent user data directory BEFORE reading settings.
const SHARED_DATA_DIR = path.join(os.homedir(), '.prompt-lens');
process.env.PROMPT_LENS_DATA_DIR = SHARED_DATA_DIR;

import type {
  DetectedDomain,
  DomainMode,
  ExpandResult,
  PolishMode,
  PromptSegment,
  TermCategory,
} from '../shared/types.js';
import {
  PRESET_EXAMPLES,
  expandPromptDemo,
  fetchTermOptionsDemo,
  polishPromptDemo,
} from '../server/demoEngine.js';
import {
  expandPromptWithLLM,
  fetchTermOptionsWithLLM,
  polishPromptWithLLM,
  testConnectionWithLLM,
} from '../server/llmEngine.js';
import {
  getCachedTermOptions,
  getEffectiveMode,
  loadSettings,
  saveSettings,
  setCachedTermOptions,
  toMaskedSettings,
} from '../server/storage.js';

export type DockMode = 'smart' | 'always';

const ANCHOR_VERSION = 2;

interface CompanionPrefs {
  dockMode: DockMode;
  offsetX: number;
  offsetY: number;
  anchorVersion?: number;
  autoClearOnSwitch: boolean;
}

const PREFS_FILE = path.join(SHARED_DATA_DIR, 'companion.json');
const WIN_W = 600;
const WIN_H = 560;
const TARGET_PROCESS_PATTERNS = ['antigravity', 'codex', 'chatgpt', 'cursor', 'code'];

function loadPrefs(): CompanionPrefs {
  try {
    if (fs.existsSync(PREFS_FILE)) {
      const raw = JSON.parse(fs.readFileSync(PREFS_FILE, 'utf8')) as Partial<CompanionPrefs>;
      const dockMode: DockMode = raw.dockMode === 'always' ? 'always' : 'smart';
      const autoClearOnSwitch = typeof raw.autoClearOnSwitch === 'boolean' ? raw.autoClearOnSwitch : true;
      if (raw.anchorVersion !== ANCHOR_VERSION) {
        const migrated: CompanionPrefs = {
          dockMode,
          offsetX: 0,
          offsetY: 0,
          anchorVersion: ANCHOR_VERSION,
          autoClearOnSwitch,
        };
        savePrefs(migrated);
        return migrated;
      }
      return {
        dockMode,
        offsetX: typeof raw.offsetX === 'number' && Number.isFinite(raw.offsetX) ? Math.round(raw.offsetX) : 0,
        offsetY: typeof raw.offsetY === 'number' && Number.isFinite(raw.offsetY) ? Math.round(raw.offsetY) : 0,
        anchorVersion: ANCHOR_VERSION,
        autoClearOnSwitch,
      };
    }
  } catch {
    // ignore
  }
  return { dockMode: 'smart', offsetX: 0, offsetY: 0, anchorVersion: ANCHOR_VERSION, autoClearOnSwitch: true };
}

function savePrefs(next: CompanionPrefs): void {
  try {
    fs.mkdirSync(SHARED_DATA_DIR, { recursive: true });
    fs.writeFileSync(PREFS_FILE, JSON.stringify(next, null, 2), 'utf8');
  } catch {
    // ignore
  }
}

function formatAppDisplayName(processName: string): string {
  const lower = processName.toLowerCase();
  if (lower.includes('antigravity')) return 'Antigravity';
  if (lower.includes('codex')) return 'Codex';
  if (lower.includes('chatgpt')) return 'ChatGPT';
  if (lower.includes('cursor')) return 'Cursor';
  if (lower === 'code') return 'VS Code';
  return processName || '桌面';
}

function isTargetProcess(processName: string): boolean {
  const lower = processName.toLowerCase();
  return TARGET_PROCESS_PATTERNS.some((p) => lower === p || lower.includes(p));
}

// Persistent Win32 bridge client
interface BridgeRect {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface ForegroundRes {
  ok: boolean;
  hwnd: number;
  pid: number;
  processName: string;
  title: string;
  minimized: boolean;
  rect: BridgeRect;
}
interface RectRes {
  ok: boolean;
  valid: boolean;
  visible: boolean;
  minimized: boolean;
  rect: BridgeRect;
}
interface CaptureFgRes extends ForegroundRes {
  copied: boolean;
  usedSelectAll: boolean;
}

class Win32BridgeClient {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private buffer = '';
  private waiters: Array<{
    resolve: (val: unknown) => void;
    reject: (err: Error) => void;
    timer: NodeJS.Timeout;
  }> = [];

  start(exePath: string): void {
    if (this.proc) return;
    if (!fs.existsSync(exePath)) {
      console.error('[prompt-lens-desktop] win32-bridge.exe not found:', exePath);
      return;
    }
    const child = spawn(exePath, [], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.proc = child;

    child.stdout.on('data', (chunk) => {
      this.buffer += chunk.toString('utf8');
      let idx;
      while ((idx = this.buffer.indexOf('\n')) !== -1) {
        const line = this.buffer.slice(0, idx).trim();
        this.buffer = this.buffer.slice(idx + 1);
        if (!line) continue;
        const w = this.waiters.shift();
        if (!w) continue;
        clearTimeout(w.timer);
        try {
          w.resolve(JSON.parse(line));
        } catch (err) {
          w.reject(err instanceof Error ? err : new Error(String(err)));
        }
      }
    });

    child.on('exit', () => {
      this.proc = null;
      while (this.waiters.length > 0) {
        const w = this.waiters.shift()!;
        clearTimeout(w.timer);
        w.reject(new Error('bridge exited'));
      }
    });
  }

  request<T>(payload: Record<string, unknown>, timeoutMs = 2500): Promise<T> {
    if (!this.proc) {
      return Promise.reject(new Error('bridge not running'));
    }
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        const i = this.waiters.findIndex((w) => w.timer === timer);
        if (i !== -1) this.waiters.splice(i, 1);
        reject(new Error('bridge timeout'));
      }, timeoutMs);
      this.waiters.push({ resolve: resolve as (v: unknown) => void, reject, timer });
      try {
        this.proc!.stdin.write(JSON.stringify(payload) + '\n');
      } catch (err) {
        clearTimeout(timer);
        const i = this.waiters.findIndex((w) => w.timer === timer);
        if (i !== -1) this.waiters.splice(i, 1);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  stop(): void {
    if (!this.proc) return;
    try {
      this.proc.stdin.write('{"cmd":"quit"}\n');
    } catch {
      // ignore
    }
    const p = this.proc;
    this.proc = null;
    setTimeout(() => {
      try {
        p.kill();
      } catch {
        // ignore
      }
    }, 150);
  }
}

// Single-instance lock
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let prefs: CompanionPrefs = loadPrefs();
const bridge = new Win32BridgeClient();
let pollTimer: NodeJS.Timeout | null = null;
let isPolling = false;

let isExpanded = false;
let isPillVisible = true;
let lastExpandedAt = 0;
let isPastingBack = false;
let lastTargetHwnd = 0;
let lastTargetAppName = 'Antigravity';
let lastTargetTitle = '';
let lastBoundsKey = '';

function normalizeWindowTitle(raw: string): string {
  return (raw || '').replace(/\s+/g, ' ').trim();
}

function handleAgentContextCheck(hwnd: number, processName: string, rawTitle: string): void {
  const niceName = formatAppDisplayName(processName);
  const normTitle = normalizeWindowTitle(rawTitle);

  let switchReason: 'window' | 'conversation' | null = null;
  if (lastTargetHwnd > 0) {
    if (hwnd !== lastTargetHwnd) {
      switchReason = 'window';
    } else if (normTitle.length > 0 && lastTargetTitle.length > 0 && normTitle !== lastTargetTitle) {
      switchReason = 'conversation';
    }
  }

  lastTargetHwnd = hwnd;
  if (niceName !== lastTargetAppName) {
    lastTargetAppName = niceName;
    sendToRenderer('companion:target-app', { name: niceName, hwnd });
  }
  if (normTitle.length > 0) {
    lastTargetTitle = normTitle;
  }

  if (switchReason && prefs.autoClearOnSwitch) {
    sendToRenderer('companion:context-switched', {
      reason: switchReason,
      targetApp: niceName,
      title: normTitle,
    });
  }
}

function enrichWithCache(result: ExpandResult): ExpandResult {
  const segments = result.segments.map((seg) => {
    if (seg.type !== 'term') return seg;
    if (seg.optionsStatus === 'ready' && seg.options.length >= 4) {
      setCachedTermOptions(result.detectedDomain, seg.value, seg.options);
      return seg;
    }
    const cached = getCachedTermOptions(result.detectedDomain, seg.value);
    if (cached && cached.length > 0) {
      return { ...seg, options: cached, optionsStatus: 'ready' as const };
    }
    return seg;
  });
  return { ...result, segments };
}

async function runExpand(prompt: string, requestedDomain: DomainMode): Promise<ExpandResult> {
  const { config } = loadSettings();
  const effectiveMode = getEffectiveMode(config);
  if (effectiveMode === 'live') {
    if (!config.apiKey?.trim()) {
      return enrichWithCache({
        ...expandPromptDemo(prompt, requestedDomain),
        warning: '已选择 Live 模式但尚未配置 API Key，已临时回退到离线 Demo 引擎。',
      });
    }
    try {
      return enrichWithCache(await expandPromptWithLLM(config, prompt, requestedDomain));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return enrichWithCache({
        ...expandPromptDemo(prompt, requestedDomain),
        warning: `Live API 调用失败（${msg}），已自动回退到离线 Demo 引擎。`,
      });
    }
  }
  return enrichWithCache(expandPromptDemo(prompt, requestedDomain));
}

function sendToRenderer(channel: string, payload: unknown): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send(channel, payload);
}

function computeAnchoredBounds(targetDipRect: BridgeRect): { x: number; y: number; width: number; height: number } {
  const display = screen.getDisplayMatching(targetDipRect);
  const wa = display.workArea;

  // Dock cleanly at the bottom-right corner right beside the native input box.
  let x = Math.round(targetDipRect.x + targetDipRect.width - WIN_W - 14 + prefs.offsetX);
  let y = Math.round(targetDipRect.y + targetDipRect.height - WIN_H - 22 + prefs.offsetY);

  // Keep the bottom-right capsule safely inside the visible work area.
  const minX = wa.x - (WIN_W - 220);
  const maxX = wa.x + wa.width - WIN_W + 6;
  const minY = wa.y - (WIN_H - 120);
  const maxY = wa.y + wa.height - WIN_H + 4;

  x = Math.max(minX, Math.min(maxX, x));
  y = Math.max(minY, Math.min(maxY, y));

  return { x, y, width: WIN_W, height: WIN_H };
}

function applyBounds(bounds: { x: number; y: number; width: number; height: number }): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const current = mainWindow.getBounds();
  if (Math.abs(current.x - bounds.x) < 2 && Math.abs(current.y - bounds.y) < 2) {
    return;
  }
  const key = `${bounds.x},${bounds.y}`;
  if (key === lastBoundsKey) return;
  lastBoundsKey = key;
  mainWindow.setBounds(bounds, false);
}

function setVisibilityState(visible: boolean): void {
  if (isPillVisible === visible) return;
  isPillVisible = visible;
  sendToRenderer('companion:visibility', { visible });
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (visible) {
      mainWindow.showInactive();
      mainWindow.setAlwaysOnTop(true, 'screen-saver');
    } else {
      mainWindow.setIgnoreMouseEvents(true, { forward: true });
    }
  }
}

async function positionForDisplayFallback(): Promise<void> {
  const cursor = screen.getCursorScreenPoint();
  const disp = screen.getDisplayNearestPoint(cursor);
  const wa = disp.workArea;
  applyBounds(computeAnchoredBounds(wa));
}

async function pollForegroundWindow(): Promise<void> {
  if (isPolling || !mainWindow || mainWindow.isDestroyed()) return;
  isPolling = true;
  try {
    const fg = await bridge.request<ForegroundRes>({ cmd: 'foreground' }, 1500);
    const isSelf = fg.pid === process.pid;

    if (fg.hwnd > 0 && !isSelf && isTargetProcess(fg.processName)) {
      handleAgentContextCheck(fg.hwnd, fg.processName, fg.title);
      if (!fg.minimized && fg.rect.width > 160 && fg.rect.height > 120) {
        const dipRect = screen.screenToDipRect(null, fg.rect);
        applyBounds(computeAnchoredBounds(dipRect));
      }
      setVisibilityState(true);
      return;
    }

    // While expanded or interacting with ourselves, stay anchored to lastTargetHwnd
    if (isSelf || isExpanded) {
      if (lastTargetHwnd > 0) {
        const r = await bridge.request<RectRes>({ cmd: 'rect', hwnd: lastTargetHwnd }, 1200);
        if (r.valid && r.visible && !r.minimized && r.rect.width > 160) {
          const dipRect = screen.screenToDipRect(null, r.rect);
          applyBounds(computeAnchoredBounds(dipRect));
        }
      }
      setVisibilityState(true);
      return;
    }

    if (prefs.dockMode === 'always') {
      await positionForDisplayFallback();
      setVisibilityState(true);
    } else {
      // Smart mode: hide smoothly when another non-target app is active
      setVisibilityState(false);
    }
  } catch {
    // Ignore transient bridge errors
  } finally {
    isPolling = false;
  }
}

function setExpandedState(
  nextExpanded: boolean,
  focus = true,
  restoreTargetFocus = true,
): void {
  isExpanded = nextExpanded;
  if (!mainWindow || mainWindow.isDestroyed()) return;

  if (nextExpanded) {
    lastExpandedAt = Date.now();
    setVisibilityState(true);
    mainWindow.setFocusable(true);
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
    if (focus) {
      mainWindow.show();
      mainWindow.focus();
    }
  } else {
    mainWindow.setFocusable(false);
    mainWindow.setIgnoreMouseEvents(true, { forward: true });
    if (restoreTargetFocus && lastTargetHwnd > 0) {
      bridge.request({ cmd: 'focus', hwnd: lastTargetHwnd }).catch(() => {});
    }
  }
  sendToRenderer('companion:expanded', { expanded: nextExpanded });
}

async function handleCaptureDraftHotkey(): Promise<void> {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  // Toggle closed cleanly when already expanded
  if (isExpanded) {
    setExpandedState(false, false);
    return;
  }

  const prevClipboardPromise = clipboard.readText();
  let capturedText = '';
  let usedSelectAll = false;
  let targetAppName = lastTargetAppName;

  try {
    const cap = await bridge.request<CaptureFgRes>(
      { cmd: 'capture-fg', selectAllIfEmpty: true, excludePid: process.pid },
      1200,
    );
    if (cap.hwnd > 0 && cap.pid !== process.pid) {
      targetAppName = formatAppDisplayName(cap.processName);
      if (isTargetProcess(cap.processName)) {
        handleAgentContextCheck(cap.hwnd, cap.processName, cap.title);
      } else {
        lastTargetHwnd = cap.hwnd;
        if (targetAppName !== lastTargetAppName) {
          lastTargetAppName = targetAppName;
          sendToRenderer('companion:target-app', { name: targetAppName, hwnd: cap.hwnd });
        }
      }
      if (!cap.minimized && cap.rect.width > 160) {
        applyBounds(computeAnchoredBounds(screen.screenToDipRect(null, cap.rect)));
      }
    }
    if (cap.copied) {
      capturedText = (await clipboard.readText()).trim();
      usedSelectAll = cap.usedSelectAll;
      // Restore previous clipboard asynchronously so it never slows opening
      void prevClipboardPromise.then((prev) => {
        setTimeout(() => {
          clipboard.writeText(prev);
        }, 90);
      });
    }
  } catch {
    // ignore
  }

  setExpandedState(true, true);
  sendToRenderer('companion:captured-draft', {
    text: capturedText,
    usedSelectAll,
    targetApp: targetAppName,
  });
}

function createTrayIcon(): Electron.NativeImage {
  const svgPath = path.resolve(__dirname, '..', 'plugin', 'assets', 'logo.svg');
  // Use a clean 32x32 PNG built via SVG data URL if available; Electron's nativeImage supports PNG best.
  try {
    if (fs.existsSync(svgPath)) {
      const svg = fs.readFileSync(svgPath, 'utf8');
      const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
      const img = nativeImage.createFromDataURL(dataUrl);
      if (!img.isEmpty()) return img.resize({ width: 18, height: 18 });
    }
  } catch {
    // fallback below
  }
  return nativeImage.createEmpty();
}

function rebuildTrayMenu(): void {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    {
      label: '展开 / 收起工作台  (Alt+P)',
      click: () => setExpandedState(!isExpanded, true),
    },
    {
      label: '捕获当前输入框草稿  (Alt+E)',
      click: () => void handleCaptureDraftHotkey(),
    },
    { type: 'separator' },
    {
      label: '智能伴随（Antigravity / Codex / ChatGPT）',
      type: 'radio',
      checked: prefs.dockMode === 'smart',
      click: () => {
        prefs = { ...prefs, dockMode: 'smart' };
        savePrefs(prefs);
        sendToRenderer('companion:prefs', prefs);
        rebuildTrayMenu();
      },
    },
    {
      label: '始终悬浮（任意窗口）',
      type: 'radio',
      checked: prefs.dockMode === 'always',
      click: () => {
        prefs = { ...prefs, dockMode: 'always' };
        savePrefs(prefs);
        sendToRenderer('companion:prefs', prefs);
        setVisibilityState(true);
        rebuildTrayMenu();
      },
    },
    {
      label: '切换会话 / 窗口时自动清空',
      type: 'checkbox',
      checked: prefs.autoClearOnSwitch,
      click: () => {
        prefs = { ...prefs, autoClearOnSwitch: !prefs.autoClearOnSwitch };
        savePrefs(prefs);
        sendToRenderer('companion:prefs', prefs);
        rebuildTrayMenu();
      },
    },
    {
      label: '重置悬浮位置到右下角',
      click: () => {
        prefs = { ...prefs, offsetX: 0, offsetY: 0 };
        savePrefs(prefs);
        lastBoundsKey = '';
        sendToRenderer('companion:prefs', prefs);
        void pollForegroundWindow();
      },
    },
    { type: 'separator' },
    {
      label: '退出 语镜 · Prompt Lens',
      click: () => app.quit(),
    },
  ]);
  tray.setContextMenu(menu);
}

function registerIpcHandlers(): void {
  ipcMain.handle('pl:init', () => {
    const { config, envSource } = loadSettings();
    return {
      settingsSummary: toMaskedSettings(config, envSource),
      presets: PRESET_EXAMPLES,
      prefs,
      targetApp: lastTargetAppName,
    };
  });

  ipcMain.handle('pl:expand', async (_e, args: { prompt: string; domain?: DomainMode }) => {
    return runExpand(args.prompt, args.domain ?? 'auto');
  });

  ipcMain.handle(
    'pl:fetch-options',
    async (
      _e,
      args: {
        term: string;
        domain: DetectedDomain;
        category?: TermCategory;
        categoryLabel?: string;
        promptContext?: string;
        forceRefresh?: boolean;
      },
    ) => {
      const term = args.term.trim();
      const domain = args.domain;
      if (!args.forceRefresh) {
        const cached = getCachedTermOptions(domain, term);
        if (cached && cached.length > 0) {
          return { term, domain, options: cached, cached: true, engineMode: 'demo' as const };
        }
      }
      const { config } = loadSettings();
      if (getEffectiveMode(config) === 'live' && config.apiKey?.trim()) {
        try {
          const options = await fetchTermOptionsWithLLM(config, {
            term,
            categoryLabel: args.categoryLabel ?? '术语',
            domain,
            promptContext: args.promptContext ?? term,
          });
          setCachedTermOptions(domain, term, options);
          return { term, domain, options, cached: false, engineMode: 'live' as const };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          const fallback = fetchTermOptionsDemo(term, domain, args.category);
          return {
            term,
            domain,
            options: fallback,
            cached: false,
            engineMode: 'demo' as const,
            warning: `Live 备选词拉取失败（${msg}），已使用内置词库。`,
          };
        }
      }
      const options = fetchTermOptionsDemo(term, domain, args.category);
      setCachedTermOptions(domain, term, options);
      return { term, domain, options, cached: false, engineMode: 'demo' as const };
    },
  );

  ipcMain.handle('pl:polish', async (_e, args: { segments: PromptSegment[] }) => {
    const { config } = loadSettings();
    if (getEffectiveMode(config) === 'live' && config.apiKey?.trim()) {
      try {
        return await polishPromptWithLLM(config, args.segments);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          ...polishPromptDemo(args.segments),
          warning: `Live 润色失败（${msg}），已使用本地轻度衔接整理。`,
        };
      }
    }
    return polishPromptDemo(args.segments);
  });

  ipcMain.handle('pl:get-settings', () => {
    const { config, envSource } = loadSettings();
    return toMaskedSettings(config, envSource);
  });

  ipcMain.handle(
    'pl:save-settings',
    (
      _e,
      args: {
        mode?: 'auto' | 'demo' | 'live';
        polishMode?: PolishMode;
        provider?: 'openai-compatible' | 'gemini';
        baseUrl?: string;
        model?: string;
        apiKey?: string;
        clearApiKey?: boolean;
      },
    ) => saveSettings(args),
  );

  ipcMain.handle(
    'pl:test-connection',
    async (
      _e,
      args: {
        provider?: 'openai-compatible' | 'gemini';
        baseUrl?: string;
        model?: string;
        apiKey?: string;
      },
    ) => {
      const { config: stored } = loadSettings();
      return testConnectionWithLLM({
        mode: 'live',
        polishMode: stored.polishMode,
        provider: args.provider ?? stored.provider,
        baseUrl: args.baseUrl?.trim() || stored.baseUrl,
        model: args.model?.trim() || stored.model,
        apiKey: args.apiKey?.trim() || stored.apiKey,
      });
    },
  );

  // Companion window controls
  ipcMain.on('companion:set-ignore-mouse', (_e, ignore: boolean) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.setIgnoreMouseEvents(Boolean(ignore), { forward: true });
  });

  ipcMain.on('companion:set-expanded', (_e, expanded: boolean) => {
    setExpandedState(Boolean(expanded), Boolean(expanded));
  });

  ipcMain.on('companion:nudge-offset', (_e, delta: { dx: number; dy: number }) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    prefs = {
      ...prefs,
      offsetX: Math.round(prefs.offsetX + (delta.dx || 0)),
      offsetY: Math.round(prefs.offsetY + (delta.dy || 0)),
    };
    const b = mainWindow.getBounds();
    const nx = Math.round(b.x + (delta.dx || 0));
    const ny = Math.round(b.y + (delta.dy || 0));
    lastBoundsKey = `${nx},${ny}`;
    mainWindow.setBounds({ x: nx, y: ny, width: WIN_W, height: WIN_H }, false);
  });

  ipcMain.on('companion:save-offset', () => {
    savePrefs(prefs);
  });

  ipcMain.handle('companion:reset-offset', async () => {
    prefs = { ...prefs, offsetX: 0, offsetY: 0 };
    savePrefs(prefs);
    lastBoundsKey = '';
    await pollForegroundWindow();
    return prefs;
  });

  ipcMain.handle('companion:set-dock-mode', async (_e, mode: DockMode) => {
    prefs = { ...prefs, dockMode: mode === 'always' ? 'always' : 'smart' };
    savePrefs(prefs);
    rebuildTrayMenu();
    if (prefs.dockMode === 'always') setVisibilityState(true);
    else await pollForegroundWindow();
    return prefs;
  });

  ipcMain.handle('companion:copy', (_e, text: string) => {
    clipboard.writeText(text);
    return true;
  });

  ipcMain.handle(
    'companion:paste-back',
    async (_e, args: { text: string; replaceAll?: boolean }) => {
      const prevClipboard = await clipboard.readText();
      clipboard.writeText(args.text);
      isPastingBack = true;
      setExpandedState(false, false, false);

      try {
        await bridge.request(
          { cmd: 'paste', hwnd: lastTargetHwnd, selectAll: Boolean(args.replaceAll) },
          2000,
        );
      } catch {
        // leave text in clipboard as fallback
        return { ok: false, error: '自动粘贴失败，精修后的提示词已保留在剪贴板，按 Ctrl+V 即可粘贴。' };
      } finally {
        isPastingBack = false;
      }

      // Restore previous clipboard after paste finishes
      setTimeout(() => {
        clipboard.writeText(prevClipboard);
      }, 650);
      return { ok: true };
    },
  );
}

function createWindow(): void {
  const disp = screen.getPrimaryDisplay().workArea;
  const initBounds = computeAnchoredBounds(disp);

  mainWindow = new BrowserWindow({
    width: WIN_W,
    height: WIN_H,
    x: initBounds.x,
    y: initBounds.y,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    focusable: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  mainWindow.setIgnoreMouseEvents(true, { forward: true });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.showInactive();
  });

  // Auto-collapse smoothly when the user clicks outside the expanded workbench
  mainWindow.on('blur', () => {
    if (isExpanded && !isPastingBack && Date.now() - lastExpandedAt > 180) {
      setExpandedState(false, false, false);
    }
  });

  const htmlFile = path.join(__dirname, 'companion.html');
  void mainWindow.loadFile(htmlFile);
}

app.whenReady().then(() => {
  if (!gotLock) return;

  const bridgeExe = path.join(__dirname, 'win32-bridge.exe');
  bridge.start(bridgeExe);

  registerIpcHandlers();
  createWindow();

  tray = new Tray(createTrayIcon());
  tray.setToolTip('语镜 · Prompt Lens 桌面伴随端 (Alt+P 展开 / Alt+E 捕获草稿)');
  tray.on('click', () => setExpandedState(!isExpanded, true));
  rebuildTrayMenu();

  // Global hotkeys
  globalShortcut.register('Alt+P', () => {
    setExpandedState(!isExpanded, true);
  });
  globalShortcut.register('Alt+E', () => {
    void handleCaptureDraftHotkey();
  });

  // Start smart window docking loop
  void pollForegroundWindow();
  pollTimer = setInterval(() => {
    void pollForegroundWindow();
  }, 140);
});

app.on('second-instance', () => {
  setExpandedState(true, true);
});

app.on('before-quit', () => {
  if (pollTimer) clearInterval(pollTimer);
  globalShortcut.unregisterAll();
  bridge.stop();
});

app.on('window-all-closed', () => {
  // Keep alive in system tray
});
