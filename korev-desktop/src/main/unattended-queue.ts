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
import { armWorkflow } from './workflow';
import { defaultTask } from './workspaces';

export interface UnattendedQueueHost {
  createWorkspaces(
    repoIds: string[],
    task: SendOptions,
    source: WorkspaceSource,
  ): Result<Workspace[]>;
}

export interface UnattendedQueue {
  add(tasks: NewUnattendedTask[]): UnattendedTask[];
  remove(taskId: string): void;
  move(taskId: string, index: number): void;
  startWaiting(): void;
}

export function createUnattendedQueue(
  ctx: Context,
  host: UnattendedQueueHost,
): UnattendedQueue {
  const state = () => ctx.store.state;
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

  function start(task: UnattendedTask) {
    if (!state().repos.some((repo) => repo.id === task.repoId)) return;
    const created = host.createWorkspaces(
      [task.repoId],
      task.options
        ? { ...task.options, text: task.prompt, planMode: false }
        : defaultTask(ctx, task.prompt, false),
      { kind: 'new', baseBranch: task.baseBranch ?? null },
    );
    if (!created.ok) {
      console.warn(`[unattended] could not start a task: ${created.message}`);
      return;
    }
    for (const workspace of created.value) {
      workspace.unattended = true;
      workspace.goal = task.goal;
      armWorkflow(workspace, workspace.sessions[0]?.id ?? null);
    }
  }

  function startWaiting() {
    if (starting || !state().unattendedQueue.length || freeSlots() <= 0) return;
    starting = true;
    try {
      while (state().unattendedQueue.length && freeSlots() > 0)
        start(state().unattendedQueue.shift()!);
    } finally {
      starting = false;
    }
    saveAndEmit();
  }

  return {
    add(tasks) {
      const added = tasks.map((task) => ({ ...task, id: ctx.deps.newId() }));
      state().unattendedQueue.push(...added);
      startWaiting();
      saveAndEmit();
      return added;
    },
    remove(taskId) {
      state().unattendedQueue = state().unattendedQueue.filter(
        (task) => task.id !== taskId,
      );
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
