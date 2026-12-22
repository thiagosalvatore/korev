import { hasMovedOn } from '../../korev-desktop/src/shared/mission-plan';
import type {
  OrchestrationTask,
  PlannedTask,
} from '../../korev-desktop/src/shared/model';

export function tasksToStart(
  tasks: PlannedTask[],
  leftOut: ReadonlySet<string>,
): PlannedTask[] {
  const startsAfter = (ids: string[], seen = new Set<string>()): string[] =>
    ids.flatMap((id) => {
      if (!leftOut.has(id)) return [id];
      if (seen.has(id)) return [];
      seen.add(id);
      const skipped = tasks.find((task) => task.id === id);
      return startsAfter(skipped?.after ?? [], seen);
    });
  return tasks
    .filter(({ id }) => !leftOut.has(id))
    .map((task) => ({ ...task, after: [...new Set(startsAfter(task.after))] }));
}

export function tasksRemain(
  runTasks: OrchestrationTask[],
  refused: PlannedTask[],
): boolean {
  const refusedIds = new Set(refused.map(({ id }) => id));
  return runTasks.some((task) => !refusedIds.has(task.id) || hasMovedOn(task));
}
