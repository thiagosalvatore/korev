import {
  REPO_CHECK_TIMES,
  SINGLE_RUN_SCRIPT_NAME,
  type AppRunScript,
  type BranchPrefix,
  type PreviewUrl,
  type PromptKind,
  type Repo,
  type RepoCheck,
  type RepoConfig,
  type RepoGitSettings,
  type RunScript,
  type Settings,
} from './model';

export type Table = Record<string, unknown>;

export type RepoLayer =
  | 'settings.local.toml'
  | 'settings.toml'
  | 'conductor'
  | 'app'
  | 'global'
  | 'default';

export type AppRepoSettings = Pick<
  Repo,
  | 'scripts'
  | 'prompts'
  | 'fileIncludeGlobs'
  | 'worktreePoolSize'
  | 'spotlightTesting'
  | 'agentReview'
  | 'check'
  | 'checks'
  | 'environment'
  | 'previewUrls'
  | 'autoRunAfterSetup'
  | 'git'
>;

export type GlobalRepoDefaults = Pick<
  Settings,
  'archiveOnMerge' | 'deleteBranchOnArchive' | 'branchPrefix'
>;

export const PROMPT_KINDS: readonly PromptKind[] = [
  'general',
  'code_review',
  'create_pr',
  'fix_errors',
  'resolve_merge_conflicts',
  'rename_branch',
  'address_review',
];

type PromptKey = `prompts.${PromptKind}`;

export type RepoSettingValues = Omit<RepoConfig, 'prompts' | 'sources'> &
  Record<PromptKey, string>;

export type RepoSettingKey = keyof RepoSettingValues;

export interface RepoSettingDef<T> {
  toml: string;
  fromToml: (raw: unknown) => T | undefined;
  fromApp: (repo: AppRepoSettings) => T | undefined;
  fromGlobal?: (settings: GlobalRepoDefaults) => T;
  default: T;
  toApp: (repo: AppRepoSettings, value: T | undefined) => void;
  toToml?: (value: T | undefined) => Record<string, unknown>;
}

export type RepoSettingsPatch = {
  [K in RepoSettingKey]?: RepoSettingValues[K] | null;
};

export type RepoSettingsTarget = 'app' | 'file';

export type RepoSettingsView = RepoConfig & {
  korevJson: boolean;
  commentsInSettingsFile: boolean;
};

export const FILE_LAYERS: readonly RepoLayer[] = [
  'settings.local.toml',
  'settings.toml',
  'conductor',
];

export function repoSettingValue<K extends RepoSettingKey>(
  config: RepoConfig,
  key: K,
): RepoSettingValues[K] {
  if (key.startsWith('prompts.')) {
    const kind = key.slice('prompts.'.length) as PromptKind;
    return (config.prompts[kind] ?? '') as RepoSettingValues[K];
  }
  return config[key as keyof RepoConfig] as RepoSettingValues[K];
}

export function table(value: unknown): Table {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Table)
    : {};
}

export function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export function flag(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

export function poolSize(value: unknown): number | undefined {
  return Number.isInteger(value) && (value as number) >= 0
    ? (value as number)
    : undefined;
}

function filled(value: string | undefined): string | undefined {
  return value?.trim() ? value : undefined;
}

export function isTable(value: unknown): value is Table {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function quoteArg(arg: string): string {
  return /^[\w./=:@%+${}-]+$/.test(arg)
    ? arg
    : `"${arg.replace(/["\\`]/g, '\\$&')}"`;
}

function runScriptFrom(id: string, value: unknown): RunScript | null {
  const entry = table(value);
  const command = text(entry.command);
  if (!command || entry.hide === true) return null;
  const args = Array.isArray(entry.args)
    ? entry.args.filter((arg) => typeof arg === 'string')
    : [];
  const availableIn = entry.available_in;
  const cloudOnly =
    availableIn === 'cloud' ||
    (Array.isArray(availableIn) && !availableIn.includes('local'));
  if (cloudOnly) return null;
  return {
    id,
    command: [command, ...args.map(quoteArg)].join(' '),
    cwd: text(table(entry.options).cwd) ?? null,
    isDefault: entry.default === true,
  };
}

function withDefault(scripts: RunScript[]): RunScript[] {
  if (scripts.length && !scripts.some((script) => script.isDefault))
    scripts[0].isDefault = true;
  return scripts;
}

function runScriptsFrom(value: unknown): RunScript[] | undefined {
  if (typeof value === 'string')
    return value.trim()
      ? [
          {
            id: SINGLE_RUN_SCRIPT_NAME,
            command: value,
            cwd: null,
            isDefault: true,
          },
        ]
      : [];
  if (!isTable(value)) return undefined;
  return withDefault(
    Object.entries(value).flatMap(
      ([id, entry]) => runScriptFrom(id, entry) ?? [],
    ),
  );
}

