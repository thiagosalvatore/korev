import type { PlannedTask } from '../../korev-desktop/src/shared/model';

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
