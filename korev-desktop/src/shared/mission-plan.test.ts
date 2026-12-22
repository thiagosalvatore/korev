import { describe, expect, it } from 'vitest';
import {
  approvePlannedTasks,
  planProblem,
  tasksRemain,
  tasksToStart,
} from './mission-plan';
import type {
  DecisionGate,
  OrchestrationRun,
  OrchestrationTask,
  PlannedTask,
} from './model';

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

function run(tasks: OrchestrationTask[]): OrchestrationRun {
  return { tasks, gates: [] as DecisionGate[] } as OrchestrationRun;
}

describe('approvePlannedTasks', () => {
  it('puts the edited tasks in the run, in an order that works', () => {
    const edited = run([
      { ...task('t1'), status: 'completed' },
      task('t2', ['t1']),
      task('t3', ['t2']),
      task('t4', ['t3']),
    ]);
    const gate = { id: 'g1', taskId: 't3' } as DecisionGate;
    edited.gates.push(gate);

    approvePlannedTasks(
      edited,
      [planned('t2'), planned('t3', ['t2'])],
      [planned('new', ['t2']), planned('t2')],
    );

    expect(edited.tasks.map(({ id, deps }) => [id, deps])).toEqual([
      ['t1', []],
      ['t4', []],
      ['t2', ['t1']],
      ['t5', ['t2']],
    ]);
    expect(edited.gates).toEqual([]);
  });

  it('leaves a task alone that started while the plan was open', () => {
    const started = {
      ...task('t1'),
      status: 'dispatched' as const,
      workspaceId: 'worker',
    };
    const moved = run([started]);

    approvePlannedTasks(moved, [planned('t1')], []);

    expect(moved.tasks).toEqual([started]);
  });

  it('keeps a task behind the running work that a removed task waited for', () => {
    const started = { ...task('t1'), status: 'dispatched' as const };
    const chain = run([started, task('t2', ['t1']), task('t3', ['t2'])]);
    const shown = [planned('t2'), planned('t3', ['t2'])];

    approvePlannedTasks(chain, shown, [planned('t3')]);

    expect(chain.tasks.map(({ id, deps }) => [id, deps])).toEqual([
      ['t1', []],
      ['t3', ['t1']],
    ]);
  });
});

it('keeps the order around a task that is left out', () => {
  const tasks = [
    planned('api'),
    { ...planned('web', ['api']), leftOut: true },
    { ...planned('style', ['web']), leftOut: true },
    planned('docs', ['style', 'api']),
  ];
  expect(tasksToStart(tasks)).toEqual([
    planned('api'),
    planned('docs', ['api']),
  ]);
});

describe('tasksRemain', () => {
  it('is true when the run keeps a task after you refuse the plan', () => {
    const plan = [planned('web')];
    const completed = { ...task('web'), status: 'completed' as const };
    expect(tasksRemain([task('web')], plan)).toBe(false);
    expect(tasksRemain([task('api'), task('web')], plan)).toBe(true);
    expect(tasksRemain([completed], plan)).toBe(true);
  });
});
