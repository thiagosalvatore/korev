import { useState } from 'react';
import { Button, cn, Icon, IconButton, type IconName } from '../design-system';
import {
  keepsPrReady,
  supportsClaudeShip,
  MERGE_STEPS,
  nextPrStep,
  PR_STEPS,
  primaryPr,
  type AppState,
  type PrStatus,
  type PrStep,
  type PrStepTone,
  type Workspace,
  type WorkspaceRuntime,
} from '../shared/model';
import {
  archiveWorkspace,
  claudeShipCommand,
  claudeShipLabel,
  createPr,
  fixErrors,
  mergePr,
  openClaudeShip,
  openIn,
  resolveConflicts,
} from './actions';
import { api } from './bridge';
import {
  groupRepoName,
  loadingPrUrls,
  workspaceLabel,
} from '../shared/workspaces';
import { DRAG_REGION, NO_DRAG, TRAFFIC_LIGHT_GUTTER } from './layout';
import { prIcon } from './Sidebar';
import { useWorkspaceConfig } from './TerminalPanel';
import { Menu, type MenuItem } from './ui/Menu';
import { toast } from './ui/toast';
import { setUi, updateWorkspaceUi, useUi } from './ui-store';

interface NextAction {
  label: string;
  icon: IconName;
  variant: PrStepTone;
  run: () => unknown;
}

const STEP_ICONS: Record<PrStep, IconName> = {
  create: 'git-pull-request-arrow',
  archive: 'archive',
  'resolve-conflicts': 'git-compare-arrows',
  'fix-errors': 'wrench',
  'checks-running': 'loader-circle',
  draft: 'git-pull-request-draft',
  'changes-requested': 'message-square-warning',
  'waiting-for-review': 'clock',
  'stack-blocked': 'layers',
  merge: 'git-merge',
  'merge-partial-stack': 'git-merge',
  'merge-stack': 'git-merge',
};

function stepRun(
  step: PrStep,
  state: AppState,
  workspace: Workspace,
  pr: PrStatus | null,
): () => unknown {
  if (!pr || step === 'create') return () => createPr(state, workspace);
  if (step === 'archive') return () => archiveWorkspace(state, workspace);
  if (step === 'resolve-conflicts')
    return () => resolveConflicts(workspace, pr);
  if (step === 'fix-errors') return () => fixErrors(workspace, pr);
  if (MERGE_STEPS.has(step)) return () => mergePr(workspace, pr);
  return () => void api.openExternal(pr.url);
}

export function nextAction(
  state: AppState,
  workspace: Workspace,
  pr: PrStatus | null,
): NextAction {
  const step = nextPrStep(pr);
  return {
    label: PR_STEPS[step].label,
    icon: STEP_ICONS[step],
    variant: PR_STEPS[step].tone,
    run: stepRun(step, state, workspace, pr),
  };
}

const EDITOR_ICONS: Record<string, IconName> = {
  finder: 'folder',
  terminal: 'square-terminal',
  iterm: 'square-terminal',
  ghostty: 'square-terminal',
  warp: 'square-terminal',
};

export function TargetBranch({ workspace }: { workspace: Workspace }) {
  const [branches, setBranches] = useState<string[]>([]);
  return (
    <Menu
      label="Target branch"
      items={(branches.length ? branches : [workspace.baseBranch]).map(
        (branch) => ({
          id: branch,
          label: branch,
          checked: branch === workspace.baseBranch,
          onSelect: () => void api.setBaseBranch(workspace.id, branch),
        }),
      )}
      trigger={({ toggle }) => (
        <button
          type="button"
          title="Change target branch"
          className="flex cursor-pointer items-center gap-1 rounded-sm border-0 bg-transparent px-1 py-0.5 font-mono text-xs text-fg-4 hover:bg-hover hover:text-fg-1"
          onClick={() => {
            if (!branches.length)
              void api.listBranches(workspace.repoId).then(setBranches);
            toggle();
          }}
        >
          <Icon name="arrow-right" size={12} />
          origin/{workspace.baseBranch}
        </button>
      )}
    />
  );
}

