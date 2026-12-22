import { PROMPT_KINDS, type RepoLayer } from '../../shared/repo-settings';
import type { RepoSettingKey } from '../../shared/repo-settings';

export type RepoFieldKey = Exclude<RepoSettingKey, 'checks'>;

export type RepoRowId =
  | RepoFieldKey
  | 'path'
  | 'defaultBranch'
  | 'repoChecks'
  | 'remove';

export interface RepoRowText {
  title: string;
  description?: string;
  placeholder?: string;
}

export interface RepoGroup {
  title?: string;
  folded?: boolean;
  rows: RepoRowId[];
}

export interface RepoLayout {
  titleClass: string;
  badges: Partial<Record<RepoLayer, string>>;
  text: Partial<Record<RepoRowId, RepoRowText>>;
  onlyWhenSet: RepoFieldKey[];
  groups: RepoGroup[];
}

export const LAYER_NAMES: Record<RepoLayer, string> = {
  default: 'Default',
  global: 'Global',
  app: 'This Mac',
  'settings.toml': 'settings.toml',
  'settings.local.toml': 'settings.local.toml',
  conductor: '.conductor',
};

const ROW_TEXT: Record<RepoRowId, RepoRowText> = {
  path: { title: 'Path' },
  repoChecks: { title: 'Checks' },
  remove: { title: 'Remove repository' },
  defaultBranch: {
    title: 'Default branch',
    description: 'New workspaces branch from origin/<default branch>.',
  },
  spotlightTesting: {
    title: 'Use spotlight testing',
    description:
      "Shows a Spotlight button in each workspace's Run tab. It mirrors that workspace's tracked changes into this repository's own checkout, for apps you can only run from there.",
  },
  agentReview: {
    title: 'Agent review',
    description:
      'After a build from an approved plan, a second agent reviews the branch on the Review model and sends blocking findings back, up to 2 rounds. Starts with the next plan you approve. Uses tokens on that account. To try it alone, use Save on this Mac or .korev/settings.local.toml.',
  },
  check: {
    title: 'Check command',
    description:
      'Runs in the workspace before each agent review round, e.g. npm test. When it fails, the builder gets the end of its output and fixes it, up to 3 times. Twenty-minute limit.',
  },
  fileIncludeGlobs: {
    title: 'Files to copy',
    description:
      'Gitignored files to copy from the repository folder into each new workspace. One per line, in .gitignore syntax. A .worktreeinclude file replaces this list.',
  },
  worktreePoolSize: {
    title: 'Worktree pool',
    description:
      'How many worktrees to keep and reuse for new workspaces. A reused worktree keeps its gitignored files, such as node_modules, so setup is fast. 0 creates a new worktree for each workspace.',
  },
  setup: {
    title: 'Setup script',
    description:
      'Runs in each new or restored workspace, e.g. npm install. Scripts get KOREV_WORKSPACE_NAME, KOREV_WORKSPACE_PATH, KOREV_ROOT_PATH, KOREV_DEFAULT_BRANCH, KOREV_WORKSPACE_ID and KOREV_PORT (the first of 10 ports).',
  },
  autoRunAfterSetup: {
    title: 'Run after setup',
    description: 'Starts the default run script when setup succeeds.',
  },
  runScripts: {
    title: 'Run scripts',
    description: 'The first one runs on ⌘R. Pick another from the Run tab.',
  },
  runMode: { title: "Stop other workspaces' run scripts when one starts" },
  environment: {
    title: 'Environment variables',
    description: 'Added to the environment of scripts, terminals and agents.',
  },
  previewUrls: {
    title: 'Preview URLs',
    description:
      "Listed in the Run tab's Open menu. $KOREV_PORT and $((KOREV_PORT + N)) are expanded.",
  },
  archive: {
    title: 'Archive script',
    description:
      'Runs before Korev removes an archived worktree. Five-minute limit.',
  },
  branchPrefix: {
    title: 'Branch prefix',
    description: 'New branches are named <prefix>/<name>.',
  },
  archiveOnMerge: {
    title: 'Archive on merge',
    description: 'Archive a workspace when its pull request merges.',
  },
  deleteBranchOnArchive: {
    title: 'Delete branch on archive',
    description:
      'Delete the branch when you archive a workspace and its work is merged.',
  },
  'prompts.general': {
    title: 'General',
    placeholder: 'Added to every chat in this repository.',
  },
  'prompts.code_review': {
    title: 'Code review',
    placeholder: 'Added when you press Review.',
  },
  'prompts.create_pr': {
    title: 'Create pull request',
    placeholder: 'Added when the agent is asked to open a pull request.',
  },
  'prompts.fix_errors': {
    title: 'Fix errors',
    placeholder: 'Added when you press Fix errors.',
  },
  'prompts.resolve_merge_conflicts': {
    title: 'Resolve conflicts',
    placeholder: 'Added when you press Resolve conflicts.',
  },
  'prompts.rename_branch': {
    title: 'Name workspaces',
    placeholder: 'Added to the prompt that names a workspace from its task.',
  },
  'prompts.address_review': {
    title: 'Address review',
    placeholder: 'Added to the review comments that Keep PRs ready sends.',
  },
};

export function repoRowText(layout: RepoLayout, id: RepoRowId): RepoRowText {
  return layout.text[id] ?? ROW_TEXT[id];
}

