import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  Badge,
  Button,
  cn,
  Dialog,
  Icon,
  IconButton,
  Input,
  Select,
  Switch,
} from '../../design-system';
import {
  AGENT_LABELS,
  DEFAULT_INCLUDE_GLOBS,
  type AppState,
  type BranchPrefix,
  type PromptKind,
  type Repo,
  type RunScript,
  type Skill,
} from '../../shared/model';
import {
  FILE_LAYERS,
  repoSettingValue,
  type RepoLayer,
  type RepoSettingKey,
  type RepoSettingValues,
  type RepoSettingsPatch,
  type RepoSettingsTarget,
  type RepoSettingsView,
} from '../../shared/repo-settings';
import { openSettings } from '../actions';
import { useUi } from '../ui-store';
import { api } from '../bridge';
import { Menu } from '../ui/Menu';
import { reportFailure, toast } from '../ui/toast';
import { Row, TextSetting } from './controls';
import { REPOSITORIES_PAGE } from './pages';

const SETTINGS_FILE = '.korev/settings.toml';

const AGENT_REVIEW_HELP =
  'After a build from an approved plan, a second agent reviews the branch on the Review model and sends blocking findings back, up to 2 rounds. Starts with the next plan you approve. Uses tokens on that account. To try it alone, use Save on this Mac or .korev/settings.local.toml.';

const TEXTAREA_CLASS =
  'w-full resize-y rounded-sm border border-border-2 bg-inset px-2.5 py-2 font-mono text-xs text-fg-1 outline-none focus:border-accent-border read-only:text-fg-3';

const LAYER_LABELS: Record<RepoLayer, string> = {
  default: 'Default',
  global: 'Global',
  app: 'This Mac',
  'settings.toml': 'settings.toml',
  'settings.local.toml': 'settings.local.toml',
  conductor: '.conductor',
};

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
  {
    kind: 'fix_errors',
    label: 'Fix errors',
    hint: 'Added when you press Fix errors.',
  },
  {
    kind: 'resolve_merge_conflicts',
    label: 'Resolve conflicts',
    hint: 'Added when you press Resolve conflicts.',
  },
  {
    kind: 'rename_branch',
    label: 'Name workspaces',
    hint: 'Added to the prompt that names a workspace from its task.',
  },
  {
    kind: 'address_review',
    label: 'Address review',
    hint: 'Added to the review comments that Keep PRs ready sends.',
  },
];

const BRANCH_PREFIX_OPTIONS: { value: BranchPrefix['type']; label: string }[] =
  [
    { value: 'github', label: 'GitHub username' },
    { value: 'none', label: 'No prefix' },
    { value: 'custom', label: 'Custom' },
  ];

const PICK_SKILL = '';

type Pair = [string, string];

interface FieldState<T> {
  value: T;
  layer: RepoLayer;
  readOnly: boolean;
  onChange: (value: T) => void;
}

function reviewSkillPrompt(skill: string): string {
  return `Use the ${skill} skill to review these changes.`;
}

function skillLabel(skill: Skill): string {
  const agents = skill.agents.map((agent) => AGENT_LABELS[agent]).join(' · ');
  return `${skill.name} (${agents})`;
}

function runScriptsProblem(scripts: RunScript[] | undefined): string | null {
  if (!scripts) return null;
  const names = scripts.map((script) => script.id.trim());
  if (scripts.some((script, index) => script.command.trim() && !names[index]))
    return 'Give every run script a name.';
  if (new Set(names).size !== names.length)
    return 'Run script names must be different.';
  return null;
}

function runScriptsFromPairs(pairs: Pair[]): RunScript[] {
  return pairs.map(([id, command], index) => ({
    id,
    command,
    cwd: null,
    isDefault: index === 0,
  }));
}

