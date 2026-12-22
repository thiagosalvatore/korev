import { useState } from 'react';
import { Button, cn } from '../../design-system';
import type { Mission } from '../../shared/missions';
import {
  hasWorktree,
  primaryPr,
  type AppState,
  type Workspace,
} from '../../shared/model';
import { workspaceLabel } from '../../shared/workspaces';
import { closeTab, sendDiffComments, terminalTabRef } from '../actions';
import { api } from '../bridge';
import { BrowserView } from '../BrowserView';
import { PrComments } from '../comments/PrComments';
import { DiffView } from '../diff/DiffView';
import { FileView } from '../FileView';
import { SearchView } from '../SearchView';
import { TerminalPanel } from '../TerminalPanel';
import {
  EMPTY_WORKSPACE_UI,
  tabKey,
  updateWorkspaceUi,
  useUi,
  type MainTab,
} from '../ui-store';
import { extraTabLabel, TAB_ICONS, WorktreePending } from '../WorkspaceView';
import { XTerm } from '../XTerm';
import { ChangesTab } from './ChangesTab';
import { ChecksTab } from './ChecksTab';
import { ClosableTabs, type ClosableTab } from './ClosableTabs';
import { MissionChat } from './MissionChat';
import {
  AGENT_CHAT_TAB,
  CHANGES_TAB,
  CHECKS_TAB,
  openTasks,
  PLAN_TAB,
  PREVIEW_TAB,
  TERMINAL_TAB,
} from './navigation';
import { PlanEditor } from './PlanEditor';
import { PreviewTab } from './PreviewTab';
import { hasOpenPlan } from './shown-workspace';

const FIXED_TABS: ClosableTab[] = [
  { key: CHANGES_TAB, label: 'Changes' },
  { key: CHECKS_TAB, label: 'Checks' },
  { key: PREVIEW_TAB, label: 'Preview' },
  { key: TERMINAL_TAB, label: 'Terminal' },
];
const PLAN: ClosableTab = {
  key: PLAN_TAB,
  label: 'Plan',
  problem: 'Plan to approve',
};
const AGENT_CHAT: ClosableTab = { key: AGENT_CHAT_TAB, label: 'Agent chat' };

interface WorkProps {
  state: AppState;
  workspace: Workspace;
  isWorker: boolean;
}

function fixedTabs({ state, workspace, isWorker }: WorkProps): ClosableTab[] {
  if (workspace.archivedAt) return isWorker ? [AGENT_CHAT] : [];
  const problems: Record<string, string | undefined> = {
    [CHECKS_TAB]: workspace.checkRuns?.some((run) => run.state === 'failed')
      ? 'A check failed'
      : undefined,
    [TERMINAL_TAB]: state.runtime[workspace.id]?.setupError
      ? 'Setup failed'
      : undefined,
  };
  const [changes, checks, ...others] = FIXED_TABS.map((tab) => ({
    ...tab,
    problem: problems[tab.key],
  }));
  if (!isWorker) return [changes, checks, ...others];
  const plan = hasOpenPlan(workspace) ? [PLAN] : [];
  return [...plan, changes, checks, AGENT_CHAT, ...others];
}

function closableTabs(workspace: Workspace, extraTabs: MainTab[]) {
  return extraTabs
    .filter((tab) => tabKey(tab) !== CHANGES_TAB)
    .map((tab): ClosableTab => {
      const key = tabKey(tab);
      return {
        key,
        label: extraTabLabel(tab),
        icon: TAB_ICONS[tab.kind as keyof typeof TAB_ICONS],
        onClose: () => void closeTab(workspace, key),
      };
    });
}

function firstTab({ state, workspace, isWorker }: WorkProps): string {
  if (isWorker && !workspace.archivedAt && hasOpenPlan(workspace))
    return PLAN_TAB;
  const waits = workspace.sessions.some((session) =>
    state.waitingSessions.includes(session.id),
  );
  return isWorker && (waits || workspace.archivedAt)
    ? AGENT_CHAT_TAB
    : CHANGES_TAB;
}

function ExtraTab({
  state,
  workspace,
  tab,
}: {
  state: AppState;
  workspace: Workspace;
  tab: MainTab;
}) {
  switch (tab.kind) {
    case 'diff':
      return (
        <DiffView
          key={tab.range?.to}
          state={state}
          workspace={workspace}
          tab={tab}
          onSendComments={() => void sendDiffComments(state, workspace)}
        />
      );
    case 'file':
      return (
        <FileView
          key={tab.file}
          workspace={workspace}
          file={tab.file}
          line={tab.line ?? null}
          editing={tab.editing ?? false}
        />
      );
    case 'search':
      return <SearchView workspace={workspace} />;
    case 'comments':
      return <PrComments state={state} workspace={workspace} wide />;
    case 'terminal':
      return (
        <XTerm
          key={tab.id}
          workspaceId={workspace.id}
          terminalRef={terminalTabRef(workspace.id, tab.id)}
          kind="shell"
          preset={tab.preset}
          initialInput={tab.input}
          interactive
        />
      );
    default:
      return null;
  }
}

