import { LOADOUT_SIZE } from '../../shared/model';
import {
  rowText,
  type RowId,
  type RowText,
  type SettingsPageLayout,
} from './layout';

export const TEAMS_PAGE = 'teams';
export const REPOSITORIES_PAGE = 'repositories';

export const SETTINGS_PAGES: SettingsPageLayout[] = [
  {
    id: 'general',
    label: 'General',
    groups: [
      { title: 'New missions', rows: ['defaultTeam', 'maxUnattended'] },
      {
        title: 'Chat',
        rows: ['queueWhileRunning', 'chatActivity', 'loadout', 'snippets'],
      },
      {
        title: 'Notifications',
        rows: ['notifications', 'notificationSound'],
      },
      { title: 'Voice', rows: ['dictationLanguage', 'voiceModel'] },
      {
        title: 'This Mac',
        rows: ['keepAwake', 'keepRunningInBackground', 'editor'],
      },
    ],
  },
  {
    id: 'appearance',
    label: 'Appearance',
    groups: [{ rows: ['theme', 'darkTheme', 'lightTheme', 'accentColor'] }],
  },
  { id: TEAMS_PAGE, label: 'Teams', groups: [] },
  {
    id: 'agents',
    label: 'Agents',
    groups: [
      { title: 'Installed', rows: ['installedAgents'] },
      { title: 'Claude', rows: ['claudeAccount'] },
      {
        title: 'Permissions',
        rows: ['toolApprovals', 'askFollowsToolApprovals', 'codexAutoReview'],
      },
      { title: 'Commits', rows: ['signAgentCommits'] },
    ],
  },
  {
    id: REPOSITORIES_PAGE,
    label: 'Repositories',
    groups: [
      {
        title: 'For every repository',
        rows: ['branchPrefix', 'workspacesRoot'],
      },
    ],
  },
  {
    id: 'pull-requests',
    label: 'Pull requests',
    groups: [
      {
        title: 'Yours',
        rows: [
          'keepPrsReady',
          'reviewReplies',
          'reviewReplyInstructions',
          'archiveOnMerge',
          'deleteBranchOnArchive',
        ],
      },
      {
        title: 'From your teammates',
        rows: ['reviewModel', 'explainReviews', 'reReviews'],
      },
    ],
  },
  {
    id: 'remote',
    label: 'Phone',
    groups: [
      { rows: ['remoteAccess', 'tailscale', 'pairDevice', 'connectedDevices'] },
      { title: 'Without the Korev app', rows: ['phoneNotificationsUrl'] },
      { title: 'Connection', rows: ['remotePort'] },
    ],
  },
  { id: 'shortcuts', label: 'Shortcuts', groups: [{ rows: ['shortcuts'] }] },
];

