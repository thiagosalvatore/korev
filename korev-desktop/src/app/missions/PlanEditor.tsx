import { useState, type ReactNode } from 'react';
import { Button, cn, IconButton, Input, Select } from '../../design-system';
import { modelLabel } from '../../shared/format';
import {
  planProblem,
  tasksRemain,
  tasksToStart,
  withoutTask,
  type DraftTask,
} from '../../shared/mission-plan';
import { missionTeam, type Mission } from '../../shared/missions';
import type { AppState, PlannedTask, Workspace } from '../../shared/model';
import {
  builderOf,
  REVIEWER_ROLE,
  type Team,
  type TeamRole,
} from '../../shared/teams';
import { api } from '../bridge';
import { Menu } from '../ui/Menu';
import { reportFailure } from '../ui/toast';
import { updateWorkspaceUi, useUi } from '../ui-store';
import { TaskRows } from './TaskList';

const NEW_TASK: Omit<PlannedTask, 'id'> = {
  title: '',
  spec: '',
  repoId: null,
  role: null,
  after: [],
  doneWhen: [''],
};

function waitsFor(tasks: DraftTask[], task: DraftTask, id: string): boolean {
  return task.after.some((needed) => {
    const before = tasks.find((other) => other.id === needed);
    return needed === id || (before && waitsFor(tasks, before, id));
  });
}

function taskNames(tasks: DraftTask[], ids: string[]): string {
  return tasks
    .filter(({ id }) => ids.includes(id))
    .map(({ title }) => title || 'a task without a name')
    .join(' and ');
}

interface PlanProps {
  state: AppState;
  mission: Mission;
  workspace: Workspace;
}

interface CardTasks {
  tasks: DraftTask[];
  task: DraftTask;
}

function OrderMenu({
  tasks,
  task,
  onChange,
}: {
  tasks: DraftTask[];
  task: DraftTask;
  onChange: (after: string[]) => void;
}) {
  const choices = tasks.filter(
    (other) =>
      other.id !== task.id && other.title && !waitsFor(tasks, other, task.id),
  );
  const label = task.after.length
    ? `Starts after ${taskNames(tasks, task.after)}`
    : 'Starts right away';
  return (
    <Menu
      label="Starts after"
      items={choices.map(({ id, title }) => {
        const checked = task.after.includes(id);
        return {
          id,
          label: title,
          checked,
          keepOpen: true,
          onSelect: () =>
            onChange(
              checked
                ? task.after.filter((other) => other !== id)
                : [...task.after, id],
            ),
        };
      })}
      trigger={({ toggle }) => (
        <Button
          size="sm"
          variant="ghost"
          disabled={!choices.length}
          onClick={toggle}
        >
          {label}
        </Button>
      )}
    />
  );
}

function rolesToChoose(
  { workspace, mission, tasks, task }: PlanProps & CardTasks,
  team: Team,
): TeamRole[] {
  const started = mission.runs
    .filter((run) => run.coordinatorWorkspaceId === workspace.id)
    .flatMap((run) => run.tasks)
    .filter(({ workspaceId }) => workspaceId !== null);
  const others = tasks.filter(({ id, leftOut }) => id !== task.id && !leftOut);
  const builder = builderOf(team)?.id;
  const usedRoles = [...started, ...others].map(({ role }) => role ?? builder);
  return team.roles.filter(
    ({ id, joins }) =>
      id === task.role ||
      (id !== REVIEWER_ROLE && (joins !== 'once' || !usedRoles.includes(id))),
  );
}

function RoleSelect({
  team,
  onChange,
  ...plan
}: PlanProps &
  CardTasks & {
    team: Team;
    onChange: (role: string) => void;
  }) {
  return (
    <Select
      ariaLabel="Agent"
      value={plan.task.role ?? builderOf(team)?.id}
      options={rolesToChoose(plan, team).map((role) => ({
        value: role.id,
        label: `${role.id} · ${modelLabel(plan.state, role)}`,
      }))}
      onChange={onChange}
    />
  );
}

