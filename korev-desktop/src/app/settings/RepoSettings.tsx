import {
  useCallback,
  useEffect,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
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
  isCheckList,
  repoSettingValue,
  type RepoLayer,
  type RepoSettingKey,
  type RepoSettingValues,
  type RepoSettingsPatch,
  type RepoSettingsTarget,
} from '../../shared/repo-settings';
import { openSettings } from '../actions';
import { api } from '../bridge';
import { RepoChecks } from '../missions/checks/RepoChecks';
import { Menu } from '../ui/Menu';
import { reportFailure, toast } from '../ui/toast';
import { Row, TextSetting } from './controls';
import { REPOSITORIES_PAGE } from './pages';
import {
  LAYER_NAMES,
  REPO_SECTIONS,
  repoRowText,
  type RepoFieldKey,
  type RepoGroup,
  type RepoLayout,
  type RepoRowId,
  type RepoRowText,
} from './repo-layout';
import { useRepoSettingsView } from './useRepoSettingsView';

const SETTINGS_FILE = '.korev/settings.toml';

const TEXTAREA_CLASS =
  'w-full resize-y rounded-sm border border-border-2 bg-inset px-2.5 py-2 font-mono text-xs text-fg-1 outline-none focus:border-accent-border read-only:text-fg-3';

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

