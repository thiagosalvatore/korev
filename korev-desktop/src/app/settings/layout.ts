import type { IconName } from '../../design-system';
import type { Settings } from '../../shared/model';
import {
  settingRow,
  type ShownSettingKey,
} from '../../shared/settings-registry';

export const EXTRA_ROWS = {
  importConductor: {
    label: 'Import from Conductor',
    description:
      "Adds Conductor's repositories and copies its git and model preferences. Repositories keep using their .conductor/settings.toml.",
  },
  compactNav: {
    label: 'Compact sidebar navigation',
    description:
      'Shows the pages at the top of the sidebar as one row of icons.',
  },
  hideIdleRepos: {
    label: 'Hide repositories with nothing open',
    description:
      'Leaves a repository out of the sidebar until it has a workspace or an Ask chat.',
  },
  wideChat: {
    label: 'Wide chat',
    description: 'Lets the chat use the full width of the window.',
  },
  agentModels: {
    label: 'Agents',
    description:
      'Whether each agent is installed and signed in, and the model it starts new chats with.',
  },
  voiceModel: {
    label: 'Voice model',
    description:
      'Speech is turned into text on this Mac. Needs a one-time 550 MB download.',
  },
  tailscale: {
    label: 'Tailscale',
    description:
      "Korev joins your tailnet as its own device, whatever network this Mac's Tailscale app is on.",
  },
  pairDevice: {
    label: 'Pair a device',
    description: 'Shows a code to scan with the Korev app.',
  },
  connectedDevices: {
    label: 'Connected devices',
    description: 'Phones that can use Korev. Revoke them to unpair.',
  },
  shortcuts: {
    label: 'Keyboard shortcuts',
    description: 'Every shortcut, grouped by menu.',
  },
} satisfies Record<string, { label: string; description: string }>;

export type ExtraRowId = keyof typeof EXTRA_ROWS;

export type RowId = ShownSettingKey | ExtraRowId;

export interface SettingsGroup {
  title?: string;
  note?: string;
  rows: RowId[];
}

export interface SettingsSection {
  id: string;
  label: string;
  icon: IconName;
  groups: SettingsGroup[];
}

export const SETTINGS_SECTIONS: SettingsSection[] = [
  {
    id: 'general',
    label: 'General',
    icon: 'settings',
    groups: [
      {
        title: 'Notifications',
        rows: [
          'notifications',
          'notificationSound',
          'notificationSoundFile',
          'phoneNotificationsUrl',
        ],
      },
      {
        title: 'While Korev runs',
        rows: ['keepAwake', 'keepRunningInBackground'],
      },
      { title: 'Apps', rows: ['editor', 'importConductor'] },
    ],
  },
  {
    id: 'appearance',
    label: 'Appearance',
    icon: 'palette',
    groups: [
      { rows: ['theme', 'darkTheme', 'lightTheme', 'accentColor'] },
      { title: 'Layout', rows: ['compactNav', 'hideIdleRepos', 'wideChat'] },
    ],
  },
  {
    id: 'agents',
    label: 'Agents',
    icon: 'bot',
    groups: [
      { rows: ['defaultAgent', 'claudeAccount', 'agentModels'] },
      {
        title: 'Permissions',
        note: 'Without approvals, agents run with full permissions inside the workspace folder. A workspace is a git worktree, not a sandbox.',
        rows: [
          'toolApprovals',
          'askFollowsToolApprovals',
          'codexAutoReview',
          'orchestration',
        ],
      },
      { title: 'Commits', rows: ['signAgentCommits'] },
    ],
  },
  {
    id: 'chat',
    label: 'Chat',
    icon: 'message-square',
    groups: [
      {
        rows: [
          'defaultPlanMode',
          'queueWhileRunning',
          'chatActivity',
          'loadout',
          'snippets',
        ],
      },
      { title: 'Voice input', rows: ['dictationLanguage', 'voiceModel'] },
    ],
  },
  {
    id: 'workspaces',
    label: 'Workspaces',
    icon: 'git-branch',
    groups: [
      {
        title: 'New workspaces',
        rows: ['branchPrefix', 'autoRenameBranches', 'workspacesRoot'],
      },
      { title: 'Archiving', rows: ['archiveOnMerge', 'deleteBranchOnArchive'] },
    ],
  },
  {
    id: 'pull-requests',
    label: 'Pull requests',
    icon: 'git-pull-request',
    groups: [
      {
        title: 'Your pull requests',
        rows: [
          'createPrWith',
          'prCheckSeconds',
          'keepPrsReady',
          'maxUnattended',
          'reviewReplies',
          'reviewReplyInstructions',
        ],
      },
      {
        title: 'Pull requests you review',
        rows: [
          'reviewModel',
          'reReviews',
          'archiveReviews',
          'explainReviews',
          'explainModel',
          'briefingFocus',
          'briefingLanguage',
        ],
      },
    ],
  },
  {
    id: 'remote',
    label: 'Remote access',
    icon: 'smartphone',
    groups: [
      {
        rows: [
          'remoteAccess',
          'tailscale',
          'remotePort',
          'pairDevice',
          'connectedDevices',
        ],
      },
    ],
  },
  {
    id: 'shortcuts',
    label: 'Keyboard shortcuts',
    icon: 'keyboard',
    groups: [{ rows: ['shortcuts'] }],
  },
];

function isExtraRow(id: RowId): id is ExtraRowId {
  return id in EXTRA_ROWS;
}

export function rowText(id: RowId): { label: string; description: string } {
  return isExtraRow(id) ? EXTRA_ROWS[id] : settingRow(id);
}

export function isRowShown(id: RowId, settings: Settings): boolean {
  if (isExtraRow(id)) return true;
  return settingRow(id).shownWhen?.(settings) ?? true;
}

function rowMatches(id: RowId, query: string): boolean {
  const { label, description } = rowText(id);
  return `${label} ${description}`.toLowerCase().includes(query);
}

export function searchSections(query: string): SettingsSection[] {
  const needle = query.trim().toLowerCase();
  return SETTINGS_SECTIONS.map((section) => ({
    ...section,
    groups: section.groups
      .map((group) => ({
        ...group,
        rows: group.rows.filter((id) => rowMatches(id, needle)),
      }))
      .filter((group) => group.rows.length),
  })).filter((section) => section.groups.length);
}