function RepoSelect({
  state: { repos },
  repoId,
  onChange,
}: {
  state: AppState;
  repoId: string;
  onChange: (repoId: string) => void;
}) {
  const options = repos.map(({ id, name }) => ({ value: id, label: name }));
  const isKnown = repos.some(({ id }) => id === repoId);
  if (isKnown && repos.length < 2) return null;
  return (
    <Select
      ariaLabel="Repository"
      value={repoId}
      options={
        isKnown
          ? options
          : [{ value: repoId, label: 'Choose a repository' }, ...options]
      }
      onChange={onChange}
    />
  );
}

function DoneWhen({
  lines,
  onChange,
}: {
  lines: string[];
  onChange: (lines: string[]) => void;
}) {
  return (
    <div className="flex flex-col items-start gap-1">
      <span className="text-xs text-fg-3">Done when</span>
      {lines.map((line, index) => (
        <Input
          key={index}
          className="w-full"
          aria-label="Done when"
          value={line}
          onChange={(event) =>
            onChange(lines.with(index, event.currentTarget.value))
          }
        />
      ))}
      <Button
        size="sm"
        variant="ghost"
        icon="plus"
        onClick={() => onChange([...lines, ''])}
      >
        Add a line
      </Button>
    </div>
  );
}

function TaskCard({
  state,
  mission,
  workspace,
  tasks,
  task,
  onChange,
  onDelete,
}: PlanProps &
  CardTasks & {
    onChange: (change: Partial<DraftTask>) => void;
    onDelete?: () => void;
  }) {
  const team = missionTeam(state, workspace.id);
  const missing = tasks.filter(
    ({ id, leftOut }) => leftOut && task.after.includes(id),
  );
  return (
    <li
      aria-label={task.title || 'New task'}
      className={cn(
        'flex gap-2.5 rounded-lg border border-border-1 p-3',
        task.leftOut && 'opacity-60',
      )}
    >
      <input
        type="checkbox"
        aria-label={`Include ${task.title || 'this task'}`}
        className="mt-2 flex-none self-start accent-accent"
        checked={!task.leftOut}
        onChange={(event) =>
          onChange({ leftOut: !event.currentTarget.checked })
        }
      />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex items-center gap-1">
          <Input
            className="flex-1"
            aria-label="Task name"
            placeholder="Task name"
            value={task.title}
            onChange={(event) => onChange({ title: event.currentTarget.value })}
          />
          {onDelete ? (
            <IconButton
              icon="x"
              size="sm"
              label="Delete task"
              onClick={onDelete}
            />
          ) : null}
        </div>
        <textarea
          aria-label="What the agent does"
          placeholder="What should the agent do?"
          className="field-sizing-content max-h-72 min-h-14 w-full resize-none rounded-sm border border-border-2 bg-inset px-2.5 py-2 font-sans text-sm text-fg-1 outline-none hover:border-border-strong focus:border-accent"
          value={task.spec}
          onChange={(event) => onChange({ spec: event.currentTarget.value })}
        />
        {missing.length && !task.leftOut ? (
          <p className="m-0 text-xs text-warning-text">
            This task needs{' '}
            {taskNames(
              tasks,
              missing.map(({ id }) => id),
            )}
            , which you left out.
          </p>
        ) : null}
        <DoneWhen
          lines={task.doneWhen}
          onChange={(doneWhen) => onChange({ doneWhen })}
        />
        <div className="flex flex-wrap items-center gap-2">
          <OrderMenu
            tasks={tasks}
            task={task}
            onChange={(after) => onChange({ after })}
          />
          <span className="flex-1" />
          <RepoSelect
            state={state}
            repoId={task.repoId ?? workspace.repoId}
            onChange={(repoId) => onChange({ repoId })}
          />
          {team ? (
            <RoleSelect
              state={state}
              mission={mission}
              workspace={workspace}
              tasks={tasks}
              task={task}
              team={team}
              onChange={(role) => onChange({ role })}
            />
          ) : null}
        </div>
      </div>
    </li>
  );
}