export function useRepoSettingsView(repo: Repo) {
  const [view, setView] = useState<RepoSettingsView | null>(null);
  const reload = useCallback(
    () => void api.repoConfig(repo.id).then(setView),
    [repo.id],
  );
  const savedJson = JSON.stringify(repo);
  useEffect(reload, [reload, savedJson]);
  return [view, reload] as const;
}

function SourceBadge({
  layer,
  onOpen,
  onReset,
}: {
  layer: RepoLayer;
  onOpen: () => void;
  onReset: () => void;
}) {
  return (
    <span className="ml-2 inline-flex items-center gap-1.5 align-middle">
      <Badge tone={FILE_LAYERS.includes(layer) ? 'accent' : 'neutral'}>
        {LAYER_LABELS[layer]}
      </Badge>
      {FILE_LAYERS.includes(layer) ? (
        <button
          type="button"
          className="text-2xs text-accent-text hover:underline"
          onClick={onOpen}
        >
          Open file
        </button>
      ) : null}
      {layer === 'app' ? (
        <button
          type="button"
          className="text-2xs text-fg-3 hover:text-fg-1 hover:underline"
          onClick={onReset}
        >
          Reset
        </button>
      ) : null}
    </span>
  );
}

function RepoField<T>({
  title,
  description,
  wide,
  field,
  badge,
  children,
}: {
  title: string;
  description?: ReactNode;
  wide?: boolean;
  field: FieldState<T>;
  badge: ReactNode;
  children: ReactNode;
}) {
  const heading = (
    <div className="min-w-0 flex-1">
      <div className="text-sm font-medium text-fg-1">
        {title}
        {badge}
      </div>
      {description ? (
        <div className="mt-0.5 text-xs text-fg-3">{description}</div>
      ) : null}
      {field.readOnly ? (
        <div className="mt-0.5 text-xs text-fg-4">
          Set in {LAYER_LABELS[field.layer]}. Edit the file to change it.
        </div>
      ) : null}
    </div>
  );
  if (wide)
    return (
      <div className="flex flex-col gap-2 border-b border-border-1 py-4 last:border-b-0">
        {heading}
        {children}
      </div>
    );
  return (
    <div className="flex items-start gap-6 border-b border-border-1 py-4 last:border-b-0">
      {heading}
      <div className="flex-none">{children}</div>
    </div>
  );
}

function GroupTitle({ children }: { children: ReactNode }) {
  return (
    <h3 className="mt-6 mb-1 type-overline text-fg-4 first:mt-0">{children}</h3>
  );
}

function TextArea({
  field,
  label,
  placeholder,
  rows = 2,
}: {
  field: FieldState<string>;
  label: string;
  placeholder?: string;
  rows?: number;
}) {
  return (
    <textarea
      aria-label={label}
      value={field.value}
      readOnly={field.readOnly}
      rows={rows}
      placeholder={placeholder}
      className={TEXTAREA_CLASS}
      onChange={(event) => field.onChange(event.target.value)}
    />
  );
}

function PairsEditor({
  pairs,
  readOnly,
  keyLabel,
  valueLabel,
  keyPlaceholder,
  valuePlaceholder,
  addLabel,
  onChange,
}: {
  pairs: Pair[];
  readOnly: boolean;
  keyLabel: string;
  valueLabel: string;
  keyPlaceholder: string;
  valuePlaceholder: string;
  addLabel: string;
  onChange: (pairs: Pair[]) => void;
}) {
  const [rows, setRows] = useState(pairs);
  const pairsJson = JSON.stringify(pairs);
  useEffect(() => setRows(JSON.parse(pairsJson)), [pairsJson]);
  const change = (next: Pair[]) => {
    setRows(next);
    onChange(next);
  };
  const edit = (index: number, pair: Pair) =>
    change(rows.map((row, position) => (position === index ? pair : row)));
  return (
    <div className="flex flex-col gap-1.5">
      {rows.map(([key, value], index) => (
        <div key={index} className="flex items-start gap-2">
          <Input
            aria-label={keyLabel}
            className="w-44"
            mono
            readOnly={readOnly}
            value={key}
            placeholder={keyPlaceholder}
            onChange={(event) => edit(index, [event.target.value, value])}
          />
          <textarea
            aria-label={valueLabel}
            value={value}
            readOnly={readOnly}
            rows={1}
            placeholder={valuePlaceholder}
            className={cn(TEXTAREA_CLASS, 'flex-1')}
            onChange={(event) => edit(index, [key, event.target.value])}
          />
          {readOnly ? null : (
            <IconButton
              icon="trash-2"
              label={`Remove ${keyLabel.toLowerCase()}`}
              onClick={() =>
                change(rows.filter((_, position) => position !== index))
              }
            />
          )}
        </div>
      ))}
      {readOnly ? null : (
        <div>
          <Button
            size="sm"
            variant="secondary"
            icon="plus"
            onClick={() => change([...rows, ['', '']])}
          >
            {addLabel}
          </Button>
        </div>
      )}
    </div>
  );
}

