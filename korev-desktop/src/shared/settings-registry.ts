import { DEFAULT_BRIEFING_FOCUS, SYSTEM_BRIEFING_LANGUAGE } from './explainer';
import {
  AGENT_KINDS,
  AGENT_LABELS,
  CLAUDE_MODELS,
  DEFAULT_EFFORT,
  LOADOUT_SIZE,
  type AgentKind,
  type Settings,
} from './model';
import { ADD_AGENTS, DEFAULT_AUTO_TEAM, type AddAgents } from './teams';

export const DEFAULT_REMOTE_PORT = 7420;
export const MIN_REMOTE_PORT = 1024;
export const MAX_REMOTE_PORT = 65535;

export interface SettingOption<T> {
  value: T;
  label: string;
}

export type SettingControl = 'switch' | 'select' | 'text' | 'custom';

export interface SettingRow {
  label: string;
  description: string;
  control: SettingControl;
  placeholder?: string;
  mono?: boolean;
  nested?: boolean;
  shownWhen?: (settings: Settings) => boolean;
}

export interface SettingDefinition<T> {
  default: T | ((home: string) => T);
  options?: readonly SettingOption<T>[];
  valid?: (value: unknown) => boolean;
  row?: SettingRow;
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
    isString(value.effort) &&
    (value.claudeAccount === undefined || isNullOrString(value.claudeAccount))
  );
}

function isAutoTeam(value: unknown) {
  return (
    isRecord(value) &&
    ADD_AGENTS.includes(value.addAgents as AddAgents) &&
    Number.isInteger(value.agents) &&
    (value.agents as number) >= 0 &&
    (value.cost === null ||
      (Number.isFinite(value.cost) && (value.cost as number) > 0)) &&
    isModelSetting(value.builder)
  );
}

