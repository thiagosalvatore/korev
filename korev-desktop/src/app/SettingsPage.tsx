import { useEffect, useState, type ReactNode } from 'react';
import {
  Button,
  cn,
  Icon,
  IconButton,
  Input,
  Select,
  Switch,
  type IconName,
} from '../design-system';
import {
  AGENT_LABELS,
  DEFAULT_INCLUDE_GLOBS,
  type AppRunScript,
  type AppState,
  type PromptKind,
  type Repo,
  type RepoConfig,
  type RepoConfigSource,
  type RepoPrompts,
  type RepoScripts,
  type Skill,
} from '../shared/model';
import { api } from './bridge';
import { DRAG_REGION, TRAFFIC_LIGHT_GUTTER } from './layout';
import { Row, TextSetting } from './settings/controls';
import { SETTINGS_SECTIONS } from './settings/layout';
import {
  SettingsSearchResults,
  SettingsSectionBody,
} from './settings/SettingsSections';
import { toast } from './ui/toast';
import { setUi, useUi } from './ui-store';

const SCRIPT_TEXTAREA_CLASS =
  'resize-y rounded-sm border border-border-2 bg-inset px-2.5 py-2 font-mono text-xs text-fg-1 outline-none focus:border-accent-border';

const SCRIPT_FIELDS: {
  key: 'setup' | 'archive';
  label: string;
  hint: string;
}[] = [
  {
    key: 'setup',
    label: 'Setup script',
    hint: 'Runs in each new workspace, e.g. npm install.',
  },
  {
    key: 'archive',
    label: 'Archive script',
    hint: 'Runs before a workspace is archived.',
  },
];

const PROMPT_FIELDS: { kind: PromptKind; label: string; hint: string }[] = [
  {
    kind: 'general',
    label: 'General',
    hint: 'Added to every chat in this repository.',
  },
  {
    kind: 'code_review',
    label: 'Code review',
    hint: 'Added when you press Review.',
  },
  {
    kind: 'create_pr',
    label: 'Create pull request',
    hint: 'Added when the agent is asked to open a pull request.',
  },
];

const PICK_SKILL = '';

function reviewSkillPrompt(skill: string): string {
  return `Use the ${skill} skill to review these changes.`;
}

function skillLabel(skill: Skill): string {
  const agents = skill.agents.map((agent) => AGENT_LABELS[agent]).join(' · ');
  return `${skill.name} (${agents})`;
}

function filledPrompts(prompts: RepoPrompts): RepoPrompts {
  return Object.fromEntries(
    Object.entries(prompts).filter(([, text]) => text?.trim()),
  );
}

function ReviewSkillPicker({
  state,
  repo,
  onPick,
}: {
  state: AppState;
  repo: Repo;
  onPick: (skill: string) => void;
}) {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [picked, setPicked] = useState<Skill | null>(null);
  useEffect(() => {
    void api.listSkills(repo.id).then(setSkills);
  }, [repo.id]);
  const { reviewModel, defaultAgent } = state.settings;
  const reviewAgent = reviewModel?.agent ?? defaultAgent;
  if (!skills.length) return null;
  return (
    <div className="flex flex-col gap-1">
      <Select
        ariaLabel="Review skill"
        className="w-72"
        options={[
          { value: PICK_SKILL, label: 'Use a skill…' },
          ...skills.map((skill) => ({
            value: skill.name,
            label: skillLabel(skill),
          })),
        ]}
        value={picked?.name ?? PICK_SKILL}
        onChange={(name) => {
          const skill = skills.find((entry) => entry.name === name) ?? null;
          setPicked(skill);
          if (skill) onPick(skill.name);
        }}
      />
      {picked && !picked.agents.includes(reviewAgent) ? (
        <span className="text-xs text-warning-text">
          Reviews run on {AGENT_LABELS[reviewAgent]}, which doesn't have the{' '}
          {picked.name} skill.
        </span>
      ) : null}
    </div>
  );
}

