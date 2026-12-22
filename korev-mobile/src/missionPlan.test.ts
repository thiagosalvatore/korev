import { describe, expect, it } from 'vitest';
import type { PlannedTask } from '../../korev-desktop/src/shared/model';
import { tasksToStart } from './missionPlan';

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