function isClaudeAccountList(value: unknown) {
  return (
    Array.isArray(value) &&
    value.every(
      (account) =>
        isRecord(account) && isString(account.id) && isString(account.name),
    )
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

export function isRemotePort(value: unknown) {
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
    row: {
      label: 'Mode',
      description:
        'Follow macOS, or always use light or dark. Toggle with ⌘⌥T.',
      control: 'select',
    },
  },
  darkTheme: {
    default: 'korev',
    options: [
      { value: 'korev', label: 'Korev' },
      { value: 'graphite', label: 'Graphite' },
      { value: 'midnight', label: 'Midnight' },
      { value: 'warm', label: 'Warm' },
    ],
    row: {
      label: 'Dark theme',
      description: 'The colors Korev uses in dark mode.',
      control: 'custom',
    },
  },
  lightTheme: {
    default: 'korev',
    options: [
      { value: 'korev', label: 'Korev' },
      { value: 'neutral', label: 'Neutral' },
      { value: 'warm', label: 'Warm' },
    ],
    row: {
      label: 'Light theme',
      description: 'The colors Korev uses in light mode.',
      control: 'custom',
    },
  },
  accentColor: {
    default: '',
    row: {
      label: 'Accent color',
      description:
        "Marks the selected item, the primary button and unread dots. Theme default uses the theme's own color.",
      control: 'custom',
    },
  },
  defaultAgent: {
    default: 'claude',
    options: AGENT_KINDS.map((agent) => ({
      value: agent,
      label: AGENT_LABELS[agent],
    })),
    row: {
      label: 'Default agent',
      description: 'Used for new workspaces and ⌘T.',
      control: 'custom',
    },
  },
  defaultModels: {
    default: {
      claude: CLAUDE_MODELS[0].id,
      codex: '',
      opencode: '',
      antigravity: '',
    },
  },
  claudeAccounts: { default: [], valid: isClaudeAccountList },
  claudeAccount: {
    default: null,
    valid: isNullOrString,
    row: {
      label: 'Claude account',
      description:
        'The Claude subscription that Claude chats use. Switch it when one account runs out of usage.',
      control: 'custom',
    },
  },
  branchPrefix: {
    default: '',
    row: {
      label: 'Branch prefix',
      description:
        'New branches are named prefix/task-name. Leave empty to use your GitHub username. A repository can override this in .korev/settings.toml.',
      control: 'text',
      placeholder: 'GitHub username',
      mono: true,
    },
  },
  workspacesRoot: {
    default: (home) => `${home}/korev/workspaces`,
    row: {
      label: 'Workspaces location',
      description:
        'New workspaces are created at <location>/<repo>/<task-name>.',
      control: 'text',
      mono: true,
    },
  },
  defaultEffort: { default: DEFAULT_EFFORT },
  defaultTeam: { default: null, valid: isNullOrString },
  autoTeam: { default: DEFAULT_AUTO_TEAM, valid: isAutoTeam },
  defaultPlanMode: {
    default: false,
    row: {
      label: 'Start chats in plan mode',
      description:
        'The agent plans before it edits. Toggle per message with ⇧Tab.',
      control: 'switch',
    },
  },
  reviewModel: {
    default: null,
    valid: isModelSetting,
    row: {
      label: 'Review model',
      description:
        'Runs the Review button. Same as chats uses the default agent and its model.',
      control: 'custom',
    },
  },
  explainModel: {
    default: null,
    valid: isModelSetting,
    row: {
      label: 'Explain model',
      description:
        'Writes explanations of pull requests and changes. Same as chats uses the default agent and its model.',
      control: 'custom',
    },
  },
  briefingFocus: {
    default: DEFAULT_BRIEFING_FOCUS,
    row: {
      label: 'Audio briefing focus',
      description:
        'What the spoken briefing of an explanation reviews, in this order. Separate areas with commas.',
      control: 'text',
      placeholder: DEFAULT_BRIEFING_FOCUS,
    },
  },
  briefingLanguage: {
    default: SYSTEM_BRIEFING_LANGUAGE,
    row: {
      label: 'Audio briefing language',
      description: 'The language the briefing is written and read in.',
      control: 'custom',
    },
  },
  autoRenameBranches: {
    default: true,
    row: {
      label: 'Name workspaces from the task',
      description:
        'Let Claude Haiku name each workspace, branch and chat tab from its task. When off, the first words of the task are used.',
      control: 'switch',
    },
  },
  queueWhileRunning: {
    default: true,
    row: {
      label: 'Queue messages while the agent works',
      description:
        'A message you send while Claude Code works waits until it finishes. Click its arrow above the message box to steer the agent with it. When off, the message steers the agent at once. Other agents always queue.',
      control: 'switch',
    },
  },
  chatActivity: {
    default: 'collapsed',
    options: [
      { value: 'collapsed', label: 'Collapsed' },
      { value: 'hidden', label: 'Hidden' },
    ],
    row: {
      label: 'Agent activity',
      description:
        "Collapsed folds each run of tool calls, thinking and todos into one line. Click the line to see them. Hidden shows only the messages, permission requests and the turn's result.",
      control: 'select',
    },
  },
  deleteBranchOnArchive: {
    default: false,
    row: {
      label: 'Delete branch on archive',
      description:
        'Remove the local branch when a workspace is archived and its work is merged. A repository can override this in .korev/settings.toml.',
      control: 'switch',
    },
  },
  archiveOnMerge: {
    default: false,
    row: {
      label: 'Archive on merge',
      description:
        'Archive a workspace when its pull request is merged. A repository can override this in .korev/settings.toml.',
      control: 'switch',
    },
  },
  archiveReviews: {
    default: false,
    row: {
      label: 'Archive reviews when done',
      description:
        'Archive a review chat from the pull request inbox once you approve the pull request, or when it is merged or closed. You can restore it from History.',
      control: 'switch',
    },
  },
  explainReviews: {
    default: false,
    row: {
      label: 'Explain pull requests I review',
      description:
        'When you start a review from the pull request inbox, the phone or korev review start, Korev also opens an explainer chat that walks through the pull request. You can also press Explain in any review chat.',
      control: 'switch',
    },
  },
  reReviews: {
    default: 'off',
    options: [
      { value: 'off', label: 'Off' },
      { value: 'check', label: 'Re-check and tell me' },
      { value: 'approve', label: 'Re-check and approve' },
    ],
    row: {
      label: 'Re-check reviews',
      description:
        'When the author of a pull request you reviewed asks for your review again, or resolves or answers every comment you left, Korev sends the new changes to the review chat. The agent checks whether each of its findings was fixed. With Re-check and approve, Korev approves the pull request when every finding is fixed.',
      control: 'select',
    },
  },
  keepPrsReady: {
    default: false,
    row: {
      label: 'Keep PRs ready',
      description:
        "When a workspace's pull request has merge conflicts, a failing required check or a review comment nobody has answered, Korev asks the workspace's agent to fix it and push. Each problem is sent once. Turn it off for one workspace from its menu.",
      control: 'switch',
    },
  },
  createPrWith: {
    default: 'korev',
    options: [
      { value: 'korev', label: 'Korev' },
      { value: 'claude-ship', label: 'Claude Ship' },
    ],
    row: {
      label: 'Create PRs with',
      description:
        "Korev asks the workspace's chat to commit, push and open the pull request. Claude Ship opens Claude Code in a terminal with /ship typed. Press Enter and Claude commits, pushes, opens the pull request, reviews it and then fixes its checks and review comments while the terminal stays open. Keep PRs ready waits until you close that terminal. Needs Claude Code 2.1.330 or later. The phone always uses Korev.",
      control: 'select',
    },
  },
  prCheckSeconds: {
    default: 30,
    options: [
      { value: 30, label: 'Every 30 seconds' },
      { value: 60, label: 'Every minute' },
      { value: 120, label: 'Every 2 minutes' },
      { value: 300, label: 'Every 5 minutes' },
    ],
    row: {
      label: 'Check pull requests',
      description:
        'How often Korev asks GitHub about the pull request of a workspace whose agent is working. Other workspaces are checked 4 times less often. Check less often if GitHub limits your requests.',
      control: 'select',
    },
  },
  maxUnattended: {
    default: 3,
    options: [1, 2, 3, 5, 10].map((value) => ({
      value,
      label: String(value),
    })),
    row: {
      label: 'Unattended workspaces at once',
      description:
        'How many unattended workspaces run at the same time. Korev keeps the other unattended tasks in a queue and starts the next one when a workspace opens its pull request, stops, or is archived.',
      control: 'select',
    },
  },
  reviewReplies: {
    default: 'reply',
    options: [
      { value: 'reply', label: 'Reply on each thread' },
      { value: 'reply-and-resolve', label: 'Reply and resolve' },
      { value: 'none', label: "Don't post anything" },
      { value: 'custom', label: 'Custom' },
    ],
    row: {
      label: 'Answering reviewers',
      description:
        'What the agent does on GitHub after it handles a review comment. It posts as you.',
      control: 'select',
      nested: true,
      shownWhen: (settings) => settings.keepPrsReady,
    },
  },
  reviewReplyInstructions: {
    default: '',
    row: {
      label: 'Custom instruction',
      description: 'Tells the agent how to answer reviewers.',
      control: 'text',
      placeholder: 'Reply only when it needs an explanation, otherwise resolve',
      nested: true,
      shownWhen: (settings) =>
        settings.keepPrsReady && settings.reviewReplies === 'custom',
    },
  },
  toolApprovals: {
    default: false,
    row: {
      label: 'Ask before tool calls',
      description:
        'Claude Code asks you to allow each edit and command. Plan approvals and questions always ask. Other agents never ask. Codex stays in its workspace-write sandbox.',
      control: 'switch',
    },
  },
  askFollowsToolApprovals: {
    default: false,
    row: {
      label: 'Ask chats follow the same behavior',
      description:
        'Ask chats run commands without asking too. When off, they ask before each command that is not read-only, like posting a PR review with gh.',
      control: 'switch',
      nested: true,
      shownWhen: (settings) => !settings.toolApprovals,
    },
  },
  codexAutoReview: {
    default: true,
    row: {
      label: 'Codex reviews its own escalations',
      description:
        "When Codex needs to leave its sandbox, for example to write outside the workspace, Codex's auto-reviewer decides. When off, these requests are denied.",
      control: 'switch',
      nested: true,
      shownWhen: (settings) => !settings.toolApprovals,
    },
  },
  orchestration: {
    default: true,
    row: {
      label: 'Let agents coordinate other agents',
      description:
        'Workspace agents get the korev command. With it they can start workers in linked workspaces, message them and get their results back. Run korev help in an agent turn to see every command.',
      control: 'switch',
    },
  },
  loadout: {
    default: [],
    valid: isStringList,
    row: {
      label: 'Loadout',
      description: `Up to ${LOADOUT_SIZE} favourite models. They sit at the top of the model picker, and ⌃⌘1–${LOADOUT_SIZE} picks them while typing.`,
      control: 'custom',
    },
  },
  snippets: {
    default: [],
    valid: isSnippetList,
    row: {
      label: 'Snippets',
      description: 'Text you insert with ⌘; in the composer.',
      control: 'custom',
    },
  },
  editor: {
    default: 'cursor',
    row: {
      label: 'Open in',
      description:
        "The app ⌘O opens a workspace in. You can also pick one from a workspace's Open in menu.",
      control: 'custom',
    },
  },
  notifications: {
    default: true,
    row: {
      label: 'Notifications',
      description:
        'Notify when an agent finishes while Korev is in the background.',
      control: 'switch',
    },
  },
  notificationSound: {
    default: true,
    row: {
      label: 'Sound',
      description:
        'Play a sound when an agent finishes or needs your input in a workspace you are not looking at.',
      control: 'switch',
    },
  },
  notificationSoundFile: {
    default: '',
    row: {
      label: 'Sound file',
      description:
        'Choose an MP3, M4A, WAV or AIFF file to play instead of Glass, the macOS sound.',
      control: 'custom',
    },
  },
  keepAwake: {
    default: true,
    row: {
      label: 'Keep Mac awake',
      description:
        'Stop your Mac from sleeping while an agent is working. The display can still turn off.',
      control: 'switch',
    },
  },
  keepRunningInBackground: {
    default: true,
    row: {
      label: 'Keep agents running after you quit',
      description:
        'Quitting Korev closes its window and leaves agents and automations running. Korev stays in the menu bar. Choose Quit Korev there to stop everything.',
      control: 'switch',
    },
  },
  signAgentCommits: {
    default: false,
    row: {
      label: 'Sign agent commits with a Korev key',
      description:
        "Works while your Mac is locked. Korev keeps the key in your Mac's Secure Enclave, where it cannot be copied, and adds it to your GitHub account as a signing key. While your Mac is on, any app running as you can sign with it.",
      control: 'custom',
    },
  },
  remoteAccess: {
    default: false,
    row: {
      label: 'Remote access',
      description: 'Lets a phone on your Tailscale network use Korev.',
      control: 'custom',
    },
  },
  remotePort: {
    default: DEFAULT_REMOTE_PORT,
    valid: isRemotePort,
    row: {
      label: 'Port',
      description: 'Remote access restarts when you change it.',
      control: 'custom',
    },
  },
  phoneNotificationsUrl: {
    default: '',
    row: {
      label: 'Phone notifications',
      description:
        'Also sends these notifications to an ntfy topic, for example https://ntfy.sh/<topic>. Pick a topic name that nobody can guess. Leave it empty to turn this off.',
      control: 'text',
      placeholder: 'https://ntfy.sh/<topic>',
      mono: true,
    },
  },
  dictationLanguage: {
    default: 'auto',
    options: [
      { value: 'auto', label: 'Detect' },
      { value: 'pt', label: 'Português' },
      { value: 'en', label: 'English' },
    ],
    row: {
      label: 'Language',
      description:
        'Detect works for most people. Pick one language if Korev mistakes yours for another.',
      control: 'select',
    },
  },
  windowBounds: {
    default: null,
    valid: (value) => value === null || isRecord(value),
  },
  lastSeenVersion: { default: null, valid: isNullOrString },
} satisfies SettingDefinitions;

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

export function hasUnknownSettings(saved: unknown): boolean {
  return (
    isRecord(saved) &&
    Object.keys(saved).some((key) => !(key in SETTING_DEFINITIONS))
  );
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

export type SettingKey = keyof Settings;

export type CustomSettingKey = {
  [K in SettingKey]: (typeof SETTING_DEFINITIONS)[K] extends {
    row: { control: 'custom' };
  }
    ? K
    : never;
}[SettingKey];

export type ShownSettingKey = {
  [K in SettingKey]: (typeof SETTING_DEFINITIONS)[K] extends { row: SettingRow }
    ? K
    : never;
}[SettingKey];

export function settingRow(key: ShownSettingKey): SettingRow {
  return definitionOf(key).row!;
}

export function settingOptions(
  key: SettingKey,
): readonly SettingOption<unknown>[] {
  return definitionOf(key).options ?? [];
}
