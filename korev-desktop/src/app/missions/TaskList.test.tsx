import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Mission, MissionTask } from '../../shared/missions';
import type {
  AppState,
  DecisionGate,
  OrchestrationRun,
  Workspace,
} from '../../shared/model';
import { getUi, resetUiForTests, setUi } from '../ui-store';
import { TaskList, tasksInOrder } from './TaskList';

const call = vi.fn(async (..._args: unknown[]) => ({
  ok: true,
  value: undefined,
}));

function task(id: string, extra: Partial<MissionTask> = {}): MissionTask {
  return {
    id,
    title: id,
    repoId: 'web',
    workspaceId: null,
    status: 'waiting',
    after: [],
    runId: 'run',
    taskId: id,
    ...extra,
  };
}

const lead = {
  id: 'lead',
  sessions: [
    { id: 'other-chat', agent: 'claude' },
    { id: 'lead-chat', agent: 'claude' },
  ],
} as unknown as Workspace;
const worker = { id: 'worker', sessions: [], prs: [] } as unknown as Workspace;
const state = {
  repos: [{ id: 'web', name: 'acme-web' }],
  runtime: {},
  workspaces: [lead, worker],
  waitingSessions: [],
} as unknown as AppState;

const run = {
  id: 'run',
  coordinatorSessionId: 'lead-chat',
  coordinatorWorkspaceId: 'lead',
  tasks: [],
  questions: [],
  gates: [],
} as unknown as OrchestrationRun;

function show(
  tasks: MissionTask[],
  {
    gates = [],
    waitingSessions = [],
  }: {
    gates?: DecisionGate[];
    waitingSessions?: string[];
  } = {},
) {
  const mission = {
    workspaces: [lead, worker],
    runs: [{ ...run, gates }],
    needs: [],
    tasks,
  } as unknown as Mission;
  render(
    <TaskList
      state={{ ...state, waitingSessions }}
      mission={mission}
      lead={lead}
    />,
  );
}

beforeEach(() => {
  window.korev = { call, on: () => () => {} } as unknown as Window['korev'];
  setUi({ newUi: true });
});

afterEach(() => {
  cleanup();
  resetUiForTests();
  call.mockClear();
});

it('puts a task under the task it waits for, and never loses one', () => {
  const order = tasksInOrder([
    task('publish', { after: ['write'] }),
    task('write'),
    task('tests'),
    task('circle-a', { after: ['circle-b'] }),
    task('circle-b', { after: ['circle-a'] }),
    task('announce', { after: ['publish'] }),
  ]);
  expect(order.map(({ task: { id }, depth }) => [id, depth])).toEqual([
    ['write', 0],
    ['publish', 1],
    ['announce', 2],
    ['tests', 0],
    ['circle-a', 0],
    ['circle-b', 1],
  ]);
});

it('says what a task waits for', () => {
  show([
    task('Write', { status: 'working', workspaceId: 'worker' }),
    task('Publish', { after: ['Write'] }),
  ]);
  expect(screen.getByText('0 of 2 done')).toBeTruthy();
  expect(screen.getByText('After Write')).toBeTruthy();
});

it('opens the work of a task and resumes a stopped one', () => {
  show([task('Write', { status: 'stopped', workspaceId: 'worker' })]);
  fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
  expect(call).toHaveBeenCalledWith('resumeTask', ['run', 'Write']);

  fireEvent.click(screen.getByRole('button', { name: /^Write/ }));
  expect(getUi().missionPage).toEqual({
    kind: 'mission',
    id: 'worker',
    focus: true,
  });
});

it('shows the decision that holds a task which has not started', () => {
  const question = 'Drop the old table?';
  show([task('Migrate', { status: 'needs-you' })], {
    gates: [
      { id: 'g', taskId: 'Migrate', question, options: [], resolution: null },
    ],
  });
  expect(screen.getByText(question)).toBeTruthy();
});

it('does not send a new task as the answer to a question of the lead', () => {
  show([task('Write')], { waitingSessions: ['lead-chat'] });
  fireEvent.click(screen.getByRole('button', { name: 'Add a task' }));
  const text = screen.getByRole('textbox', { name: 'Task' });
  fireEvent.change(text, { target: { value: 'Translate the page' } });
  fireEvent.keyDown(text, { key: 'Enter', metaKey: true });
  expect(call).not.toHaveBeenCalled();
});

it('sends a new task to the chat that leads, once', async () => {
  show([task('Write')]);
  fireEvent.click(screen.getByRole('button', { name: 'Add a task' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Task' }), {
    target: { value: 'Translate the page' },
  });
  const send = screen.getByRole('button', { name: 'Send to the lead' });
  fireEvent.click(send);
  fireEvent.click(send);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(call).toHaveBeenCalledTimes(1);
  expect(call).toHaveBeenCalledWith('send', [
    'lead-chat',
    expect.objectContaining({ text: 'Add a task: Translate the page' }),
  ]);
});