function RepoPromptSettings({ state, repo }: { state: AppState; repo: Repo }) {
  const saved = repo.prompts ?? {};
  const [prompts, setPrompts] = useState<RepoPrompts>(saved);
  const savedJson = JSON.stringify(saved);
  useEffect(() => setPrompts(JSON.parse(savedJson)), [repo.id, savedJson]);
  const dirty =
    JSON.stringify(filledPrompts(prompts)) !==
    JSON.stringify(filledPrompts(saved));
  return (
    <div className="border-b border-border-1 py-4">
      <div className="text-sm font-medium text-fg-1">Prompts</div>
      <p className="mt-0.5 mb-3 text-xs text-fg-3">
        Extra instructions for the agent. A{' '}
        <span className="font-mono">[prompts]</span> entry in the repository's
        settings file replaces the matching one here.
      </p>
      <div className="flex flex-col gap-3">
        {PROMPT_FIELDS.map((field) => (
          <div key={field.kind} className="flex flex-col gap-1">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-fg-2">
                {field.label}
              </span>
              <textarea
                aria-label={`${field.label} prompt`}
                value={prompts[field.kind] ?? ''}
                rows={2}
                placeholder={field.hint}
                className="resize-y rounded-sm border border-border-2 bg-inset px-2.5 py-2 text-xs text-fg-1 outline-none focus:border-accent-border"
                onChange={(event) =>
                  setPrompts({ ...prompts, [field.kind]: event.target.value })
                }
              />
            </label>
            {field.kind === 'code_review' ? (
              <ReviewSkillPicker
                state={state}
                repo={repo}
                onPick={(skill) =>
                  setPrompts({
                    ...prompts,
                    code_review: reviewSkillPrompt(skill),
                  })
                }
              />
            ) : null}
          </div>
        ))}
        <div>
          <Button
            size="sm"
            variant="primary"
            disabled={!dirty}
            onClick={async () => {
              await api.updateRepo(repo.id, {
                prompts: filledPrompts(prompts),
              });
              toast('Prompts saved', 'success');
            }}
          >
            Save prompts
          </Button>
        </div>
      </div>
    </div>
  );
}

function PoolSizeSetting({ repo }: { repo: Repo }) {
  const saved = String(repo.worktreePoolSize ?? 0);
  const [draft, setDraft] = useState(saved);
  useEffect(() => setDraft(saved), [repo.id, saved]);
  return (
    <Input
      aria-label="Worktree pool size"
      className="w-20"
      type="number"
      min={0}
      step={1}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        const size = Number(draft);
        if (draft === saved || !Number.isInteger(size) || size < 0)
          return setDraft(saved);
        void api.updateRepo(repo.id, { worktreePoolSize: size });
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
      }}
    />
  );
}

function IncludeFilesSettings({ repo }: { repo: Repo }) {
  const saved = repo.fileIncludeGlobs || DEFAULT_INCLUDE_GLOBS;
  const [globs, setGlobs] = useState(saved);
  useEffect(() => setGlobs(saved), [repo.id, saved]);
  return (
    <div className="border-b border-border-1 py-4">
      <div className="text-sm font-medium text-fg-1">Files to copy</div>
      <p className="mt-0.5 mb-3 text-xs text-fg-3">
        Gitignored files to copy from the repository folder into each new
        workspace. One per line: a file name like{' '}
        <span className="font-mono">config/secrets.json</span> or a pattern like{' '}
        <span className="font-mono">.env*</span>, in .gitignore syntax. A{' '}
        <span className="font-mono">.worktreeinclude</span> file, or{' '}
        <span className="font-mono">file_include_globs</span> in the
        repository's settings file, replaces this list.
      </p>
      <div className="flex flex-col gap-3">
        <textarea
          aria-label="Files to copy"
          value={globs}
          rows={3}
          className={SCRIPT_TEXTAREA_CLASS}
          onChange={(event) => setGlobs(event.target.value)}
        />
        <div>
          <Button
            size="sm"
            variant="primary"
            disabled={globs === saved}
            onClick={async () => {
              await api.updateRepo(repo.id, { fileIncludeGlobs: globs });
              toast('Files to copy saved', 'success');
            }}
          >
            Save files
          </Button>
        </div>
      </div>
    </div>
  );
}