function usePlanDraft({ id, plan }: Workspace) {
  const shown = plan!.id ?? '';
  const draft = useUi((ui) => ui.workspaces[id]?.planDraft);
  const isCurrent = draft?.shown === shown;
  return {
    tasks: isCurrent ? draft.tasks : (plan!.tasks as DraftTask[]),
    wasReplaced: Boolean(draft) && !isCurrent,
    change: (tasks: DraftTask[]) =>
      updateWorkspaceUi(id, () => ({ planDraft: { shown, tasks } })),
    forget: () => updateWorkspaceUi(id, () => ({ planDraft: undefined })),
  };
}

export function PlanEditor({
  state,
  mission,
  workspace,
  actions,
}: PlanProps & { actions?: ReactNode }) {
  const { tasks, wasReplaced, change, forget } = usePlanDraft(workspace);
  const [sending, setSending] = useState(false);
  const toStart = tasksToStart(tasks);
  const plan = workspace.plan!;
  const run = mission.runs.find(({ id }) => id === plan.runId);
  const leadWaits =
    run && state.waitingSessions.includes(run.coordinatorSessionId);
  const problem = leadWaits
    ? 'Answer the lead first'
    : toStart.length
      ? planProblem(toStart)
      : 'Choose a task';
  const shownIds = new Set(plan.tasks.map(({ id }) => id));
  const others = mission.tasks.filter(
    ({ runId, taskId }) => runId !== plan.runId || !shownIds.has(taskId ?? ''),
  );
  async function approve(approved: PlannedTask[]) {
    setSending(true);
    const result = await api
      .approveMissionPlan(workspace.id, approved, plan.id ?? '')
      .finally(() => setSending(false));
    if (reportFailure(result)) forget();
  }
  return (
    <>
      <div className="flex h-11 flex-none items-center gap-2 border-b border-border-1 px-4">
        <h2 className="m-0 text-sm font-semibold text-fg-1">Plan</h2>
        <span className="min-w-0 flex-1 truncate text-xs text-fg-3">
          No agent starts on this until you approve it
        </span>
        {actions}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col items-start gap-2.5 p-4">
          {wasReplaced ? (
            <p className="m-0 text-sm text-warning-text">
              The lead changed the plan. Your changes are gone.
            </p>
          ) : null}
          <ul
            aria-label="Plan"
            className="m-0 flex w-full list-none flex-col gap-2.5 p-0"
          >
            {tasks.map((task) => (
              <TaskCard
                key={task.id}
                state={state}
                mission={mission}
                workspace={workspace}
                tasks={tasks}
                task={task}
                onChange={(changed) =>
                  change(
                    tasks.map((other) =>
                      other === task ? { ...task, ...changed } : other,
                    ),
                  )
                }
                onDelete={
                  shownIds.has(task.id)
                    ? undefined
                    : () => change(withoutTask(tasks, task.id))
                }
              />
            ))}
          </ul>
          <Button
            variant="ghost"
            icon="plus"
            onClick={() =>
              change([...tasks, { ...NEW_TASK, id: crypto.randomUUID() }])
            }
          >
            Add a task
          </Button>
        </div>
        {others.length ? (
          <section aria-label="Tasks before this plan">
            <h3 className="m-0 px-4 pt-2 pb-1 text-xs font-medium text-fg-3">
              Tasks before this plan
            </h3>
            <TaskRows state={state} mission={mission} tasks={others} />
          </section>
        ) : null}
      </div>
      <div className="flex flex-none flex-wrap items-center gap-2.5 border-t border-border-1 px-4 py-3">
        <Button
          variant="primary"
          disabled={problem !== null || sending}
          onClick={() => approve(toStart)}
        >
          {problem ??
            `Start ${toStart.length} agent${toStart.length === 1 ? '' : 's'}`}
        </Button>
        <Button
          variant="secondary"
          disabled={leadWaits || sending}
          onClick={() => approve([])}
        >
          {tasksRemain(run?.tasks ?? [], plan.tasks)
            ? 'Do not add these'
            : 'Use one agent instead'}
        </Button>
      </div>
    </>
  );
}
