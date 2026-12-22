import type { PlannedTask } from '../../korev-desktop/src/shared/model';

export function tasksToStart(
  tasks: PlannedTask[],
  leftOut: ReadonlySet<string>,
): PlannedTask[] {
  return tasks
    .filter(({ id }) => !leftOut.has(id))
    .map((task) => ({
      ...task,
      after: task.after.filter((id) => !leftOut.has(id)),
    }));
}
