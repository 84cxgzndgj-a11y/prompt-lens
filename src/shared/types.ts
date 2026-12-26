export type DomainMode = 'auto' | 'image' | 'code' | 'writing';

export type DetectedDomain = Exclude<DomainMode, 'auto'>;

export type TermCategory =
  | 'lighting'
  | 'material'
  | 'composition'
  | 'architecture'
  | 'engineering'
  | 'style'
  | 'concept';

export interface TermOption {
  label: string;
  brief: string;
}

export interface TextSegment {
  id: string;
  type: 'text';
  value: string;
}

export interface TermSegment {
  id: string;
  type: 'term';
  value: string;
  originalValue: string;
  category: TermCategory;
  categoryLabel: string;
  brief: string;
  options: TermOption[];
  optionsStatus: 'ready' | 'pending';
}

export type PromptSegment = TextSegment | TermSegment;

export interface PresetExample {
  id: string;
  label: string;
  domain: DetectedDomain;
  prompt: string;
}

export type EngineModeSetting = 'auto' | 'demo' | 'live';
export type PolishMode = 'auto' | 'manual' | 'off';
export type ProviderKind = 'openai-compatible' | 'gemini';

export interface ProviderConfig {
  mode: EngineModeSetting;
  polishMode: PolishMode;
  provider: ProviderKind;
  baseUrl: string;
  model: string;
  apiKey?: string;
}

export interface MaskedProviderConfig {
  mode: EngineModeSetting;
  polishMode: PolishMode;
  provider: ProviderKind;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  maskedApiKey: string;
  envSource?: string;
  effectiveMode: 'demo' | 'live';
}

export interface ExpandResult {
  requestId: string;
  detectedDomain: DetectedDomain;
  sourcePrompt: string;
  engineMode: 'demo' | 'live';
  warning?: string;
  segments: PromptSegment[];
}

export interface TermOptionsResult {
  term: string;
  domain: DetectedDomain;
  options: TermOption[];
  cached: boolean;
  engineMode: 'demo' | 'live';
  warning?: string;
}

export interface PolishResult {
  segments: PromptSegment[];
  engineMode: 'demo' | 'live';
  changed: boolean;
  summary?: string;
  warning?: string;
}

export interface OpenPromptLensPayload {
  settingsSummary: MaskedProviderConfig;
  presets: PresetExample[];
  initialExpansion?: ExpandResult;
}

export interface TestConnectionResult {
  ok: boolean;
  latencyMs: number;
  message: string;
}