function isOpen(pr: PrStatus): boolean {
  return pr.state === 'OPEN';
}

function openFirst(prs: PrStatus[]): PrStatus[] {
  return [...prs.filter(isOpen), ...prs.filter((entry) => !isOpen(entry))];
}

const STOP_TRACKING_SECTION = 'Wrong pull request?';

function stopTrackingItem(workspace: Workspace, pr: PrStatus): MenuItem {
  return {
    id: 'stop-tracking',
    label: `Stop tracking #${pr.number}`,
    icon: 'unlink',
    danger: true,
    section: STOP_TRACKING_SECTION,
    onSelect: () => void api.untrackPr(workspace.id, pr.url),
  };
}

function prChoices(
  workspace: Workspace,
  pr: PrStatus,
  prs: PrStatus[],
): MenuItem[] {
  if (prs.length < 2) return [];
  return openFirst(prs).map((entry) => {
    const status = prIcon(entry);
    return {
      id: entry.url,
      label: `#${entry.number} ${entry.title}`,
      icon: status.icon,
      iconClassName: status.className,
      section: isOpen(entry) ? undefined : status.label,
      checked: entry.url === pr.url,
      onSelect: () =>
        updateWorkspaceUi(workspace.id, () => ({ prUrl: entry.url })),
    };
  });
}

export function prMenuItems(
  workspace: Workspace,
  pr: PrStatus,
  prs: PrStatus[],
): MenuItem[] {
  return [...prChoices(workspace, pr, prs), stopTrackingItem(workspace, pr)];
}

function PrButton({
  workspace,
  pr,
  prs,
}: {
  workspace: Workspace;
  pr: PrStatus;
  prs: PrStatus[];
}) {
  const open = (
    <Button
      size="sm"
      variant="ghost"
      icon="git-pull-request"
      title="Open PR on GitHub"
      className="rounded-r-none"
      onClick={() => void api.openExternal(pr.url)}
    >
      #{pr.number}
    </Button>
  );
  return (
    <div className="flex items-center">
      {open}
      <Menu
        label="Pull requests"
        align="right"
        items={prMenuItems(workspace, pr, prs)}
        trigger={({ toggle }) => (
          <Button
            size="sm"
            variant="ghost"
            className="-ml-px rounded-l-none px-1.5"
            aria-label="Choose pull request"
            onClick={toggle}
          >
            <Icon name="chevron-down" size={13} />
          </Button>
        )}
      />
    </div>
  );
}

function NextActionButton({
  state,
  workspace,
  pr,
}: {
  state: AppState;
  workspace: Workspace;
  pr: PrStatus | null;
}) {
  const action = nextAction(state, workspace, pr);
  const canShip = supportsClaudeShip(state.agents);
  const shipCommand = claudeShipCommand(state, workspace);
  return (
    <div className="flex items-center">
      <Button
        size="sm"
        variant={action.variant}
        icon={action.icon}
        className={canShip ? 'rounded-r-none' : undefined}
        onClick={action.run}
      >
        {action.label}
      </Button>
      {canShip ? (
        <Menu
          label="More next steps"
          align="right"
          items={[
            {
              id: 'claude-ship',
              label: claudeShipLabel(shipCommand),
              icon: 'square-terminal',
              onSelect: () => openClaudeShip(workspace, shipCommand),
            },
          ]}
          trigger={({ toggle }) => (
            <Button
              size="sm"
              variant={action.variant}
              className="-ml-px rounded-l-none px-1.5"
              aria-label="More next steps"
              onClick={toggle}
            >
              <Icon name="chevron-down" size={13} />
            </Button>
          )}
        />
      ) : null}
    </div>
  );
}

export const UNATTENDED_ICON = 'moon';

