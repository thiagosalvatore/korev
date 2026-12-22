import { describe, expect, it } from 'vitest';
import type {
  OrchestrationTask,
  PlannedTask,
  TaskStatus,
} from '../../korev-desktop/src/shared/model';
import { tasksRemain, tasksToStart } from './missionPlan';

const task = (id: string, after: string[] = []): PlannedTask => ({
  id,
  title: id,
  spec: '',
  repoId: null,
  role: null,
  after,
  doneWhen: [],
});

describe('tasksToStart', () => {
  it('drops a task that you left out, and keeps the order around it', () => {
    const tasks = [task('api'), task('web', ['api']), task('docs', ['web'])];
    expect(tasksToStart(tasks, new Set(['web']))).toEqual([
      task('api'),
      task('docs', ['api']),
    ]);
    expect(tasksToStart(tasks, new Set(['api', 'web']))).toEqual([
      task('docs'),
    ]);
  });
});

describe('tasksRemain', () => {
  const runTask = (id: string, status: TaskStatus = 'pending') =>
    ({ id, status }) as OrchestrationTask;

  it('is true when the run keeps a task after you refuse the plan', () => {
    const plan = [task('web')];
    expect(tasksRemain([runTask('web')], plan)).toBe(false);
    expect(tasksRemain([runTask('api'), runTask('web')], plan)).toBe(true);
    expect(tasksRemain([runTask('web', 'completed')], plan)).toBe(true);
  });
});