const SOURCE_NOTICE: Record<RepoConfigSource, string | null> = {
  app: null,
  'korev.json':
    'This repository has a korev.json. Its scripts replace the ones below.',
  'settings.toml':
    'This repository has .korev/settings.toml. Its scripts, run scripts, preview URLs, prompts and git options replace the ones below.',
  conductor:
    "This repository has Conductor's .conductor/settings.toml and no .korev/settings.toml. Its scripts, run scripts, preview URLs, prompts and git options replace the ones below.",
};

function ConfigSourceNotice({ repo }: { repo: Repo }) {
  const [config, setConfig] = useState<RepoConfig | null>(null);
  useEffect(() => {
    void api.repoConfig(repo.id).then(setConfig);
  }, [repo.id, repo.scripts]);
  const notice = config ? SOURCE_NOTICE[config.source] : null;
  if (!config || !notice) return null;
  return (
    <div className="mb-3 rounded-md bg-accent-subtle px-3 py-2 text-xs text-accent-text">
      <p className="m-0">{notice}</p>
      {config.runScripts.length ? (
        <p className="m-0 mt-1 font-mono">
          Run scripts:{' '}
          {config.runScripts
            .map(
              (script) => `${script.id}${script.isDefault ? ' (default)' : ''}`,
            )
            .join(', ')}
        </p>
      ) : null}
    </div>
  );
}

function runScriptsProblem(scripts: AppRunScript[]): string | null {
  const names = scripts.map((script) => script.name.trim());
  if (scripts.some((script, index) => script.command.trim() && !names[index]))
    return 'Give every run script a name.';
  if (new Set(names).size !== names.length)
    return 'Run script names must be different.';
  return null;
}

function RunScriptsEditor({
  scripts,
  onChange,
}: {
  scripts: AppRunScript[];
  onChange: (scripts: AppRunScript[]) => void;
}) {
  const change = (index: number, edit: Partial<AppRunScript>) =>
    onChange(
      scripts.map((script, position) =>
        position === index ? { ...script, ...edit } : script,
      ),
    );
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-medium text-fg-2">Run scripts</span>
      <span className="text-xs text-fg-3">
        The first one runs on ⌘R. Pick another from the Run tab.
      </span>
      {scripts.map((script, index) => (
        <div key={index} className="flex items-start gap-2">
          <Input
            aria-label="Run script name"
            className="w-36"
            mono
            value={script.name}
            placeholder="frontend"
            onChange={(event) => change(index, { name: event.target.value })}
          />
          <textarea
            aria-label="Run script command"
            value={script.command}
            rows={1}
            placeholder="npm run dev -- --port $KOREV_PORT"
            className={cn(SCRIPT_TEXTAREA_CLASS, 'flex-1')}
            onChange={(event) => change(index, { command: event.target.value })}
          />
          <IconButton
            icon="trash-2"
            label="Remove run script"
            onClick={() =>
              onChange(scripts.filter((_, position) => position !== index))
            }
          />
        </div>
      ))}
      <div>
        <Button
          size="sm"
          variant="secondary"
          icon="plus"
          onClick={() => onChange([...scripts, { name: '', command: '' }])}
        >
          Add run script
        </Button>
      </div>
    </div>
  );
}

