import { holdsUnattendedSlot } from '../shared/workspaces';
import type {
  NewUnattendedTask,
  Result,
  SendOptions,
  UnattendedTask,
  Workspace,
  WorkspaceSource,
} from '../shared/model';
import type { Context } from './context';
import type { MissionChoices } from './mission-team';
import { armWorkflow } from './workflow';
import { defaultTask } from './workspaces';

const RETRY_AFTER_MS = 30_000;
const COULD_NOT_START_TITLE = 'A mission could not start';

export interface UnattendedQueueHost {
  createWorkspaces(
    repoIds: string[],
    task: SendOptions,
    source: WorkspaceSource,
    choices: MissionChoices,
  ): Promise<Result<Workspace[]>>;
}

export interface UnattendedQueue {
  add(tasks: NewUnattendedTask[]): UnattendedTask[];
  remove(taskId: string): void;
  move(taskId: string, index: number): void;
  startWaiting(): Promise<void>;
}

export function createUnattendedQueue(
  ctx: Context,
  host: UnattendedQueueHost,
): UnattendedQueue {
  const state = () => ctx.store.state;
  const failedAt = new Map<string, number>();
  let starting = false;

  function saveAndEmit() {
    ctx.store.save();
    ctx.emitState();
  }

  function freeSlots(): number {
    const held = state().workspaces.filter((workspace) =>
      holdsUnattendedSlot(workspace, ctx.runtime(workspace.id)),
    ).length;
    return state().settings.maxUnattended - held;
  }

  function canTry(task: UnattendedTask): boolean {
    const failed = failedAt.get(task.id);
    return (
      failed === undefined ||
      ctx.deps.now().getTime() - failed >= RETRY_AFTER_MS
    );
  }

  function keepWaiting(task: UnattendedTask, problem: string) {
    failedAt.set(task.id, ctx.deps.now().getTime());
    if (task.problem === problem) return;
    task.problem = problem;
    ctx.deps.notify({ title: COULD_NOT_START_TITLE, body: problem });
    saveAndEmit();
  }

  function leaveQueue(taskId: string) {
    failedAt.delete(taskId);
    state().unattendedQueue = state().unattendedQueue.filter(
      (task) => task.id !== taskId,
    );
  }

  async function start(task: UnattendedTask) {
    if (!state().repos.some((repo) => repo.id === task.repoId))
      return leaveQueue(task.id);
    const created = await host.createWorkspaces(
      [task.repoId],
      task.options
        ? { ...task.options, text: task.prompt, planMode: false }
        : defaultTask(ctx, task.prompt, false),
      { kind: 'new', baseBranch: task.baseBranch ?? null },
      { team: task.team, picksModel: Boolean(task.options) },
    );
    if (!created.ok) return keepWaiting(task, created.message);
    leaveQueue(task.id);
    for (const workspace of created.value) {
      workspace.unattended = true;
      workspace.goal = task.goal;
      armWorkflow(workspace, workspace.sessions[0]?.id ?? null);
    }
    saveAndEmit();
  }

  function nextTask(): UnattendedTask | undefined {
    const task = state().unattendedQueue.find(canTry);
    return task && freeSlots() > 0 ? task : undefined;
  }

  async function startWaiting() {
    if (starting) return;
    starting = true;
    try {
      for (let task = nextTask(); task; task = nextTask()) await start(task);
    } finally {
      starting = false;
    }
  }

  return {
    add(tasks) {
      const added = tasks.map((task) => ({ ...task, id: ctx.deps.newId() }));
      state().unattendedQueue.push(...added);
      saveAndEmit();
      ctx.background(startWaiting());
      return added;
    },
    remove(taskId) {
      leaveQueue(taskId);
      saveAndEmit();
    },
    move(taskId, index) {
      const queue = state().unattendedQueue;
      const from = queue.findIndex((task) => task.id === taskId);
      if (from < 0) return;
      const [task] = queue.splice(from, 1);
      queue.splice(Math.max(0, Math.min(index, queue.length)), 0, task);
      saveAndEmit();
    },
    startWaiting,
  };
}
