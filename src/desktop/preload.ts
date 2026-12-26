import { contextBridge, ipcRenderer } from 'electron';
import type {
  DetectedDomain,
  DomainMode,
  ExpandResult,
  MaskedProviderConfig,
  PolishMode,
  PolishResult,
  PresetExample,
  PromptSegment,
  TermCategory,
  TermOptionsResult,
  TestConnectionResult,
} from '../shared/types.js';

export type DockMode = 'smart' | 'always';

export interface CompanionPrefs {
  dockMode: DockMode;
  offsetX: number;
  offsetY: number;
  autoClearOnSwitch?: boolean;
}

export interface ContextSwitchedPayload {
  reason: 'window' | 'conversation';
  targetApp: string;
  title: string;
}

export interface CompanionInitPayload {
  settingsSummary: MaskedProviderConfig;
  presets: PresetExample[];
  prefs: CompanionPrefs;
  targetApp: string;
}

export interface CapturedDraftPayload {
  text: string;
  usedSelectAll: boolean;
  targetApp: string;
}

export interface PromptLensDesktopAPI {
  init: () => Promise<CompanionInitPayload>;
  expand: (args: { prompt: string; domain?: DomainMode }) => Promise<ExpandResult>;
  fetchOptions: (args: {
    term: string;
    domain: DetectedDomain;
    category?: TermCategory;
    categoryLabel?: string;
    promptContext?: string;
    forceRefresh?: boolean;
  }) => Promise<TermOptionsResult>;
  polish: (args: { segments: PromptSegment[] }) => Promise<PolishResult>;
  getSettings: () => Promise<MaskedProviderConfig>;
  saveSettings: (args: {
    mode?: 'auto' | 'demo' | 'live';
    polishMode?: PolishMode;
    provider?: 'openai-compatible' | 'gemini';
    baseUrl?: string;
    model?: string;
    apiKey?: string;
    clearApiKey?: boolean;
  }) => Promise<MaskedProviderConfig>;
  testConnection: (args: {
    provider?: 'openai-compatible' | 'gemini';
    baseUrl?: string;
    model?: string;
    apiKey?: string;
  }) => Promise<TestConnectionResult>;
  setIgnoreMouse: (ignore: boolean) => void;
  setExpanded: (expanded: boolean) => void;
  nudgeOffset: (dx: number, dy: number) => void;
  saveOffset: () => void;
  resetOffset: () => Promise<CompanionPrefs>;
  setDockMode: (mode: DockMode) => Promise<CompanionPrefs>;
  copyText: (text: string) => Promise<boolean>;
  pasteBack: (args: { text: string; replaceAll?: boolean }) => Promise<{ ok: boolean; error?: string }>;
  onVisibility: (cb: (data: { visible: boolean }) => void) => () => void;
  onExpanded: (cb: (data: { expanded: boolean }) => void) => () => void;
  onTargetApp: (cb: (data: { name: string; hwnd: number }) => void) => () => void;
  onContextSwitched: (cb: (data: ContextSwitchedPayload) => void) => () => void;
  onCapturedDraft: (cb: (data: CapturedDraftPayload) => void) => () => void;
  onPrefs: (cb: (prefs: CompanionPrefs) => void) => () => void;
}

function subscribe<T>(channel: string, cb: (data: T) => void): () => void {
  const listener = (_e: Electron.IpcRendererEvent, data: T) => cb(data);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const api: PromptLensDesktopAPI = {
  init: () => ipcRenderer.invoke('pl:init'),
  expand: (args) => ipcRenderer.invoke('pl:expand', args),
  fetchOptions: (args) => ipcRenderer.invoke('pl:fetch-options', args),
  polish: (args) => ipcRenderer.invoke('pl:polish', args),
  getSettings: () => ipcRenderer.invoke('pl:get-settings'),
  saveSettings: (args) => ipcRenderer.invoke('pl:save-settings', args),
  testConnection: (args) => ipcRenderer.invoke('pl:test-connection', args),
  setIgnoreMouse: (ignore) => ipcRenderer.send('companion:set-ignore-mouse', ignore),
  setExpanded: (expanded) => ipcRenderer.send('companion:set-expanded', expanded),
  nudgeOffset: (dx, dy) => ipcRenderer.send('companion:nudge-offset', { dx, dy }),
  saveOffset: () => ipcRenderer.send('companion:save-offset'),
  resetOffset: () => ipcRenderer.invoke('companion:reset-offset'),
  setDockMode: (mode) => ipcRenderer.invoke('companion:set-dock-mode', mode),
  copyText: (text) => ipcRenderer.invoke('companion:copy', text),
  pasteBack: (args) => ipcRenderer.invoke('companion:paste-back', args),
  onVisibility: (cb) => subscribe('companion:visibility', cb),
  onExpanded: (cb) => subscribe('companion:expanded', cb),
  onTargetApp: (cb) => subscribe('companion:target-app', cb),
  onContextSwitched: (cb) => subscribe('companion:context-switched', cb),
  onCapturedDraft: (cb) => subscribe('companion:captured-draft', cb),
  onPrefs: (cb) => subscribe('companion:prefs', cb),
};

contextBridge.exposeInMainWorld('promptLensDesktop', api);