function appRunScripts(scripts: AppRunScript[]): RunScript[] | undefined {
  const named = scripts.filter((script) => script.command.trim());
  if (!named.length) return undefined;
  return named.map((script, index) => ({
    id: script.name,
    command: script.command,
    cwd: null,
    isDefault: index === 0,
  }));
}

function previewUrlsFrom(value: unknown): PreviewUrl[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.flatMap((entry) => {
    const item = table(entry);
    const url = text(item.url);
    return url ? [{ name: text(item.name) ?? url, url }] : [];
  });
}

function stringsFrom(value: unknown): Record<string, string> {
  return Object.fromEntries(
    Object.entries(table(value)).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
}

function environmentFrom(value: unknown): Record<string, string> | undefined {
  if (!isTable(value)) return undefined;
  return { ...stringsFrom(value), ...stringsFrom(value.local) };
}

function runModeFrom(value: unknown): RepoConfig['runMode'] | undefined {
  return value === 'concurrent' || value === 'nonconcurrent'
    ? value
    : undefined;
}

function branchPrefixFrom(value: unknown): BranchPrefix | undefined {
  const git = table(value);
  switch (git.branch_prefix_type) {
    case 'none':
      return { type: 'none', value: '' };
    case 'github_username':
      return { type: 'github', value: '' };
    case 'custom':
      return { type: 'custom', value: text(git.branch_prefix) ?? '' };
    default:
      return undefined;
  }
}

function globalBranchPrefix(settings: GlobalRepoDefaults): BranchPrefix {
  const custom = settings.branchPrefix.trim();
  return custom ? { type: 'custom', value: custom } : GITHUB_PREFIX;
}

const GITHUB_PREFIX: BranchPrefix = { type: 'github', value: '' };

const BRANCH_PREFIX_TYPES: Record<BranchPrefix['type'], string> = {
  github: 'github_username',
  none: 'none',
  custom: 'custom',
};

function branchPrefixToml(prefix: BranchPrefix | undefined) {
  return {
    'git.branch_prefix_type': prefix && BRANCH_PREFIX_TYPES[prefix.type],
    'git.branch_prefix': prefix?.type === 'custom' ? prefix.value : undefined,
  };
}

function runScriptsToml(scripts: RunScript[] | undefined) {
  const named = scripts?.filter((script) => script.command.trim()) ?? [];
  return {
    'scripts.run': named.length
      ? Object.fromEntries(
          named.map((script) => [
            script.id.trim(),
            script.cwd
              ? { command: script.command, options: { cwd: script.cwd } }
              : { command: script.command },
          ]),
        )
      : undefined,
  };
}

const OLD_CHECK_NAME = 'check';

function singleCheck(command: string | undefined): RepoCheck[] | undefined {
  const run = filled(command);
  return run ? [{ name: OLD_CHECK_NAME, run, when: 'each-task' }] : undefined;
}

export function isCheckList(checks: RepoCheck[]): boolean {
  return (
    checks.length > 1 || checks.some(({ name }) => name !== OLD_CHECK_NAME)
  );
}

function checksFrom(value: unknown): RepoCheck[] | undefined {
  const workflow = table(value);
  if (!Array.isArray(workflow.checks)) {
    const command = text(workflow.check);
    return command === undefined ? undefined : (singleCheck(command) ?? []);
  }
  return workflow.checks.flatMap((entry) => {
    const { name, run, when } = table(entry);
    if (!text(run)?.trim()) return [];
    return [
      {
        name: text(name) ?? String(run),
        run: String(run),
        when: REPO_CHECK_TIMES.find((time) => time === when) ?? 'each-task',
      },
    ];
  });
}

function checksToml(checks: RepoCheck[] | undefined) {
  return { 'workflow.checks': checks, 'workflow.check': undefined };
}

function setGit<K extends keyof RepoGitSettings>(key: K) {
  return (repo: AppRepoSettings, value: RepoGitSettings[K] | undefined) => {
    repo.git = { ...repo.git, [key]: value };
  };
}

const promptSettings = Object.fromEntries(
  PROMPT_KINDS.map((kind) => [
    `prompts.${kind}`,
    {
      toml: `prompts.${kind}`,
      fromToml: (raw: unknown) => filled(text(raw)),
      fromApp: (repo: AppRepoSettings) => filled(repo.prompts?.[kind]),
      default: '',
      toApp: (repo: AppRepoSettings, value: string | undefined) => {
        repo.prompts = { ...repo.prompts, [kind]: filled(value) };
      },
    },
  ]),
) as Record<PromptKey, RepoSettingDef<string>>;

export const REPO_SETTINGS: {
  [K in RepoSettingKey]: RepoSettingDef<RepoSettingValues[K]>;
} = {
  setup: {
    toml: 'scripts.setup',
    fromToml: text,
    fromApp: (repo) => filled(repo.scripts.setup),
    default: '',
    toApp: (repo, value) => {
      repo.scripts.setup = value ?? '';
    },
  },
  archive: {
    toml: 'scripts.archive',
    fromToml: text,
    fromApp: (repo) => filled(repo.scripts.archive),
    default: '',
    toApp: (repo, value) => {
      repo.scripts.archive = value ?? '';
    },
  },
  runMode: {
    toml: 'scripts.run_mode',
    fromToml: runModeFrom,
    fromApp: (repo) =>
      repo.scripts.runMode === 'nonconcurrent' ? 'nonconcurrent' : undefined,
    default: 'concurrent',
    toApp: (repo, value) => {
      repo.scripts.runMode = value ?? 'concurrent';
    },
  },
  runScripts: {
    toml: 'scripts.run',
    fromToml: runScriptsFrom,
    fromApp: (repo) => appRunScripts(repo.scripts.run),
    default: [],
    toApp: (repo, value) => {
      repo.scripts.run = (value ?? []).map((script) => ({
        name: script.id.trim(),
        command: script.command,
      }));
    },
    toToml: runScriptsToml,
  },
  autoRunAfterSetup: {
    toml: 'scripts.auto_run_after_setup',
    fromToml: flag,
    fromApp: (repo) => repo.autoRunAfterSetup,
    default: false,
    toApp: (repo, value) => {
      repo.autoRunAfterSetup = value;
    },
  },
  previewUrls: {
    toml: 'preview_urls',
    fromToml: previewUrlsFrom,
    fromApp: (repo) => repo.previewUrls,
    default: [],
    toApp: (repo, value) => {
      repo.previewUrls = value;
    },
  },
  fileIncludeGlobs: {
    toml: 'file_include_globs',
    fromToml: text,
    fromApp: (repo) => repo.fileIncludeGlobs || undefined,
    default: null,
    toApp: (repo, value) => {
      repo.fileIncludeGlobs = value?.trim() || undefined;
    },
  },
  environment: {
    toml: 'environment_variables',
    fromToml: environmentFrom,
    fromApp: (repo) => repo.environment,
    default: {},
    toApp: (repo, value) => {
      repo.environment = value;
    },
  },
  archiveOnMerge: {
    toml: 'git.archive_on_merge',
    fromToml: flag,
    fromApp: (repo) => repo.git?.archiveOnMerge,
    fromGlobal: (settings) => settings.archiveOnMerge,
    default: false,
    toApp: setGit('archiveOnMerge'),
  },
  deleteBranchOnArchive: {
    toml: 'git.delete_branch_on_archive',
    fromToml: flag,
    fromApp: (repo) => repo.git?.deleteBranchOnArchive,
    fromGlobal: (settings) => settings.deleteBranchOnArchive,
    default: false,
    toApp: setGit('deleteBranchOnArchive'),
  },
  branchPrefix: {
    toml: 'git',
    fromToml: branchPrefixFrom,
    fromApp: (repo) => repo.git?.branchPrefix,
    fromGlobal: globalBranchPrefix,
    default: GITHUB_PREFIX,
    toApp: setGit('branchPrefix'),
    toToml: branchPrefixToml,
  },
  spotlightTesting: {
    toml: 'spotlight_testing',
    fromToml: flag,
    fromApp: (repo) => repo.spotlightTesting,
    default: false,
    toApp: (repo, value) => {
      repo.spotlightTesting = value;
    },
  },
  agentReview: {
    toml: 'workflow.agent_review',
    fromToml: flag,
    fromApp: (repo) => repo.agentReview,
    default: false,
    toApp: (repo, value) => {
      repo.agentReview = value;
    },
  },
  check: {
    toml: 'workflow.check',
    fromToml: text,
    fromApp: (repo) => filled(repo.check),
    default: '',
    toApp: (repo, value) => {
      repo.check = filled(value);
      repo.checks = undefined;
    },
  },
  checks: {
    toml: 'workflow',
    fromToml: checksFrom,
    fromApp: (repo) => repo.checks ?? singleCheck(repo.check),
    default: [],
    toApp: (repo, value) => {
      repo.checks = value;
      repo.check = undefined;
    },
    toToml: checksToml,
  },
  worktreePoolSize: {
    toml: 'worktree_pool_size',
    fromToml: poolSize,
    fromApp: (repo) => poolSize(repo.worktreePoolSize),
    default: 0,
    toApp: (repo, value) => {
      repo.worktreePoolSize = value;
    },
  },
  ...promptSettings,
};

export const REPO_SETTING_KEYS = Object.keys(REPO_SETTINGS) as RepoSettingKey[];
