import { describe, expect, it } from 'vitest';
import { approvedTasks, planProblem } from './mission-plan';
import type { OrchestrationTask, PlannedTask } from './model';

function planned(id: string, after: string[] = []): PlannedTask {
  return {
    id,
    title: id,
    spec: '',
    repoId: null,
    role: null,
    after,
    doneWhen: [],
  };
}

function task(id: string, deps: string[] = []): OrchestrationTask {
  return {
    id,
    title: id,
    spec: id,
    deps,
    repoId: null,
    status: 'pending',
    workspaceId: null,
    sessionId: null,
    result: null,
  };
}

describe('planProblem', () => {
  it.each([
    [[planned('t1'), planned('t2', ['t1'])], null],
    [
      [planned('t1', ['t2']), planned('t2', ['t1'])],
      'These tasks wait for each other',
    ],
    [
      [planned('t1', ['t9'])],
      'A task waits for a task that is not in the plan',
    ],
    [[{ ...planned('t1'), title: ' ' }], 'Name every task first'],
  ])('case %#', (tasks, problem) => {
    expect(planProblem(tasks)).toBe(problem);
  });
});

it('puts the edited tasks in the run, and keeps the tasks that were not in the plan', () => {
  const before = [
    { ...task('t1'), status: 'completed' as const },
    task('t2', ['t1']),
    task('t3', ['t2']),
  ];
  const shown = [planned('t2'), planned('t3', ['t2'])];
  const edited = [planned('t2'), planned('new', ['t2'])];

  const after = approvedTasks(before, shown, edited);

  expect(after.map(({ id, deps }) => [id, deps])).toEqual([
    ['t1', []],
    ['t2', ['t1']],
    ['t4', ['t2']],
  ]);
});