function RepoSettings({ state, repo }: { state: AppState; repo: Repo }) {
  const [scripts, setScripts] = useState<RepoScripts>(repo.scripts);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const savedJson = JSON.stringify(repo.scripts);
  useEffect(() => setScripts(JSON.parse(savedJson)), [repo.id, savedJson]);
  const dirty = JSON.stringify(scripts) !== savedJson;
  const problem = runScriptsProblem(scripts.run);
  const workspaceCount = state.workspaces.filter(
    (ws) => ws.repoId === repo.id,
  ).length;
  return (
    <>
      <Row
        title="Path"
        description={<span className="font-mono">{repo.path}</span>}
      >
        <Button
          size="sm"
          variant="secondary"
          icon="copy"
          onClick={() => {
            void navigator.clipboard.writeText(repo.path);
            toast('Path copied');
          }}
        >
          Copy
        </Button>
      </Row>
      <Row
        title="Use spotlight testing"
        description="Shows a Spotlight button in each workspace's Run tab. It mirrors that workspace's tracked changes into this repository's own checkout, for apps you can only run from there."
      >
        <Switch
          checked={repo.spotlightTesting ?? false}
          onChange={(spotlightTesting) =>
            void api.updateRepo(repo.id, { spotlightTesting })
          }
        />
      </Row>
      <Row
        title="Default branch"
        description="New workspaces branch from origin/<default branch>."
      >
        <TextSetting
          value={repo.defaultBranch}
          mono
          onSave={(defaultBranch) =>
            void api.updateRepo(repo.id, { defaultBranch })
          }
        />
      </Row>
      <Row
        title="Worktree pool"
        description="How many worktrees to keep and reuse for new workspaces. A reused worktree keeps its gitignored files, such as node_modules, so setup is fast. Archiving a workspace frees its worktree instead of deleting it. 0 creates a new worktree for each workspace. worktree_pool_size in the repository's settings file replaces this number."
      >
        <PoolSizeSetting repo={repo} />
      </Row>
      <IncludeFilesSettings repo={repo} />
      <div className="py-4">
        <div className="text-sm font-medium text-fg-1">Scripts</div>
        <p className="mt-0.5 mb-3 text-xs text-fg-3">
          A <span className="font-mono">.korev/settings.toml</span> (or{' '}
          <span className="font-mono">korev.json</span>) in the repository
          overrides these. Scripts get KOREV_WORKSPACE_NAME,
          KOREV_WORKSPACE_PATH, KOREV_ROOT_PATH, KOREV_DEFAULT_BRANCH,
          KOREV_WORKSPACE_ID and KOREV_PORT (the first of 10 ports).
        </p>
        <ConfigSourceNotice repo={repo} />
        <div className="flex flex-col gap-3">
          {SCRIPT_FIELDS.map((field) => (
            <label key={field.key} className="flex flex-col gap-1">
              <span className="text-xs font-medium text-fg-2">
                {field.label}
              </span>
              <textarea
                aria-label={field.label}
                value={scripts[field.key]}
                rows={2}
                placeholder={field.hint}
                className={SCRIPT_TEXTAREA_CLASS}
                onChange={(event) =>
                  setScripts({ ...scripts, [field.key]: event.target.value })
                }
              />
            </label>
          ))}
          <RunScriptsEditor
            scripts={scripts.run}
            onChange={(run) => setScripts({ ...scripts, run })}
          />
          <label className="flex items-center gap-3 text-sm text-fg-2">
            <Switch
              checked={scripts.runMode === 'nonconcurrent'}
              onChange={(nonconcurrent) =>
                setScripts({
                  ...scripts,
                  runMode: nonconcurrent ? 'nonconcurrent' : 'concurrent',
                })
              }
            />
            Stop other workspaces' run scripts when one starts
          </label>
          <div className="flex items-center gap-3">
            <Button
              size="sm"
              variant="primary"
              disabled={!dirty || problem !== null}
              onClick={async () => {
                await api.updateRepoScripts(repo.id, {
                  ...scripts,
                  run: scripts.run.map((script) => ({
                    ...script,
                    name: script.name.trim(),
                  })),
                });
                toast('Scripts saved', 'success');
              }}
            >
              Save scripts
            </Button>
            {problem ? (
              <span className="text-xs text-danger-text">{problem}</span>
            ) : null}
          </div>
        </div>
      </div>
      <RepoPromptSettings state={state} repo={repo} />
      <Row
        title="Remove repository"
        description={`This deletes its ${workspaceCount} workspace${workspaceCount === 1 ? '' : 's'} and their chats. The repository folder itself stays.`}
      >
        {confirmRemove ? (
          <div className="flex gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setConfirmRemove(false)}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={async () => {
                await api.removeRepo(repo.id);
                setUi({ page: { kind: 'settings', section: 'general' } });
              }}
            >
              Remove
            </Button>
          </div>
        ) : (
          <Button
            size="sm"
            variant="danger"
            onClick={() => setConfirmRemove(true)}
          >
            Remove
          </Button>
        )}
      </Row>
    </>
  );
}