const NEW_TEXT: { [Id in RowId]?: RowText } = {
  maxUnattended: {
    label: 'Missions that work alone, at once',
    description:
      'For missions set to work without asking you. The others wait. A mission you start yourself never waits.',
  },
  queueWhileRunning: {
    label: 'Hold messages while an agent works',
    description:
      'A message to Claude Code waits until it finishes. Click its arrow to send it now. When off, Claude Code gets it at once. Other agents always wait.',
  },
  chatActivity: {
    label: 'Chat detail',
    description: 'How much of the agents’ activity the chat shows.',
    choices: [
      { value: 'collapsed', label: 'Summary' },
      { value: 'hidden', label: 'Messages only' },
    ],
  },
  loadout: {
    label: 'Favourite models',
    description: `They sit at the top of the model picker. ⌃⌘1 to ⌃⌘${LOADOUT_SIZE} picks them.`,
  },
  snippets: {
    label: 'Snippets',
    description: 'Text you insert with ⌘; in the message box.',
  },
  notifications: {
    label: 'Notify me when something needs me',
    description:
      'Also when an agent finishes, while Korev is in the background.',
  },
  notificationSound: {
    label: 'Sound',
    description:
      'Plays when an agent finishes or needs you in a mission you are not looking at.',
  },
  dictationLanguage: {
    label: 'Language',
    description: 'Detect works for most people.',
  },
  keepAwake: {
    label: 'Keep this Mac awake while agents work',
    description: 'The display can still turn off.',
  },
  keepRunningInBackground: {
    label: 'Keep agents running after you quit',
    description:
      'Korev stays in the menu bar. Choose Quit Korev there to stop everything.',
  },
  editor: {
    label: 'Open missions in',
    description: 'The app that ⌘O opens.',
  },
  accentColor: {
    label: 'Accent color',
    description: 'Marks the selected item and the main button.',
  },
  claudeAccount: {
    label: 'Claude account',
    description: 'Switch it when one account runs out of usage.',
  },
  toolApprovals: {
    label: 'What agents may do',
    description:
      'Agents work in their own copy of the code. That copy is not a sandbox. Only Claude Code can ask before each edit and command.',
    choices: [
      { value: false, label: 'Work without asking' },
      { value: true, label: 'Ask before each edit and command' },
    ],
  },
  askFollowsToolApprovals: {
    label: 'Use the same rule for questions',
    description:
      'When off, a question asks you before it runs a command that changes something.',
  },
  codexAutoReview: {
    label: 'Codex decides when it may leave its sandbox',
    description: 'When off, Codex always stays inside.',
  },
  signAgentCommits: {
    label: 'Sign commits with a Korev key',
    description:
      'Works while your Mac is locked. The key stays in this Mac’s Secure Enclave, and Korev adds it to your GitHub account. While your Mac is on, any app running as you can sign with it.',
  },
  branchPrefix: {
    label: 'Branch prefix',
    description:
      'New branches are named prefix/task-name. Leave it empty to use your GitHub name.',
  },
  workspacesRoot: {
    label: 'Where Korev keeps its copies',
    description:
      'Each mission gets a folder here, inside the folder of its repository.',
  },
  keepPrsReady: {
    label: 'Fix failing checks, conflicts and review comments',
    description:
      'Korev asks the mission’s agent to fix them and push. It sends each problem once.',
  },
  reviewReplies: {
    label: 'When a reviewer’s comment is handled',
    description: 'The agent posts as you.',
    choices: [
      { value: 'reply', label: 'Reply on the thread' },
      { value: 'reply-and-resolve', label: 'Reply and resolve' },
      { value: 'none', label: 'Post nothing' },
      { value: 'custom', label: 'Follow my instruction' },
    ],
  },
  reviewReplyInstructions: {
    label: 'Your instruction',
    description: 'Tells the agent how to answer reviewers.',
  },
  archiveOnMerge: {
    label: 'Archive a mission when its pull requests merge',
    description: 'A repository can have its own choice.',
  },
  deleteBranchOnArchive: {
    label: 'Delete the branch of an archived mission',
    description:
      'Only when its work is merged. A repository can have its own choice.',
  },
  reviewModel: {
    label: 'Model for reviews and explanations',
    description: 'Same as chats uses your default agent and its model.',
  },
  explainReviews: {
    label: 'Write a guided review by itself',
    description: 'When off, you ask for one with a button.',
  },
  reReviews: {
    label: 'When the author answers your comments',
    description:
      'Or asks for your review again. Korev can check whether each of your findings is fixed.',
    choices: [
      { value: 'off', label: 'Do nothing' },
      { value: 'check', label: 'Check again and tell me' },
      { value: 'approve', label: 'Check again and approve' },
    ],
  },
  remoteAccess: {
    label: 'Use Korev from your phone',
    description: 'Your phone connects through Tailscale.',
  },
  connectedDevices: {
    label: 'Paired phones',
    description: 'Phones that can use Korev. Revoke them to unpair.',
  },
  phoneNotificationsUrl: {
    label: 'Send notifications to an ntfy topic',
    description:
      'For example https://ntfy.sh/<topic>. Pick a topic name that nobody can guess.',
  },
};

export function pageRowText(id: RowId): RowText {
  return NEW_TEXT[id] ?? rowText(id);
}
