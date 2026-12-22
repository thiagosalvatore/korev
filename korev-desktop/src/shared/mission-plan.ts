import type { OrchestrationTask, PlannedTask } from './model';

const TASK_ID = /^t(\d+)$/;

export function nextTaskNumber(tasks: { id: string }[]): number {
  const numbers = tasks.map(({ id }) => Number(TASK_ID.exec(id)?.[1] ?? 0));
  return Math.max(0, ...numbers) + 1;
}

function hasCircle(tasks: PlannedTask[]): boolean {
  let waiting = tasks;
  while (waiting.length) {
    const ids = new Set(waiting.map(({ id }) => id));
    const next = waiting.filter(({ after }) => after.some((id) => ids.has(id)));
    if (next.length === waiting.length) return true;
    waiting = next;
  }
  return false;
}

export function planProblem(tasks: PlannedTask[]): string | null {
  const ids = new Set(tasks.map(({ id }) => id));
  if (tasks.some(({ title }) => !title.trim())) return 'Name every task first';
  if (ids.size < tasks.length) return 'Two tasks have the same id';
  if (tasks.some(({ after }) => after.some((id) => !ids.has(id))))
    return 'A task waits for a task that is not in the plan';
  return hasCircle(tasks) ? 'These tasks wait for each other' : null;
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

export function approvedTasks(
  tasks: OrchestrationTask[],
  shown: PlannedTask[],
  approved: PlannedTask[],
): OrchestrationTask[] {
  const shownIds = new Set(shown.map(({ id }) => id));
  const kept = tasks.filter(({ id }) => !shownIds.has(id));
  let next = nextTaskNumber(tasks);
  const finalIds = new Map(
    approved.map(({ id }) => [id, shownIds.has(id) ? id : `t${next++}`]),
  );
  const keptDeps = (id: string) =>
    tasks
      .find((task) => task.id === id)
      ?.deps.filter((dep) => !shownIds.has(dep)) ?? [];
  return [
    ...kept,
    ...approved.map((task) => ({
      id: finalIds.get(task.id)!,
      title: task.title.trim(),
      spec: task.spec.trim() || task.title.trim(),
      deps: [
        ...(shownIds.has(task.id) ? keptDeps(task.id) : []),
        ...task.after.map((id) => finalIds.get(id)!),
      ],
      repoId: task.repoId,
      role: task.role ?? undefined,
      doneWhen: task.doneWhen.map((item) => item.trim()).filter(Boolean),
      approved: true,
      status: 'pending' as const,
      workspaceId: null,
      sessionId: null,
      result: null,
    })),
  ];
}
