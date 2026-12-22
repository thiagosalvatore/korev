import { missionPause } from '../shared/missions';
import { holdsUnattendedSlot } from '../shared/workspaces';
import type {
  NewUnattendedTask,
  PrStatus,
  PullRequestSource,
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
  pullRequestState(
    repoId: string,
    number: number,
  ): Promise<PrStatus['state'] | null>;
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
    const held = state().workspaces.filter(
      (workspace) =>
        holdsUnattendedSlot(workspace, ctx.runtime(workspace.id)) &&
        !missionPause(state(), workspace.id),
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

  function tryLater(task: UnattendedTask, problem: string) {
    failedAt.set(task.id, ctx.deps.now().getTime());
    if (task.problem === problem) return;
    task.problem = problem;
    ctx.deps.notify({ title: COULD_NOT_START_TITLE, body: problem });
    saveAndEmit();
  }

  function keepWaiting(task: UnattendedTask, index: number, problem: string) {
    state().unattendedQueue.splice(index, 0, task);
    tryLater(task, problem);
  }

  // The task stays in the queue meanwhile, so that you can remove it and a restart keeps it.
  async function canStartOnPr(
    task: UnattendedTask,
    { number }: PullRequestSource,
  ): Promise<boolean> {
    const prState = await host
      .pullRequestState(task.repoId, number)
      .catch(() => null);
    if (!state().unattendedQueue.includes(task)) return false;
    if (prState === 'OPEN') return freeSlots() > 0;
    if (!prState) {
      tryLater(task, `Korev could not read pull request #${number}.`);
      return false;
    }
    take(task);
    failedAt.delete(task.id);
    ctx.deps.notify({
      title: COULD_NOT_START_TITLE,
      body: `Pull request #${number} is ${prState.toLowerCase()}.`,
    });
    saveAndEmit();
    return false;
  }

  function take(task: UnattendedTask): number {
    const index = state().unattendedQueue.indexOf(task);
    state().unattendedQueue.splice(index, 1);
    return index;
  }

  async function start(task: UnattendedTask) {
    const repoExists = state().repos.some((repo) => repo.id === task.repoId);
    if (
      repoExists &&
      task.pullRequest &&
      !(await canStartOnPr(task, task.pullRequest))
    )
      return;
    const index = take(task);
    if (!repoExists) return;
    const created = await host.createWorkspaces(
      [task.repoId],
      task.options
        ? { ...task.options, text: task.prompt, planMode: false }
        : defaultTask(ctx, task.prompt, false),
      task.pullRequest ?? { kind: 'new', baseBranch: task.baseBranch ?? null },
      {
        team: task.team,
        picksModel: Boolean(task.options),
        worksAlone: true,
      },
    );
    if (!created.ok) return keepWaiting(task, index, created.message);
    failedAt.delete(task.id);
    for (const workspace of created.value) {
      workspace.unattended = true;
      workspace.folderId = task.folderId ?? null;
      workspace.goal = task.goal;
      if (task.pullRequest)
        workspace.prs = [{ url: task.pullRequest.url, sessionId: null }];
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
      ctx.background(startWaiting());
      saveAndEmit();
      return added;
    },
    remove(taskId) {
      failedAt.delete(taskId);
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