function SwitchField({ field }: { field: FieldState<boolean> }) {
  return (
    <Switch
      checked={field.value}
      disabled={field.readOnly}
      onChange={field.onChange}
    />
  );
}

function PoolSizeInput({ field }: { field: FieldState<number> }) {
  return (
    <Input
      aria-label="Worktree pool size"
      className="w-20"
      type="number"
      min={0}
      step={1}
      readOnly={field.readOnly}
      value={String(field.value)}
      onChange={(event) => {
        const size = Number(event.target.value);
        if (Number.isInteger(size) && size >= 0) field.onChange(size);
      }}
    />
  );
}

function BranchPrefixInput({ field }: { field: FieldState<BranchPrefix> }) {
  const prefix = field.value;
  return (
    <div className="flex items-center gap-2">
      <Select
        ariaLabel="Branch prefix"
        className="w-44"
        disabled={field.readOnly}
        options={BRANCH_PREFIX_OPTIONS}
        value={prefix.type}
        onChange={(type) =>
          field.onChange({ ...prefix, type: type as BranchPrefix['type'] })
        }
      />
      {prefix.type === 'custom' ? (
        <Input
          aria-label="Custom branch prefix"
          className="w-36"
          mono
          readOnly={field.readOnly}
          value={prefix.value}
          placeholder="agent"
          onChange={(event) =>
            field.onChange({ ...prefix, value: event.target.value })
          }
        />
      ) : null}
    </div>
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

function KorevJsonBanner({
  repo,
  onConverted,
}: {
  repo: Repo;
  onConverted: () => void;
}) {
  return (
    <div className="mb-4 flex items-center gap-3 rounded-md bg-warning-subtle px-3 py-2 text-xs text-warning-text">
      <Icon name="triangle-alert" size={14} />
      <p className="m-0 flex-1">
        Korev no longer reads <span className="font-mono">korev.json</span>.
        Convert it to <span className="font-mono">{SETTINGS_FILE}</span>, then
        delete it.
      </p>
      <Button
        size="sm"
        variant="secondary"
        onClick={async () => {
          const result = await api.convertKorevJson(repo.id);
          if (!reportFailure(result)) return;
          toast(
            `Wrote ${SETTINGS_FILE}. You can delete korev.json.`,
            'success',
          );
          onConverted();
        }}
      >
        Convert to {SETTINGS_FILE}
      </Button>
    </div>
  );
}

function SaveButton({
  disabled,
  onSave,
}: {
  disabled: boolean;
  onSave: (target: RepoSettingsTarget) => void;
}) {
  return (
    <div className="flex items-center">
      <Button
        size="sm"
        variant="primary"
        className="rounded-r-none"
        disabled={disabled}
        onClick={() => onSave('app')}
      >
        Save on this Mac
      </Button>
      <Menu
        label="Save options"
        align="right"
        items={[
          {
            id: 'file',
            label: `Save to ${SETTINGS_FILE}`,
            onSelect: () => onSave('file'),
          },
        ]}
        trigger={({ toggle }) => (
          <Button
            size="sm"
            variant="primary"
            className="-ml-px rounded-l-none px-1.5"
            aria-label="More save options"
            disabled={disabled}
            onClick={toggle}
          >
            <Icon name="chevron-down" size={13} />
          </Button>
        )}
      />
    </div>
  );
}

function SaveBar({
  problem,
  onDiscard,
  onSave,
}: {
  problem: string | null;
  onDiscard: () => void;
  onSave: (target: RepoSettingsTarget) => void;
}) {
  return (
    <div className="sticky bottom-0 mt-4 flex items-center gap-3 border-t border-border-1 bg-app py-3">
      <span
        className={cn(
          'flex-1 text-xs',
          problem ? 'text-danger-text' : 'text-fg-3',
        )}
      >
        {problem ?? 'Unsaved changes'}
      </span>
      <Button size="sm" variant="ghost" onClick={onDiscard}>
        Discard
      </Button>
      <SaveButton disabled={problem !== null} onSave={onSave} />
    </div>
  );
}

function CommentsDialog({
  open,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title={`Rewrite ${SETTINGS_FILE}?`}
      description="The file has comments. Korev rewrites the whole file when it saves, so the comments are removed."
      footer={
        <>
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="primary" onClick={onConfirm}>
            Save anyway
          </Button>
        </>
      }
    />
  );
}

function RemoveRepository({ state, repo }: { state: AppState; repo: Repo }) {
  const [confirmRemove, setConfirmRemove] = useState(false);
  const workspaceCount = state.workspaces.filter(
    (ws) => ws.repoId === repo.id,
  ).length;
  return (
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
              openSettings(REPOSITORIES_PAGE);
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
  );
}

export function RepoSettings({ state, repo }: { state: AppState; repo: Repo }) {
  const [view, reload] = useRepoSettingsView(repo);
  const newUi = useUi((ui) => ui.newUi);
  const [draft, setDraft] = useState<RepoSettingsPatch>({});
  const [confirmComments, setConfirmComments] = useState(false);
  useEffect(() => setDraft({}), [repo.id]);
  if (!view) return null;

  const field = <K extends RepoSettingKey>(
    key: K,
  ): FieldState<RepoSettingValues[K]> => ({
    value:
      key in draft
        ? (draft[key] as RepoSettingValues[K])
        : repoSettingValue(view, key),
    layer: view.sources[key],
    readOnly: FILE_LAYERS.includes(view.sources[key]),
    onChange: (value) => setDraft((current) => ({ ...current, [key]: value })),
  });

  const badge = (key: RepoSettingKey) => (
    <SourceBadge
      layer={view.sources[key]}
      onOpen={() => void api.openRepoSettingsFile(repo.id, view.sources[key])}
      onReset={() => void api.saveRepoSettings(repo.id, { [key]: null }, 'app')}
    />
  );

  const save = async (target: RepoSettingsTarget) => {
    setConfirmComments(false);
    const result = await api.saveRepoSettings(repo.id, draft, target);
    if (!reportFailure(result)) return;
    setDraft({});
    reload();
    toast(
      target === 'file'
        ? 'Saved. Commit it to share with your team.'
        : 'Saved on this Mac.',
      'success',
    );
  };

  const requestSave = (target: RepoSettingsTarget) => {
    if (target === 'file' && view.commentsInSettingsFile)
      return setConfirmComments(true);
    void save(target);
  };

  const runScripts = field('runScripts');
  const environment = field('environment');
  const previewUrls = field('previewUrls');
  const fileIncludeGlobs = field('fileIncludeGlobs');
  const codeReview = field('prompts.code_review');
  const dirty = Object.keys(draft).length > 0;

  return (
    <>
      {view.korevJson ? (
        <KorevJsonBanner repo={repo} onConverted={reload} />
      ) : null}

      <GroupTitle>General</GroupTitle>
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
      <RepoField
        title="Use spotlight testing"
        description="Shows a Spotlight button in each workspace's Run tab. It mirrors that workspace's tracked changes into this repository's own checkout, for apps you can only run from there."
        field={field('spotlightTesting')}
        badge={badge('spotlightTesting')}
      >
        <SwitchField field={field('spotlightTesting')} />
      </RepoField>
      <RepoField
        title="Agent review"
        description={AGENT_REVIEW_HELP}
        field={field('agentReview')}
        badge={badge('agentReview')}
      >
        <SwitchField field={field('agentReview')} />
      </RepoField>
      {newUi ? null : (
        <RepoField
          title="Check command"
          description="Runs in the workspace before each agent review round, e.g. npm test. When it fails, the builder gets the end of its output and fixes it, up to 3 times. Twenty-minute limit."
          wide
          field={field('check')}
          badge={badge('check')}
        >
          <TextArea label="Check command" field={field('check')} />
        </RepoField>
      )}

      <GroupTitle>New workspaces</GroupTitle>
      <RepoField
        title="Files to copy"
        description="Gitignored files to copy from the repository folder into each new workspace. One per line, in .gitignore syntax. A .worktreeinclude file replaces this list."
        wide
        field={fileIncludeGlobs}
        badge={badge('fileIncludeGlobs')}
      >
        <TextArea
          label="Files to copy"
          rows={3}
          placeholder={DEFAULT_INCLUDE_GLOBS}
          field={{
            ...fileIncludeGlobs,
            value: fileIncludeGlobs.value ?? '',
            onChange: (globs) => fileIncludeGlobs.onChange(globs || null),
          }}
        />
      </RepoField>
      <RepoField
        title="Worktree pool"
        description="How many worktrees to keep and reuse for new workspaces. A reused worktree keeps its gitignored files, such as node_modules, so setup is fast. 0 creates a new worktree for each workspace."
        field={field('worktreePoolSize')}
        badge={badge('worktreePoolSize')}
      >
        <PoolSizeInput field={field('worktreePoolSize')} />
      </RepoField>
      <RepoField
        title="Setup script"
        description="Runs in each new or restored workspace, e.g. npm install. Scripts get KOREV_WORKSPACE_NAME, KOREV_WORKSPACE_PATH, KOREV_ROOT_PATH, KOREV_DEFAULT_BRANCH, KOREV_WORKSPACE_ID and KOREV_PORT (the first of 10 ports)."
        wide
        field={field('setup')}
        badge={badge('setup')}
      >
        <TextArea label="Setup script" field={field('setup')} />
      </RepoField>
      <RepoField
        title="Run after setup"
        description="Starts the default run script when setup succeeds."
        field={field('autoRunAfterSetup')}
        badge={badge('autoRunAfterSetup')}
      >
        <SwitchField field={field('autoRunAfterSetup')} />
      </RepoField>

      <GroupTitle>Run</GroupTitle>
      <RepoField
        title="Run scripts"
        description="The first one runs on ⌘R. Pick another from the Run tab."
        wide
        field={runScripts}
        badge={badge('runScripts')}
      >
        <PairsEditor
          pairs={runScripts.value.map((script) => [script.id, script.command])}
          readOnly={runScripts.readOnly}
          keyLabel="Run script name"
          valueLabel="Run script command"
          keyPlaceholder="frontend"
          valuePlaceholder="npm run dev -- --port $KOREV_PORT"
          addLabel="Add run script"
          onChange={(pairs) => runScripts.onChange(runScriptsFromPairs(pairs))}
        />
      </RepoField>
      <RepoField
        title="Stop other workspaces' run scripts when one starts"
        field={field('runMode')}
        badge={badge('runMode')}
      >
        <Switch
          checked={field('runMode').value === 'nonconcurrent'}
          disabled={field('runMode').readOnly}
          onChange={(nonconcurrent) =>
            field('runMode').onChange(
              nonconcurrent ? 'nonconcurrent' : 'concurrent',
            )
          }
        />
      </RepoField>
      <RepoField
        title="Environment variables"
        description="Added to the environment of scripts, terminals and agents."
        wide
        field={environment}
        badge={badge('environment')}
      >
        <PairsEditor
          pairs={Object.entries(environment.value)}
          readOnly={environment.readOnly}
          keyLabel="Variable name"
          valueLabel="Variable value"
          keyPlaceholder="API_URL"
          valuePlaceholder="http://localhost:3000"
          addLabel="Add variable"
          onChange={(pairs) =>
            environment.onChange(
              Object.fromEntries(pairs.filter(([name]) => name.trim())),
            )
          }
        />
      </RepoField>
      <RepoField
        title="Preview URLs"
        description="Listed in the Run tab's Open menu. $KOREV_PORT and $((KOREV_PORT + N)) are expanded."
        wide
        field={previewUrls}
        badge={badge('previewUrls')}
      >
        <PairsEditor
          pairs={previewUrls.value.map((preview) => [
            preview.name,
            preview.url,
          ])}
          readOnly={previewUrls.readOnly}
          keyLabel="Preview name"
          valueLabel="Preview URL"
          keyPlaceholder="Web"
          valuePlaceholder="http://localhost:$KOREV_PORT"
          addLabel="Add preview URL"
          onChange={(pairs) =>
            previewUrls.onChange(
              pairs
                .filter(([, url]) => url.trim())
                .map(([name, url]) => ({ name: name || url, url })),
            )
          }
        />
      </RepoField>

      <GroupTitle>Archive</GroupTitle>
      <RepoField
        title="Archive script"
        description="Runs before Korev removes an archived worktree. Five-minute limit."
        wide
        field={field('archive')}
        badge={badge('archive')}
      >
        <TextArea label="Archive script" field={field('archive')} />
      </RepoField>

      <GroupTitle>Git overrides</GroupTitle>
      <RepoField
        title="Branch prefix"
        description="New branches are named <prefix>/<name>."
        field={field('branchPrefix')}
        badge={badge('branchPrefix')}
      >
        <BranchPrefixInput field={field('branchPrefix')} />
      </RepoField>
      <RepoField
        title="Archive on merge"
        description="Archive a workspace when its pull request merges."
        field={field('archiveOnMerge')}
        badge={badge('archiveOnMerge')}
      >
        <SwitchField field={field('archiveOnMerge')} />
      </RepoField>
      <RepoField
        title="Delete branch on archive"
        description="Delete the branch when you archive a workspace and its work is merged."
        field={field('deleteBranchOnArchive')}
        badge={badge('deleteBranchOnArchive')}
      >
        <SwitchField field={field('deleteBranchOnArchive')} />
      </RepoField>

      <GroupTitle>Prompts</GroupTitle>
      {PROMPT_FIELDS.map(({ kind, label, hint }) => {
        const key = `prompts.${kind}` as const;
        return (
          <RepoField
            key={kind}
            title={label}
            wide
            field={field(key)}
            badge={badge(key)}
          >
            <TextArea
              label={`${label} prompt`}
              placeholder={hint}
              field={field(key)}
            />
            {kind === 'code_review' && !codeReview.readOnly ? (
              <ReviewSkillPicker
                state={state}
                repo={repo}
                onPick={(skill) =>
                  codeReview.onChange(reviewSkillPrompt(skill))
                }
              />
            ) : null}
          </RepoField>
        );
      })}

      <GroupTitle>Danger zone</GroupTitle>
      <RemoveRepository state={state} repo={repo} />

      {dirty ? (
        <SaveBar
          problem={runScriptsProblem(draft.runScripts ?? undefined)}
          onDiscard={() => setDraft({})}
          onSave={requestSave}
        />
      ) : null}
      <CommentsDialog
        open={confirmComments}
        onCancel={() => setConfirmComments(false)}
        onConfirm={() => void save('file')}
      />
    </>
  );
}
