import {
  taskIsRunning,
  type OrchestrationRun,
  type OrchestrationTask,
  type PlannedTask,
} from './model';

const TASK_ID = /^t(\d+)$/;

export function nextTaskNumber(
  run: Pick<OrchestrationRun, 'tasks' | 'lastTask'>,
): number {
  const numbers = run.tasks.map(({ id }) => Number(TASK_ID.exec(id)?.[1] ?? 0));
  return Math.max(run.lastTask ?? 0, ...numbers) + 1;
}

function inOrder<T extends { id: string }>(
  tasks: T[],
  needs: (task: T) => string[],
): T[] | null {
  const ordered: T[] = [];
  let waiting = tasks;
  while (waiting.length) {
    const ids = new Set(waiting.map(({ id }) => id));
    const isFree = (task: T) => !needs(task).some((id) => ids.has(id));
    const free = waiting.filter(isFree);
    if (!free.length) return null;
    ordered.push(...free);
    waiting = waiting.filter((task) => !free.includes(task));
  }
  return ordered;
}

export function planProblem(tasks: PlannedTask[]): string | null {
  const ids = new Set(tasks.map(({ id }) => id));
  if (tasks.some(({ title }) => !title.trim())) return 'Name every task first';
  if (ids.size < tasks.length) return 'Two tasks have the same id';
  if (tasks.some(({ after }) => after.some((id) => !ids.has(id))))
    return 'A task waits for a task that is not in the plan';
  const ordered = inOrder(tasks, ({ after }) => after);
  return ordered ? null : 'These tasks wait for each other';
}

export interface DraftTask extends PlannedTask {
  leftOut?: boolean;
}

export function withoutTask(tasks: DraftTask[], id: string): DraftTask[] {
  const needed = tasks.find((task) => task.id === id)?.after ?? [];
  return tasks
    .filter((task) => task.id !== id)
    .map((task) => ({
      ...task,
      after: [
        ...new Set(
          task.after.flatMap((other) => (other === id ? needed : [other])),
        ),
      ],
    }));
}

export function tasksToStart(tasks: DraftTask[]): PlannedTask[] {
  return tasks
    .filter((task) => task.leftOut)
    .reduce((left, { id }) => withoutTask(left, id), tasks)
    .map(({ leftOut: _, ...task }) => task);
}

export function plannedTask(task: OrchestrationTask): PlannedTask {
  return {
    id: task.id,
    title: task.title,
    spec: task.spec,
    repoId: task.repoId,
    role: task.role ?? null,
    after: task.deps,
    doneWhen: task.doneWhen ?? [],
  };
}

const NOT_STARTED = {
  status: 'pending' as const,
  workspaceId: null,
  sessionId: null,
  result: null,
};

export function hasMovedOn(task: OrchestrationTask): boolean {
  return taskIsRunning(task) || task.status === 'completed';
}

export function tasksRemain(
  runTasks: OrchestrationTask[],
  refused: PlannedTask[],
): boolean {
  const refusedIds = new Set(refused.map(({ id }) => id));
  return runTasks.some((task) => !refusedIds.has(task.id) || hasMovedOn(task));
}

export function approvePlannedTasks(
  run: OrchestrationRun,
  shown: PlannedTask[],
  approved: PlannedTask[],
) {
  const before = new Map(run.tasks.map((task) => [task.id, task]));
  const shownIds = new Set(shown.map(({ id }) => id));
  let next = nextTaskNumber(run);
  const finalIds = new Map(
    approved.map(({ id }) => [id, shownIds.has(id) ? id : `t${next++}`]),
  );
  const outsideDeps = (id: string): string[] =>
    (before.get(id)?.deps ?? []).flatMap((dep) => {
      if (!shownIds.has(dep)) return [dep];
      return finalIds.has(dep) ? [] : outsideDeps(dep);
    });
  const edited = approved.map((task): OrchestrationTask => {
    const id = finalIds.get(task.id)!;
    const current = before.get(id);
    if (current && hasMovedOn(current)) return current;
    return Object.assign(current ?? { ...NOT_STARTED }, {
      id,
      title: task.title.trim(),
      spec: task.spec.trim() || task.title.trim(),
      deps: [
        ...new Set([
          ...outsideDeps(id),
          ...task.after.map((dep) => finalIds.get(dep)!),
        ]),
      ],
      repoId: task.repoId,
      role: task.role ?? undefined,
      doneWhen: task.doneWhen.map((item) => item.trim()).filter(Boolean),
      approved: true,
    });
  });
  const editedIds = new Set(edited.map(({ id }) => id));
  const kept = run.tasks.filter(
    (task) =>
      !editedIds.has(task.id) && (!shownIds.has(task.id) || hasMovedOn(task)),
  );
  const ids = new Set([...kept, ...edited].map(({ id }) => id));
  const tasks = [...kept, ...edited];
  for (const task of tasks) task.deps = task.deps.filter((dep) => ids.has(dep));
  run.tasks = inOrder(tasks, ({ deps }) => deps) ?? tasks;
  run.gates = run.gates.filter(({ taskId }) => ids.has(taskId));
  run.lastTask = next - 1;
}