function PrLink({
  state,
  workspace,
}: {
  state: AppState;
  workspace: Workspace;
}) {
  const prUrl = useUi((ui) => ui.workspaces[workspace.id]?.prUrl);
  const pr = primaryPr(workspace, state.runtime[workspace.id], prUrl);
  if (!pr)
    return (
      <span className="flex-none text-xs text-fg-3">No pull request yet</span>
    );
  return (
    <button
      type="button"
      title="Open pull request on GitHub"
      className="flex-none cursor-pointer border-0 bg-transparent p-0 text-xs text-accent-text hover:underline"
      onClick={() => void api.openExternal(pr.url)}
    >
      #{pr.number}
    </button>
  );
}

function TaskHeader({
  state,
  mission,
  workspace,
  isWorker,
}: {
  state: AppState;
  mission: Mission;
  workspace: Workspace;
  isWorker: boolean;
}) {
  const task = mission.tasks.find(
    (entry) => entry.workspaceId === workspace.id,
  );
  return (
    <div className="flex h-11 flex-none items-center gap-2 border-b border-border-1 px-2">
      <Button
        size="sm"
        variant="ghost"
        icon="arrow-left"
        onClick={() => openTasks(mission.id)}
      >
        All tasks
      </Button>
      <h2 className="m-0 min-w-0 truncate text-sm font-semibold text-fg-1">
        {task?.title ??
          (isWorker ? workspaceLabel(workspace) : 'Work of the lead')}
      </h2>
      <PrLink state={state} workspace={workspace} />
    </div>
  );
}

export function MissionWork(props: WorkProps & { mission: Mission }) {
  const { state, workspace, mission, isWorker } = props;
  const ui = useUi(
    (value) => value.workspaces[workspace.id] ?? EMPTY_WORKSPACE_UI,
  );
  const hasTasks = mission.tasks.length > 0;
  const [first] = useState(() => firstTab(props));
  const header = hasTasks ? (
    <TaskHeader
      state={state}
      mission={mission}
      workspace={workspace}
      isWorker={isWorker}
    />
  ) : null;
  const runtime = state.runtime[workspace.id];
  if (runtime && !hasWorktree(runtime))
    return (
      <>
        {header}
        {isWorker ? (
          <WorktreePending
            state={state}
            workspace={workspace}
            runtime={runtime}
          />
        ) : (
          <p className="m-0 p-5 text-sm text-fg-3">
            The work shows here when its folder is ready.
          </p>
        )}
      </>
    );
  const open = workspace.archivedAt ? [] : ui.extraTabs;
  const tabs = [...fixedTabs(props), ...closableTabs(workspace, open)];
  const selected =
    [ui.workKey, first].find((key) => tabs.some((tab) => tab.key === key)) ??
    tabs[0]?.key;
  const extraTab = open.find((tab) => tabKey(tab) === selected);
  const changes = open.find((tab) => tabKey(tab) === CHANGES_TAB);
  return (
    <>
      {header}
      <ClosableTabs
        label="Work"
        tabs={tabs}
        selected={selected}
        onSelect={(workKey) =>
          updateWorkspaceUi(workspace.id, () => ({ workKey }))
        }
      >
        {hasTasks ? null : (
          <span className="flex items-center pr-2 pl-3">
            <PrLink state={state} workspace={workspace} />
          </span>
        )}
      </ClosableTabs>
      {selected === CHANGES_TAB ? (
        <ChangesTab
          state={state}
          workspace={workspace}
          diffTab={changes?.kind === 'diff' ? changes : undefined}
        />
      ) : null}
      {selected === PLAN_TAB ? (
        <PlanEditor state={state} mission={mission} workspace={workspace} />
      ) : null}
      {selected === CHECKS_TAB ? (
        <ChecksTab state={state} mission={mission} workspace={workspace} />
      ) : null}
      {selected === AGENT_CHAT_TAB ? (
        <MissionChat
          state={state}
          workspace={workspace}
          placeholder="Message this agent"
        />
      ) : null}
      {selected === PREVIEW_TAB ? (
        <PreviewTab state={state} workspace={workspace} />
      ) : null}
      {selected === TERMINAL_TAB ? (
        <TerminalPanel state={state} workspace={workspace} fillsPane />
      ) : null}
      {extraTab && selected !== CHANGES_TAB ? (
        <ExtraTab state={state} workspace={workspace} tab={extraTab} />
      ) : null}
      {open.map((tab) =>
        tab.kind === 'browser' ? (
          <div
            key={tab.id}
            className={cn(
              'min-h-0 flex-1 flex-col',
              tab === extraTab ? 'flex' : 'hidden',
            )}
          >
            <BrowserView url={tab.url} />
          </div>
        ) : null,
      )}
    </>
  );
}
