import { DEFAULT_BRIEFING_FOCUS, SYSTEM_BRIEFING_LANGUAGE } from './explainer';
import {
  AGENT_KINDS,
  AGENT_LABELS,
  CLAUDE_MODELS,
  DEFAULT_EFFORT,
  type AgentKind,
  type Settings,
} from './model';

export const DEFAULT_REMOTE_PORT = 7420;
export const MIN_REMOTE_PORT = 1024;
export const MAX_REMOTE_PORT = 65535;

export interface SettingOption<T> {
  value: T;
  label: string;
}

export interface SettingDefinition<T> {
  default: T | ((home: string) => T);
  options?: readonly SettingOption<T>[];
  valid?: (value: unknown) => boolean;
}

type SettingDefinitions = {
  [K in keyof Settings]: SettingDefinition<Settings[K]>;
};

const isString = (value: unknown) => typeof value === 'string';
const isNullOrString = (value: unknown) => value === null || isString(value);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isStringList = (value: unknown) =>
  Array.isArray(value) && value.every(isString);

function isModelSetting(value: unknown) {
  if (value === null) return true;
  return (
    isRecord(value) &&
    AGENT_KINDS.includes(value.agent as AgentKind) &&
    isString(value.model) &&
    isString(value.effort)
  );
}

function isSnippetList(value: unknown) {
  return (
    Array.isArray(value) &&
    value.every(
      (snippet) =>
        isRecord(snippet) && isString(snippet.name) && isString(snippet.text),
    )
  );
}

function isRemotePort(value: unknown) {
  return (
    Number.isInteger(value) &&
    (value as number) >= MIN_REMOTE_PORT &&
    (value as number) <= MAX_REMOTE_PORT
  );
}

export const SETTING_DEFINITIONS = {
  theme: {
    default: 'system',
    options: [
      { value: 'system', label: 'System' },
      { value: 'light', label: 'Light' },
      { value: 'dark', label: 'Dark' },
    ],
  },
  darkTheme: {
    default: 'korev',
    options: [
      { value: 'korev', label: 'Korev' },
      { value: 'graphite', label: 'Graphite' },
      { value: 'midnight', label: 'Midnight' },
      { value: 'warm', label: 'Warm' },
    ],
  },
  lightTheme: {
    default: 'korev',
    options: [
      { value: 'korev', label: 'Korev' },
      { value: 'neutral', label: 'Neutral' },
      { value: 'warm', label: 'Warm' },
    ],
  },
  accentColor: { default: '' },
  defaultAgent: {
    default: 'claude',
    options: AGENT_KINDS.map((agent) => ({
      value: agent,
      label: AGENT_LABELS[agent],
    })),
  },
  defaultModels: {
    default: {
      claude: CLAUDE_MODELS[0].id,
      codex: '',
      opencode: '',
      antigravity: '',
    },
  },
  branchPrefix: { default: '' },
  workspacesRoot: { default: (home) => `${home}/korev/workspaces` },
  defaultEffort: { default: DEFAULT_EFFORT },
  defaultPlanMode: { default: false },
  reviewModel: { default: null, valid: isModelSetting },
  explainModel: { default: null, valid: isModelSetting },
  briefingFocus: { default: DEFAULT_BRIEFING_FOCUS },
  briefingLanguage: { default: SYSTEM_BRIEFING_LANGUAGE },
  autoRenameBranches: { default: true },
  queueWhileRunning: { default: true },
  deleteBranchOnArchive: { default: false },
  archiveOnMerge: { default: false },
  archiveReviews: { default: false },
  explainReviews: { default: false },
  reReviews: {
    default: 'off',
    options: [
      { value: 'off', label: 'Off' },
      { value: 'check', label: 'Re-check and tell me' },
      { value: 'approve', label: 'Re-check and approve' },
    ],
  },
  keepPrsReady: { default: false },
  createPrWith: {
    default: 'korev',
    options: [
      { value: 'korev', label: 'Korev' },
      { value: 'claude-ship', label: 'Claude Ship' },
    ],
  },
  prCheckSeconds: {
    default: 30,
    options: [
      { value: 30, label: 'Every 30 seconds' },
      { value: 60, label: 'Every minute' },
      { value: 120, label: 'Every 2 minutes' },
      { value: 300, label: 'Every 5 minutes' },
    ],
  },
  reviewReplies: {
    default: 'reply',
    options: [
      { value: 'reply', label: 'Reply on each thread' },
      { value: 'reply-and-resolve', label: 'Reply and resolve' },
      { value: 'none', label: "Don't post anything" },
      { value: 'custom', label: 'Custom' },
    ],
  },
  reviewReplyInstructions: { default: '' },
  toolApprovals: { default: false },
  askFollowsToolApprovals: { default: false },
  orchestration: { default: true },
  loadout: { default: [], valid: isStringList },
  snippets: { default: [], valid: isSnippetList },
  editor: { default: 'cursor' },
  notifications: { default: true },
  notificationSound: { default: true },
  notificationSoundFile: { default: '' },
  keepAwake: { default: true },
  keepRunningInBackground: { default: true },
  signAgentCommits: { default: false },
  remoteAccess: { default: false },
  remotePort: { default: DEFAULT_REMOTE_PORT, valid: isRemotePort },
  phoneNotificationsUrl: { default: '' },
  dictationLanguage: {
    default: 'auto',
    options: [
      { value: 'auto', label: 'Detect' },
      { value: 'pt', label: 'Português' },
      { value: 'en', label: 'English' },
    ],
  },
  windowBounds: {
    default: null,
    valid: (value) => value === null || isRecord(value),
  },
  lastSeenVersion: { default: null, valid: isNullOrString },
} satisfies SettingDefinitions;

type SettingKey = keyof Settings;

const SETTING_KEYS = Object.keys(SETTING_DEFINITIONS) as SettingKey[];

function definitionOf(key: SettingKey): SettingDefinition<unknown> {
  return SETTING_DEFINITIONS[key] as SettingDefinition<unknown>;
}

function defaultValue(key: SettingKey, home: string): unknown {
  const fallback = definitionOf(key).default;
  return structuredClone(
    typeof fallback === 'function' ? fallback(home) : fallback,
  );
}

function hasDefaultShape(value: unknown, fallback: unknown): boolean {
  if (isRecord(fallback)) return isRecord(value);
  return typeof value === typeof fallback;
}

export function isAllowedSetting(
  key: SettingKey,
  value: unknown,
  home: string,
): boolean {
  const { options, valid } = definitionOf(key);
  if (options) return options.some((option) => option.value === value);
  if (valid) return valid(value);
  return hasDefaultShape(value, defaultValue(key, home));
}

export function defaultSettings(home: string): Settings {
  return Object.fromEntries(
    SETTING_KEYS.map((key) => [key, defaultValue(key, home)]),
  ) as unknown as Settings;
}

export function allowedSettings(saved: unknown, home: string): Settings {
  const values = isRecord(saved) ? saved : {};
  return Object.fromEntries(
    SETTING_KEYS.map((key) => [
      key,
      isAllowedSetting(key, values[key], home)
        ? values[key]
        : defaultValue(key, home),
    ]),
  ) as unknown as Settings;
}