function UnattendedPill({ workspace }: { workspace: Workspace }) {
  return (
    <Menu
      label="Unattended mode"
      items={[
        {
          id: 'attended',
          label: 'Attended',
          icon: 'eye',
          onSelect: () => void api.setUnattended(workspace.id, false),
        },
        {
          id: 'once',
          label: 'Unattended, one pass',
          icon: UNATTENDED_ICON,
          checked: !workspace.goal,
          onSelect: () => void api.setUnattended(workspace.id, true, false),
        },
        {
          id: 'goal',
          label: 'Unattended, keep going until done',
          icon: 'repeat',
          checked: Boolean(workspace.goal),
          onSelect: () => void api.setUnattended(workspace.id, true, true),
        },
      ]}
      trigger={({ toggle }) => (
        <button
          type="button"
          title="No questions or plan mode. When the check and agent review pass, the agent opens a draft PR and Korev keeps it ready."
          className="flex h-6 cursor-pointer items-center gap-1.5 rounded-full border border-accent-border bg-accent-subtle px-2.5 text-xs font-medium text-accent-text"
          onClick={toggle}
        >
          <Icon name={UNATTENDED_ICON} size={12} />
          {workspace.goal ? 'Unattended · until done' : 'Unattended'}
        </button>
      )}
    />
  );
}

function AgentReviewMenu({
  workspace,
  runtime,
}: {
  workspace: Workspace;
  runtime: WorkspaceRuntime | undefined;
}) {
  const config = useWorkspaceConfig(workspace);
  const workflow = workspace.workflow;
  const hasPr =
    (runtime?.prs ?? []).some((pr) => pr.state === 'OPEN') ||
    loadingPrUrls(workspace, runtime).length > 0;
  const canRun = !hasPr && (workflow?.stage ?? 'idle') === 'idle';
  const loopOn = Boolean(config?.agentReview || workspace.unattended);
  const unattendedItem: MenuItem = {
    id: 'unattended',
    label: 'Run unattended',
    icon: UNATTENDED_ICON,
    checked: Boolean(workspace.unattended),
    onSelect: () => void api.setUnattended(workspace.id, !workspace.unattended),
  };
  const loopItems: MenuItem[] = [
    {
      id: 'run',
      label: 'Run agent review',
      icon: 'play',
      disabled: !canRun,
      onSelect: () =>
        void api.runAgentReview(workspace.id).then((result) => {
          if (!result.ok) toast(result.message);
        }),
    },
    {
      id: 'pause',
      label: 'Pause agent review',
      icon: 'pause',
      checked: Boolean(workflow?.paused),
      onSelect: () =>
        void api.pauseAgentReview(workspace.id, !workflow?.paused),
    },
  ];
  return (
    <Menu
      label="Agent review"
      items={loopOn ? [...loopItems, unattendedItem] : [unattendedItem]}
      trigger={({ toggle }) => (
        <Button size="sm" variant="ghost" icon="scan-eye" onClick={toggle}>
          Agent review
        </Button>
      )}
    />
  );
}

