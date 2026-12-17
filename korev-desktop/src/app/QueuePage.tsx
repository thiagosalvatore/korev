import { Badge, Button, cn, IconButton } from '../design-system';
import type { AppState, UnattendedTask, Workspace } from '../shared/model';
import {
  STAGE_LABELS,
  unattendedRunning,
  workspaceLabel,
  workspaceStage,
} from '../shared/workspaces';
import { openNewWorkspace, selectWorkspace } from './actions';
import { api } from './bridge';
import { DRAG_REGION, NO_DRAG, TRAFFIC_LIGHT_GUTTER } from './layout';
import { useUi } from './ui-store';

const SECTION_TITLE = 'm-0 mb-1 type-overline text-fg-4';
const ROW = 'flex items-center gap-2 border-t border-border-1 py-1.5 text-sm';

function repoName(state: AppState, repoId: string): string {
  return state.repos.find((repo) => repo.id === repoId)?.name ?? '';
}

function firstLine(text: string): string {
  return text.trim().split('\n')[0] ?? '';
}

function RunningRow({
  state,
  workspace,
}: {
  state: AppState;
  workspace: Workspace;
}) {
  const stage = workspaceStage(workspace, state.runtime[workspace.id]);
  return (
    <li className={ROW}>
      <span className="w-24 truncate text-xs text-fg-3">
        {repoName(state, workspace.repoId)}
      </span>
      <Button
        size="sm"
        variant="ghost"
        icon="git-branch"
        className="min-w-0 flex-1 justify-start"
        onClick={() => selectWorkspace(workspace.id)}
      >
        <span className="truncate">{workspaceLabel(workspace)}</span>
      </Button>
      {workspace.goal ? <Badge tone="accent">Goal</Badge> : null}
      <span className="whitespace-nowrap text-xs text-fg-3">
        {STAGE_LABELS[stage]}
      </span>
    </li>
  );
}

function WaitingRow({
  state,
  task,
  index,
  count,
}: {
  state: AppState;
  task: UnattendedTask;
  index: number;
  count: number;
}) {
  return (
    <li aria-label={firstLine(task.prompt)} className={ROW}>
      <span className="w-5 text-right text-xs text-fg-4">{index + 1}</span>
      <span className="w-24 truncate text-xs text-fg-3">
        {repoName(state, task.repoId)}
      </span>
      <span className="min-w-0 flex-1 truncate text-fg-1" title={task.prompt}>
        {firstLine(task.prompt)}
      </span>
      {task.goal ? <Badge tone="accent">Goal</Badge> : null}
      <IconButton
        icon="arrow-up"
        label="Move up"
        size="sm"
        disabled={index === 0}
        onClick={() => void api.moveQueuedTask(task.id, index - 1)}
      />
      <IconButton
        icon="arrow-down"
        label="Move down"
        size="sm"
        disabled={index === count - 1}
        onClick={() => void api.moveQueuedTask(task.id, index + 1)}
      />
      <IconButton
        icon="x"
        label="Remove from the queue"
        size="sm"
        onClick={() => void api.removeQueuedTask(task.id)}
      />
    </li>
  );
}

export function QueuePage({ state }: { state: AppState }) {
  const sidebar = useUi((ui) => ui.sidebar);
  const running = unattendedRunning(state);
  const waiting = state.unattendedQueue;
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div
        className={cn(
          'flex h-11 flex-none items-center gap-2 border-b border-border-1 pr-2',
          DRAG_REGION,
          sidebar ? 'pl-4' : TRAFFIC_LIGHT_GUTTER,
        )}
      >
        <h1 className="m-0 flex-1 text-sm font-semibold text-fg-1">
          Unattended queue
        </h1>
        <Button
          size="sm"
          icon="plus"
          className={NO_DRAG}
          onClick={() => openNewWorkspace(null, true)}
        >
          Add tasks
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 py-6">
        <div className="flex w-full max-w-[820px] flex-col gap-6">
          <p className="m-0 text-sm text-fg-3">
            Korev runs up to {state.settings.maxUnattended} unattended
            workspaces at the same time. It starts the next task when one opens
            its draft pull request, stops, or is archived. Change the limit in
            Settings → Pull requests.
          </p>
          <section aria-label="Running">
            <h2 className={SECTION_TITLE}>
              Running · {running.length} of {state.settings.maxUnattended}
            </h2>
            <ul className="m-0 list-none p-0">
              {running.map((workspace) => (
                <RunningRow
                  key={workspace.id}
                  state={state}
                  workspace={workspace}
                />
              ))}
            </ul>
          </section>
          <section aria-label="Waiting">
            <h2 className={SECTION_TITLE}>Waiting · {waiting.length}</h2>
            <ul className="m-0 list-none p-0">
              {waiting.map((task, index) => (
                <WaitingRow
                  key={task.id}
                  state={state}
                  task={task}
                  index={index}
                  count={waiting.length}
                />
              ))}
            </ul>
            {waiting.length ? null : (
              <p className="m-0 text-xs text-fg-3">
                No tasks wait. Click Add tasks, or run{' '}
                <code>korev new --task "…" --unattended</code>.
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