export const REPO_SECTIONS: RepoLayout = {
  titleClass: 'mt-6 mb-1 type-overline text-fg-4 first:mt-0',
  badges: LAYER_NAMES,
  text: {},
  onlyWhenSet: [],
  groups: [
    {
      title: 'General',
      rows: [
        'path',
        'defaultBranch',
        'spotlightTesting',
        'agentReview',
        'check',
      ],
    },
    {
      title: 'New workspaces',
      rows: [
        'fileIncludeGlobs',
        'worktreePoolSize',
        'setup',
        'autoRunAfterSetup',
      ],
    },
    {
      title: 'Run',
      rows: ['runScripts', 'runMode', 'environment', 'previewUrls'],
    },
    { title: 'Archive', rows: ['archive'] },
    {
      title: 'Git overrides',
      rows: ['branchPrefix', 'archiveOnMerge', 'deleteBranchOnArchive'],
    },
    {
      title: 'Prompts',
      rows: PROMPT_KINDS.map((kind) => `prompts.${kind}` as const),
    },
    { title: 'Danger zone', rows: ['remove'] },
  ],
};

export const REPO_PAGE: RepoLayout = {
  titleClass: 'mt-8 mb-1 text-md font-semibold text-fg-1',
  badges: {
    global: 'Your setting',
    app: 'This Mac',
    'settings.toml': 'Shared',
    'settings.local.toml': 'settings.local.toml',
    conductor: '.conductor',
  },
  onlyWhenSet: ['agentReview'],
  text: {
    agentReview: {
      title: 'Review every change',
      description:
        'This repository decides, not the team. Remove its own value to let the team decide.',
    },
    setup: {
      title: 'Setup command',
      description:
        'Runs in every new copy, for example npm install. Commands get KOREV_WORKSPACE_NAME, KOREV_WORKSPACE_PATH, KOREV_ROOT_PATH, KOREV_DEFAULT_BRANCH, KOREV_WORKSPACE_ID and KOREV_PORT (the first of 10 ports).',
    },
    fileIncludeGlobs: {
      title: 'Files to copy',
      description:
        'Files that git ignores but agents need. One per line, in .gitignore syntax. A .worktreeinclude file replaces this list.',
    },
    worktreePoolSize: {
      title: 'Copies to keep ready',
      description:
        'A reused copy keeps the files that git ignores, such as node_modules, so it starts fast. 0 makes a new copy each time.',
    },
    runScripts: {
      title: 'Run commands',
      description: '⌘R runs the first one.',
    },
    autoRunAfterSetup: {
      title: 'Start it after setup',
      description: 'Starts the first run command when setup succeeds.',
    },
    runMode: { title: 'Stop it in other missions when one starts' },
    previewUrls: {
      title: 'Preview links',
      description: 'You can use $KOREV_PORT and $((KOREV_PORT + N)) in a link.',
    },
    environment: {
      title: 'Environment variables',
      description: 'Commands, terminals and agents get them.',
    },
    'prompts.general': {
      title: 'For all work',
      placeholder: 'Added to every chat in this repository.',
    },
    'prompts.code_review': {
      title: 'For reviews',
      placeholder: 'Added to every review in this repository.',
    },
    'prompts.create_pr': {
      title: 'For pull requests',
      placeholder: 'Added when an agent is asked to open a pull request.',
    },
    'prompts.fix_errors': {
      title: 'For failed checks',
      placeholder: 'Added when an agent is asked to fix errors.',
    },
    'prompts.resolve_merge_conflicts': {
      title: 'For conflicts',
      placeholder: 'Added when an agent is asked to resolve conflicts.',
    },
    'prompts.address_review': {
      title: 'For review comments',
      placeholder: 'Added to the review comments that Korev sends.',
    },
    'prompts.rename_branch': {
      title: 'For names',
      placeholder: 'Added when Korev names a mission from its task.',
    },
    defaultBranch: {
      title: 'Default branch',
      description: 'New missions start from this branch on GitHub.',
    },
    archiveOnMerge: { title: 'Archive a mission when its pull requests merge' },
    deleteBranchOnArchive: {
      title: 'Delete the branch of an archived mission',
      description: 'Only when its work is merged.',
    },
    archive: {
      title: 'Clean-up command',
      description:
        'Runs before Korev deletes an archived copy. Five-minute limit.',
    },
    remove: { title: 'Remove this repository from Korev' },
  },
  groups: [
    { rows: ['repoChecks', 'agentReview'] },
    {
      title: 'New copies',
      rows: ['setup', 'fileIncludeGlobs', 'worktreePoolSize'],
    },
    {
      title: 'Run',
      rows: [
        'runScripts',
        'autoRunAfterSetup',
        'runMode',
        'previewUrls',
        'environment',
      ],
    },
    {
      title: 'Instructions for agents',
      rows: ['prompts.general', 'prompts.code_review', 'prompts.create_pr'],
    },
    {
      title: 'More instructions',
      folded: true,
      rows: [
        'prompts.fix_errors',
        'prompts.resolve_merge_conflicts',
        'prompts.address_review',
        'prompts.rename_branch',
      ],
    },
    {
      title: 'Only for this repository',
      rows: [
        'defaultBranch',
        'branchPrefix',
        'archiveOnMerge',
        'deleteBranchOnArchive',
        'archive',
        'remove',
      ],
    },
  ],
};
