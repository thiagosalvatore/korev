import { useEffect, useState } from 'react';
import { Button, cn, Icon, IconButton } from '../design-system';
import {
  AGENT_LABELS,
  type AppState,
  type Repo,
  type WorkspaceSource,
} from '../shared/model';
import {
  createWorkspaces,
  NEW_WORKSPACE_DRAFT_KEY,
  openQueue,
  selectWorkspace,
} from './actions';
import { api } from './bridge';
import { ClaudeAccountMenu } from './chat/ClaudeAccountPicker';
import { Composer } from './chat/Composer';
import {
  createFromLabel,
  CreateFromPicker,
  issuePrompt,
  type CreateFrom,
} from './CreateFromPicker';
import { loadoutChoices, modelChoices, timeAgo } from '../shared/format';
import { useModelChoice } from './hooks';
import { DRAG_REGION, TRAFFIC_LIGHT_GUTTER } from './layout';
import { RepoPicker } from './RepoPicker';
import { AddRepositoryMenu } from './Sidebar';
import { Menu } from './ui/Menu';
import { toast } from './ui/toast';
import { useUi } from './ui-store';

const RECENT_LIMIT = 5;
const PLAN_ACROSS_REPOS = 'Several repositories start with a plan';
const UNATTENDED_WITHOUT_PLAN = 'Unattended tasks start without plan mode';
const QUEUED = 'Added to the unattended queue';

function workspaceSource(
  from: CreateFrom | null,
  baseBranch: string | null,
): WorkspaceSource {
  if (!from) return { kind: 'new', baseBranch };
  if (from.kind === 'branch') return from;
  if (from.kind === 'pr') {
    return {
      kind: 'pr',
      number: from.pr.number,
      branch: from.pr.headRefName,
      baseBranch: from.pr.baseRefName,
    };
  }
  return { kind: 'issue', number: from.issue.number, title: from.issue.title };
}

function useCreateFromShortcut(enabled: boolean, toggle: () => void) {
  useEffect(() => {
    if (!enabled) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'i')
        return;
      event.preventDefault();
      toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled, toggle]);
}

function TargetBranchMenu({
  repo,
  baseBranch,
  onChange,
}: {
  repo: Repo;
  baseBranch: string | null;
  onChange: (branch: string) => void;
}) {
  const [branches, setBranches] = useState<string[]>([]);
  return (
    <Menu
      label="Target branch"
      items={(branches.length ? branches : [repo.defaultBranch]).map(
        (branch) => ({
          id: branch,
          label: branch,
          checked: branch === (baseBranch ?? repo.defaultBranch),
          onSelect: () => onChange(branch),
        }),
      )}
      trigger={({ toggle }) => (
        <button
          type="button"
          aria-label="Target branch"
          title="Start a new branch from this branch. Its pull request targets it too."
          className="flex h-7 cursor-pointer items-center gap-1 rounded-sm border-0 bg-transparent px-1.5 font-mono text-xs whitespace-nowrap text-fg-3 hover:bg-hover hover:text-fg-1"
          onClick={() => {
            if (!branches.length)
              void api.listBranches(repo.id).then(setBranches);
            toggle();
          }}
        >
          <Icon name="git-branch" size={12} />
          new branch off origin/{baseBranch ?? repo.defaultBranch}
        </button>
      )}
    />
  );
}

