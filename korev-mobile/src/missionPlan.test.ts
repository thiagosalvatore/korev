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
  it('drops the tasks that you left out, also from what others wait for', () => {
    const tasks = [task('api'), task('web', ['api']), task('docs', ['web'])];
    expect(tasksToStart(tasks, new Set(['web']))).toEqual([
      task('api'),
      task('docs'),
    ]);
  });
});