export function WorkspaceHeader({
  state,
  workspace,
}: {
  state: AppState;
  workspace: Workspace;
}) {
  const sidebar = useUi((ui) => ui.sidebar);
  const panel = useUi((ui) => ui.panel);
  const prUrl = useUi((ui) => ui.workspaces[workspace.id]?.prUrl);
  const runtime = state.runtime[workspace.id];
  const repoName = groupRepoName(state, workspace);
  const pr = primaryPr(workspace, runtime, prUrl);
  const keepsReady = keepsPrReady(workspace, state.settings);
  const editor =
    state.editors.find((entry) => entry.id === state.settings.editor) ??
    state.editors[0];
  return (
    <header
      className={cn(
        'flex h-11 flex-none items-center gap-2 border-b border-border-1 bg-app pr-2',
        DRAG_REGION,
        sidebar ? 'pl-3' : TRAFFIC_LIGHT_GUTTER,
      )}
    >
      {sidebar ? null : (
        <IconButton
          icon="panel-left"
          label="Show sidebar"
          size="sm"
          className={NO_DRAG}
          onClick={() => setUi({ sidebar: true })}
        />
      )}
      <div className={cn('flex min-w-0 items-center gap-2', NO_DRAG)}>
        {repoName ? (
          <>
            <span className="text-sm text-fg-3">{repoName}</span>
            <Icon name="chevron-right" size={13} className="text-fg-4" />
          </>
        ) : null}
        <span className="text-sm font-semibold text-fg-1">
          {workspaceLabel(workspace)}
        </span>
        <Icon name="chevron-right" size={13} className="text-fg-4" />
        <button
          type="button"
          title="Copy branch name"
          className="flex min-w-0 cursor-pointer items-center gap-1.5 rounded-sm border-0 bg-transparent px-1 py-0.5 font-mono text-xs text-fg-2 hover:bg-hover"
          onClick={() => {
            void navigator.clipboard.writeText(workspace.branch);
            toast('Branch name copied');
          }}
        >
          <Icon name="git-branch" size={13} className="text-fg-3" />
          <span className="truncate">{workspace.branch}</span>
        </button>
        <TargetBranch workspace={workspace} />
        <Button
          size="sm"
          variant="ghost"
          icon="pin"
          aria-pressed={workspace.keepAfterMerge}
          title="Don't archive this workspace when its pull request merges"
          onClick={() =>
            void api.setKeepAfterMerge(workspace.id, !workspace.keepAfterMerge)
          }
        >
          Keep after merge
        </Button>
        {state.settings.keepPrsReady || workspace.keepPrReady ? (
          <Button
            size="sm"
            variant="ghost"
            icon="shield-check"
            aria-pressed={keepsReady}
            title="Let the agent fix failing checks, conflicts and review comments on this workspace's pull requests"
            onClick={() => void api.setKeepPrReady(workspace.id, !keepsReady)}
          >
            Keep PR ready
          </Button>
        ) : null}
        <AgentReviewMenu workspace={workspace} runtime={runtime} />
        {workspace.unattended ? <UnattendedPill workspace={workspace} /> : null}
      </div>
      <div className="flex-1" />
      <div className={cn('flex items-center gap-1.5', NO_DRAG)}>
        {editor ? (
          <div className="flex items-center">
            <Button
              size="sm"
              variant="secondary"
              icon={EDITOR_ICONS[editor.id] ?? 'code'}
              className="rounded-r-none"
              title={`Open in ${editor.label} (⌘O)`}
              onClick={() => openIn(workspace, editor.id)}
            >
              Open
            </Button>
            <Menu
              label="Open in"
              align="right"
              items={state.editors.map((entry) => ({
                id: entry.id,
                label: entry.label,
                icon: EDITOR_ICONS[entry.id] ?? 'code',
                checked: entry.id === editor.id,
                onSelect: () => {
                  void api.updateSettings({ editor: entry.id });
                  void openIn(workspace, entry.id);
                },
              }))}
              trigger={({ toggle }) => (
                <Button
                  size="sm"
                  variant="secondary"
                  className="-ml-px rounded-l-none px-1.5"
                  aria-label="Choose app"
                  onClick={toggle}
                >
                  <Icon name="chevron-down" size={13} />
                </Button>
              )}
            />
          </div>
        ) : null}
        {pr ? (
          <PrButton workspace={workspace} pr={pr} prs={runtime?.prs ?? []} />
        ) : null}
        <NextActionButton state={state} workspace={workspace} pr={pr} />
        <IconButton
          icon={panel ? 'panel-right-close' : 'panel-right-open'}
          label={panel ? 'Hide right sidebar' : 'Show right sidebar'}
          size="sm"
          onClick={() => setUi({ panel: !panel })}
        />
      </div>
    </header>
  );
}