export function NewWorkspacePage({
  state,
  repoId,
  filled = false,
  unattended: startsUnattended = false,
}: {
  state: AppState;
  repoId: string | null;
  filled?: boolean;
  unattended?: boolean;
}) {
  const sidebar = useUi((ui) => ui.sidebar);
  const onlyRepoId = state.repos.length === 1 ? state.repos[0].id : null;
  const initialRepoId = repoId ?? onlyRepoId;
  const [repoIds, setRepoIds] = useState(initialRepoId ? [initialRepoId] : []);
  const repos = state.repos.filter((entry) => repoIds.includes(entry.id));
  const singleRepo = repos.length === 1 ? repos[0] : null;
  const acrossRepos = repos.length > 1;
  const {
    agent,
    model,
    effort,
    claudeAccount,
    account,
    setEffort,
    choose,
    chooseAccount,
  } = useModelChoice(state);
  const [chosenPlanMode, setPlanMode] = useState(
    state.settings.defaultPlanMode,
  );
  const planMode = chosenPlanMode || acrossRepos;
  const [fast, setFast] = useState(false);
  const [creating, setCreating] = useState(false);
  const [from, setFrom] = useState<CreateFrom | null>(null);
  const [picking, setPicking] = useState(false);
  const [baseBranch, setBaseBranch] = useState<string | null>(null);
  const [keepAfterMerge, setKeepAfterMerge] = useState(false);
  const [unattended, setUnattended] = useState(startsUnattended);
  const [goal, setGoal] = useState(false);
  const queues = unattended && Boolean(singleRepo) && !from;
  useCreateFromShortcut(Boolean(singleRepo), () =>
    setPicking((value) => !value),
  );
  useEffect(() => {
    setFrom(null);
    setPicking(false);
    setBaseBranch(null);
  }, [singleRepo?.id]);
  const recent = state.workspaces
    .filter((ws) => !ws.archivedAt)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, RECENT_LIMIT);

  async function create(text: string | null) {
    if (!repos.length) {
      toast('Choose a repository first');
      return false;
    }
    setCreating(true);
    const prompt =
      from?.kind === 'issue' ? issuePrompt(from.issue, text ?? '') : text;
    const created = await createWorkspaces(
      repos.map((entry) => entry.id),
      prompt
        ? { text: prompt, agent, model, effort, planMode, fast, claudeAccount }
        : null,
      singleRepo ? workspaceSource(from, baseBranch) : undefined,
      keepAfterMerge,
    );
    setCreating(false);
    return created;
  }

  async function queue(text: string) {
    await api.queueUnattended({
      repoId: singleRepo!.id,
      prompt: text,
      goal,
      source: 'new-workspace',
      options: { agent, model, effort, fast, claudeAccount },
      baseBranch,
    });
    toast(QUEUED, 'success');
    return true;
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div
        className={cn(
          'h-11 flex-none',
          DRAG_REGION,
          !sidebar && TRAFFIC_LIGHT_GUTTER,
        )}
      />
      <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 pt-[12vh]">
        <div className="flex w-full max-w-[720px] flex-col gap-4">
          <h1 className="m-0 type-h2 text-fg-1">New workspace</h1>
          <div className="flex flex-wrap items-start gap-2 text-sm text-fg-3">
            <RepoPicker
              state={state}
              selected={repoIds}
              onChange={setRepoIds}
              defaultOpen={!initialRepoId && !filled}
            />
            {singleRepo && !from ? (
              <TargetBranchMenu
                repo={singleRepo}
                baseBranch={baseBranch}
                onChange={setBaseBranch}
              />
            ) : null}
            {singleRepo ? (
              <Button
                size="sm"
                variant={from ? 'secondary' : 'ghost'}
                icon={
                  from?.kind === 'pr'
                    ? 'git-pull-request'
                    : from?.kind === 'issue'
                      ? 'circle-dot'
                      : 'git-branch-plus'
                }
                title="Create from a branch, pull request or issue (⌘I)"
                onClick={() => setPicking((value) => !value)}
              >
                <span className="max-w-64 truncate">
                  {from ? createFromLabel(from) : 'Create from…'}
                </span>
              </Button>
            ) : null}
            {singleRepo && from ? (
              <IconButton
                icon="x"
                label="Clear source"
                size="sm"
                onClick={() => setFrom(null)}
              />
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              icon="pin"
              aria-pressed={keepAfterMerge}
              title="Don't archive this workspace when its pull request merges"
              onClick={() => setKeepAfterMerge((value) => !value)}
            >
              Keep after merge
            </Button>
            {singleRepo && !from ? (
              <Button
                size="sm"
                variant="ghost"
                icon="moon"
                aria-pressed={unattended}
                title="Queue the task. It starts without plan mode or questions and ends in a draft pull request."
                onClick={() => setUnattended((value) => !value)}
              >
                Unattended
              </Button>
            ) : null}
            {queues ? (
              <Button
                size="sm"
                variant="ghost"
                icon="target"
                aria-pressed={goal}
                title="The agent keeps working until it says the task is done"
                onClick={() => setGoal((value) => !value)}
              >
                Goal mode
              </Button>
            ) : null}
            <span className="flex-1" />
            <AddRepositoryMenu
              trigger={(toggle) => (
                <Button
                  size="sm"
                  variant="ghost"
                  icon="folder-plus"
                  onClick={toggle}
                >
                  Add project
                </Button>
              )}
            />
          </div>
          {acrossRepos ? (
            <p className="m-0 text-xs text-fg-3">
              Creates a linked workspace in each repository. One agent reads
              them all and plans. Approving its plan starts each repository's
              lane in its own workspace.
            </p>
          ) : null}
          {picking && singleRepo ? (
            <CreateFromPicker
              repoId={singleRepo.id}
              onClose={() => setPicking(false)}
              onSelect={(source) => {
                setFrom(source);
                setPicking(false);
              }}
            />
          ) : null}
          <Composer
            draftKey={NEW_WORKSPACE_DRAFT_KEY}
            agent={agent}
            models={modelChoices(state, agent, account)}
            loadout={loadoutChoices(state, agent, account)}
            snippets={state.settings.snippets}
            fast={fast}
            repoId={singleRepo?.id ?? null}
            onFastChange={setFast}
            model={model}
            effort={effort}
            planMode={planMode && !queues}
            running={creating}
            workspaceId={null}
            autoFocus={Boolean(initialRepoId) || filled}
            placeholder={
              queues
                ? `Describe a task for ${AGENT_LABELS[agent]}. Enter adds it to the unattended queue, and the box clears for the next one.`
                : `Describe a task for ${AGENT_LABELS[agent]}. Enter creates the workspace and starts it.`
            }
            accountPicker={
              <ClaudeAccountMenu
                agent={agent}
                claudeAccount={claudeAccount}
                settings={state.settings}
                onChange={chooseAccount}
              />
            }
            onModelChange={choose}
            onEffortChange={setEffort}
            onPlanModeChange={
              acrossRepos
                ? () => toast(PLAN_ACROSS_REPOS)
                : queues
                  ? () => toast(UNATTENDED_WITHOUT_PLAN)
                  : setPlanMode
            }
            onSend={(text) => (queues ? queue(text) : create(text))}
          />
          {queues ? (
            <div className="flex items-center gap-2 text-xs text-fg-3">
              {state.unattendedQueue.length} waiting in the unattended queue
              <Button size="sm" variant="ghost" onClick={openQueue}>
                Open the queue
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="ghost"
                icon="plus"
                loading={creating}
                disabled={!repos.length}
                onClick={() => create(null)}
              >
                {from?.kind === 'issue'
                  ? 'Create workspace for this issue'
                  : 'Create empty workspace'}
              </Button>
            </div>
          )}
          {recent.length ? (
            <section aria-label="Recent workspaces" className="mt-6">
              <div className="mb-1.5 type-overline text-fg-4">Recent</div>
              {recent.map((workspace) => (
                <button
                  key={workspace.id}
                  type="button"
                  className="flex h-9 w-full cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-2 text-left text-sm text-fg-2 hover:bg-hover"
                  onClick={() => selectWorkspace(workspace.id)}
                >
                  <Icon name="git-branch" size={13} className="text-fg-4" />
                  <span className="truncate text-fg-1">{workspace.branch}</span>
                  <span className="text-xs text-fg-4">{workspace.name}</span>
                  <span className="flex-1" />
                  <span className="text-xs text-fg-4">
                    {timeAgo(workspace.createdAt)}
                  </span>
                </button>
              ))}
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