function NavButton({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: IconName;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex h-7 w-full cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-2 text-left text-sm text-fg-2 hover:bg-hover hover:text-fg-1',
        active && 'bg-active text-fg-1',
      )}
      onClick={onClick}
    >
      <Icon name={icon} size={14} className="text-fg-3" />
      <span className="truncate">{label}</span>
    </button>
  );
}

function isTextField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
  );
}

export function SettingsPage({
  state,
  section,
}: {
  state: AppState;
  section: string;
}) {
  const sidebar = useUi((ui) => ui.sidebar);
  const [query, setQuery] = useState('');
  const searching = query.trim() !== '';
  const repo = section.startsWith('repo:')
    ? state.repos.find((entry) => `repo:${entry.id}` === section)
    : null;
  const current =
    SETTINGS_SECTIONS.find((entry) => entry.id === section) ??
    (repo ? null : SETTINGS_SECTIONS[0]);
  const go = (id: string) => {
    setQuery('');
    setUi({ page: { kind: 'settings', section: id } });
  };

  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isTextField(event.target)) {
        setUi({ page: { kind: 'workspace' } });
      }
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, []);

  let body: ReactNode = null;
  if (searching) body = <SettingsSearchResults query={query} state={state} />;
  else if (repo) body = <RepoSettings state={state} repo={repo} />;
  else if (current)
    body = <SettingsSectionBody section={current} state={state} />;

  const title = repo ? repo.name : current?.label;

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div
        className={cn(
          'flex h-11 flex-none items-center border-b border-border-1 px-4',
          DRAG_REGION,
          !sidebar && TRAFFIC_LIGHT_GUTTER,
        )}
      >
        <span className="text-sm font-semibold text-fg-1">Settings</span>
      </div>
      <div className="flex min-h-0 flex-1">
        <nav
          aria-label="Settings sections"
          className="flex w-56 flex-none flex-col gap-0.5 overflow-y-auto border-r border-border-1 p-2"
        >
          <Input
            icon="search"
            type="search"
            aria-label="Search settings"
            placeholder="Search settings"
            className="mb-2"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {SETTINGS_SECTIONS.map((entry) => (
            <NavButton
              key={entry.id}
              active={!searching && current?.id === entry.id}
              icon={entry.icon}
              label={entry.label}
              onClick={() => go(entry.id)}
            />
          ))}
          <div className="mt-4 mb-1 px-2 type-overline text-fg-4">
            Repositories
          </div>
          {state.repos.map((entry) => (
            <NavButton
              key={entry.id}
              active={!searching && repo?.id === entry.id}
              icon="folder-git-2"
              label={entry.name}
              onClick={() => go(`repo:${entry.id}`)}
            />
          ))}
        </nav>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[720px] px-8 py-8">
            <h1 className="m-0 mb-4 type-h2 text-fg-1">
              {searching ? 'Search results' : title}
            </h1>
            {body}
          </div>
        </div>
      </div>
    </div>
  );
}