function SourceBadge({
  layer,
  label,
  onOpen,
  onReset,
}: {
  layer: RepoLayer;
  label: string;
  onOpen: () => void;
  onReset: () => void;
}) {
  return (
    <span className="ml-2 inline-flex items-center gap-1.5 align-middle">
      <Badge tone={FILE_LAYERS.includes(layer) ? 'accent' : 'neutral'}>
        {label}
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
          Set in {LAYER_NAMES[field.layer]}. Edit the file to change it.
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

function PoolSizeInput({
  field,
  label,
}: {
  field: FieldState<number>;
  label: string;
}) {
  return (
    <Input
      aria-label={label}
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

function RemoveRepository({
  state,
  repo,
  title,
}: {
  state: AppState;
  repo: Repo;
  title: string;
}) {
  const [confirmRemove, setConfirmRemove] = useState(false);
  const workspaceCount = state.workspaces.filter(
    (ws) => ws.repoId === repo.id,
  ).length;
  return (
    <Row
      title={title}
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
              if (!reportFailure(await api.removeRepo(repo.id))) return;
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

interface RepoForm {
  state: AppState;
  repo: Repo;
  field: <K extends RepoSettingKey>(key: K) => FieldState<RepoSettingValues[K]>;
}

interface RepoControlProps {
  form: RepoForm;
  text: RepoRowText;
}

type RepoControl = ComponentType<RepoControlProps>;

type KeysOf<T> = {
  [K in RepoFieldKey]: RepoSettingValues[K] extends T ? K : never;
}[RepoFieldKey];

function switchFor(key: KeysOf<boolean>): RepoControl {
  return function SwitchControl({ form }) {
    return <SwitchField field={form.field(key)} />;
  };
}

function textFor(key: KeysOf<string>): RepoControl {
  return function TextControl({ form, text }) {
    return <TextArea label={text.title} field={form.field(key)} />;
  };
}

function promptFor(key: `prompts.${PromptKind}`): RepoControl {
  return function PromptControl({ form, text }) {
    return (
      <TextArea
        label={`${text.title} prompt`}
        placeholder={text.placeholder}
        field={form.field(key)}
      />
    );
  };
}

function CodeReviewControl({ form, text }: RepoControlProps) {
  const codeReview = form.field('prompts.code_review');
  const Prompt = CODE_REVIEW_PROMPT;
  return (
    <>
      <Prompt form={form} text={text} />
      {codeReview.readOnly ? null : (
        <ReviewSkillPicker
          state={form.state}
          repo={form.repo}
          onPick={(skill) => codeReview.onChange(reviewSkillPrompt(skill))}
        />
      )}
    </>
  );
}

const CODE_REVIEW_PROMPT = promptFor('prompts.code_review');

function FilesToCopyControl({ form, text }: RepoControlProps) {
  const globs = form.field('fileIncludeGlobs');
  return (
    <TextArea
      label={text.title}
      rows={3}
      placeholder={DEFAULT_INCLUDE_GLOBS}
      field={{
        ...globs,
        value: globs.value ?? '',
        onChange: (value) => globs.onChange(value || null),
      }}
    />
  );
}

function PoolSizeControl({ form, text }: RepoControlProps) {
  return (
    <PoolSizeInput field={form.field('worktreePoolSize')} label={text.title} />
  );
}

function RunScriptsControl({ form }: RepoControlProps) {
  const runScripts = form.field('runScripts');
  return (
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
  );
}

function RunModeControl({ form }: RepoControlProps) {
  const runMode = form.field('runMode');
  return (
    <Switch
      checked={runMode.value === 'nonconcurrent'}
      disabled={runMode.readOnly}
      onChange={(nonconcurrent) =>
        runMode.onChange(nonconcurrent ? 'nonconcurrent' : 'concurrent')
      }
    />
  );
}

function EnvironmentControl({ form }: RepoControlProps) {
  const environment = form.field('environment');
  return (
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
  );
}

function PreviewUrlsControl({ form }: RepoControlProps) {
  const previewUrls = form.field('previewUrls');
  return (
    <PairsEditor
      pairs={previewUrls.value.map((preview) => [preview.name, preview.url])}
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
  );
}

function BranchPrefixControl({ form }: RepoControlProps) {
  return <BranchPrefixInput field={form.field('branchPrefix')} />;
}

function CheckControl({ form, text }: RepoControlProps) {
  const check = form.field('check');
  const checks = form.field('checks').value;
  if (!isCheckList(checks))
    return <TextArea label={text.title} field={check} />;
  return (
    <>
      <TextArea
        label={text.title}
        field={{
          ...check,
          value: checks.map(({ run }) => run).join('\n'),
          readOnly: true,
        }}
      />
      <p className="m-0 text-xs text-fg-4">
        This repository has a list of checks. Change it in the settings of the
        new Korev, or under [[workflow.checks]] in {SETTINGS_FILE}.
      </p>
    </>
  );
}

const CONTROLS: Record<RepoFieldKey, RepoControl> = {
  spotlightTesting: switchFor('spotlightTesting'),
  agentReview: switchFor('agentReview'),
  check: CheckControl,
  fileIncludeGlobs: FilesToCopyControl,
  worktreePoolSize: PoolSizeControl,
  setup: textFor('setup'),
  autoRunAfterSetup: switchFor('autoRunAfterSetup'),
  runScripts: RunScriptsControl,
  runMode: RunModeControl,
  environment: EnvironmentControl,
  previewUrls: PreviewUrlsControl,
  archive: textFor('archive'),
  branchPrefix: BranchPrefixControl,
  archiveOnMerge: switchFor('archiveOnMerge'),
  deleteBranchOnArchive: switchFor('deleteBranchOnArchive'),
  'prompts.general': promptFor('prompts.general'),
  'prompts.code_review': CodeReviewControl,
  'prompts.create_pr': promptFor('prompts.create_pr'),
  'prompts.fix_errors': promptFor('prompts.fix_errors'),
  'prompts.resolve_merge_conflicts': promptFor(
    'prompts.resolve_merge_conflicts',
  ),
  'prompts.rename_branch': promptFor('prompts.rename_branch'),
  'prompts.address_review': promptFor('prompts.address_review'),
};

const NARROW_FIELDS: RepoFieldKey[] = [
  'spotlightTesting',
  'agentReview',
  'worktreePoolSize',
  'autoRunAfterSetup',
  'runMode',
  'branchPrefix',
  'archiveOnMerge',
  'deleteBranchOnArchive',
];

function PathRow({ repo, title }: { repo: Repo; title: string }) {
  return (
    <Row
      title={title}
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
  );
}

function RepoRowView({
  id,
  form,
  layout,
}: {
  id: RepoRowId;
  form: RepoForm;
  layout: RepoLayout;
}) {
  const { state, repo } = form;
  const text = repoRowText(layout, id);
  if (id === 'repoChecks') return <RepoChecks repo={repo} />;
  if (id === 'path') return <PathRow repo={repo} title={text.title} />;
  if (id === 'remove')
    return <RemoveRepository state={state} repo={repo} title={text.title} />;
  if (id === 'defaultBranch')
    return (
      <Row title={text.title} description={text.description}>
        <TextSetting
          value={repo.defaultBranch}
          mono
          onSave={(defaultBranch) =>
            void api.updateRepo(repo.id, { defaultBranch })
          }
        />
      </Row>
    );
  const field = form.field(id);
  if (field.layer === 'default' && layout.onlyWhenSet.includes(id)) return null;
  const badge = layout.badges[field.layer];
  const Control = CONTROLS[id];
  return (
    <RepoField
      title={text.title}
      description={text.description}
      wide={!NARROW_FIELDS.includes(id)}
      field={field}
      badge={
        badge ? (
          <SourceBadge
            layer={field.layer}
            label={badge}
            onOpen={() => void api.openRepoSettingsFile(repo.id, field.layer)}
            onReset={() =>
              void api.saveRepoSettings(repo.id, { [id]: null }, 'app')
            }
          />
        ) : null
      }
    >
      <Control form={form} text={text} />
    </RepoField>
  );
}

function RepoGroupView({
  group,
  form,
  layout,
}: {
  group: RepoGroup;
  form: RepoForm;
  layout: RepoLayout;
}) {
  const rows = group.rows.map((id) => (
    <RepoRowView key={id} id={id} form={form} layout={layout} />
  ));
  if (group.folded)
    return (
      <details className="mt-4">
        <summary className="cursor-pointer text-sm font-medium text-fg-2">
          {group.title}
        </summary>
        {rows}
      </details>
    );
  return (
    <>
      {group.title ? (
        <h3 className={layout.titleClass}>{group.title}</h3>
      ) : null}
      {rows}
    </>
  );
}

export function RepoSettings({
  state,
  repo,
  layout = REPO_SECTIONS,
}: {
  state: AppState;
  repo: Repo;
  layout?: RepoLayout;
}) {
  const [view, reload] = useRepoSettingsView(repo);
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

  const dirty = Object.keys(draft).length > 0;

  return (
    <>
      {view.korevJson ? (
        <KorevJsonBanner repo={repo} onConverted={reload} />
      ) : null}

      {layout.groups.map((group) => (
        <RepoGroupView
          key={group.title ?? group.rows[0]}
          group={group}
          form={{ state, repo, field }}
          layout={layout}
        />
      ))}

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
