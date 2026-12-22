import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Mission } from '../../shared/missions';
import type { AppState, PlannedTask, Workspace } from '../../shared/model';
import { defaultSettings } from '../../shared/settings-registry';
import type { Team } from '../../shared/teams';
import { resetUiForTests } from '../ui-store';
import { PlanEditor } from './PlanEditor';

const call = vi.fn(async (..._args: unknown[]) => ({
  ok: true,
  value: undefined,
}));

function planned(id: string, extra: Partial<PlannedTask> = {}): PlannedTask {
  return {
    id,
    title: id,
    spec: `Do ${id}`,
    repoId: null,
    role: null,
    after: [],
    doneWhen: [],
    ...extra,
  };
}

const PLAN = [
  planned('write'),
  planned('publish', { after: ['write'], doneWhen: ['The page is live'] }),
];

const PLAN_ID = 'write,publish';

function editor(
  tasks: PlannedTask[],
  {
    runningSessions = [],
    waitingSessions = [],
    teamCopy,
  }: Partial<AppState & Workspace> = {},
) {
  const workspace = {
    id: 'lead',
    repoId: 'web',
    teamCopy,
    plan: {
      id: tasks.map(({ id }) => id).join(),
      runId: 'run',
      tasks,
      approvedAt: null,
    },
    sessions: [{ id: 'lead-chat' }],
  } as unknown as Workspace;
  const mission = {
    workspaces: [workspace],
    tasks: [],
    needs: [],
    runs: [{ id: 'run', coordinatorSessionId: 'lead-chat', tasks: [] }],
  } as unknown as Mission;
  const state = {
    repos: [
      { id: 'web', name: 'acme-web' },
      { id: 'api', name: 'acme-api' },
    ],
    workspaces: [workspace],
    runs: [],
    runningSessions,
    waitingSessions,
    agents: [],
    claudeAccountModels: {},
    settings: defaultSettings('/home'),
  } as unknown as AppState;
  return <PlanEditor state={state} mission={mission} workspace={workspace} />;
}

const task = (name: string) => screen.getByRole('listitem', { name });
const write = (label: string, value: string, index = 0) =>
  fireEvent.change(screen.getAllByRole('textbox', { name: label })[index], {
    target: { value },
  });
const press = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  window.korev = { call, on: () => () => {} } as unknown as Window['korev'];
});

afterEach(() => {
  cleanup();
  resetUiForTests();
  call.mockClear();
});

it('starts the tasks as you changed them', () => {
  render(editor(PLAN));
  write('Task name', 'Write the page');
  write('What the agent does', 'Use plain words');
  write('Done when', 'The page is live and has a title');
  fireEvent.change(screen.getAllByLabelText('Repository')[1], {
    target: { value: 'api' },
  });
  press('Start 2 agents');
  expect(call).toHaveBeenCalledWith('approveMissionPlan', [
    'lead',
    [
      { ...PLAN[0], title: 'Write the page', spec: 'Use plain words' },
      {
        ...PLAN[1],
        repoId: 'api',
        doneWhen: ['The page is live and has a title'],
      },
    ],
    PLAN_ID,
  ]);
});

it('leaves a task out, also from the tasks that wait for it', () => {
  render(editor(PLAN));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Include write' }));
  expect(
    screen.getByText('This task needs write, which you left out.'),
  ).toBeTruthy();
  press('Start 1 agent');
  expect(call).toHaveBeenCalledWith('approveMissionPlan', [
    'lead',
    [{ ...PLAN[1], after: [] }],
    PLAN_ID,
  ]);
});

it('does not start a task without a name', () => {
  render(editor(PLAN));
  press('Add a task');
  const start = screen.getByRole('button', { name: 'Name every task first' });
  expect(start).toHaveProperty('disabled', true);
  write('Task name', 'Announce it', 2);
  expect(screen.getByRole('button', { name: 'Start 3 agents' })).toBeTruthy();
});

it('changes the order, and never lets two tasks wait for each other', () => {
  render(editor(PLAN));
  press('Starts right away');
  expect(
    screen.queryByRole('menuitemcheckbox', { name: 'publish' }),
  ).toBeNull();
  press('Starts after write');
  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'write' }));
  press('Start 2 agents');
  expect(call).toHaveBeenCalledWith('approveMissionPlan', [
    'lead',
    [PLAN[0], { ...PLAN[1], after: [] }],
    PLAN_ID,
  ]);
});

it('gives everything to one agent', () => {
  render(editor(PLAN));
  press('Use one agent instead');
  expect(call).toHaveBeenCalledWith('approveMissionPlan', [
    'lead',
    [],
    PLAN_ID,
  ]);
});

it('starts the agents while the lead still works', () => {
  render(editor(PLAN, { runningSessions: ['lead-chat'] }));
  press('Start 2 agents');
  expect(call).toHaveBeenCalledWith('approveMissionPlan', [
    'lead',
    PLAN,
    PLAN_ID,
  ]);
});

it('waits until you answer the question of the lead', () => {
  render(
    editor(PLAN, {
      runningSessions: ['lead-chat'],
      waitingSessions: ['lead-chat'],
    }),
  );
  for (const name of ['Answer the lead first', 'Use one agent instead'])
    expect(screen.getByRole('button', { name })).toHaveProperty(
      'disabled',
      true,
    );
});

it('keeps your changes until the lead changes the plan', () => {
  const { unmount } = render(editor(PLAN));
  write('Task name', 'Write the page');
  unmount();
  const { rerender } = render(editor(PLAN));
  expect(task('Write the page')).toBeTruthy();

  rerender(editor([planned('translate')]));
  expect(task('translate')).toBeTruthy();
  expect(screen.queryByRole('listitem', { name: 'Write the page' })).toBeNull();
  expect(
    screen.getByText('The lead changed the plan. Your changes are gone.'),
  ).toBeTruthy();
});

it('shows the agent that Korev starts, and offers a role that joins once only once', () => {
  const role = { agent: 'claude', model: 'opus', canEdit: true };
  const teamCopy = {
    roles: [
      { ...role, id: 'scout', joins: 'planning', canEdit: false },
      { ...role, id: 'coder', joins: 'when-needed' },
      { ...role, id: 'designer', joins: 'once' },
    ],
  } as unknown as Team;
  render(editor(PLAN, { teamCopy }));
  const [first, second] = screen.getAllByLabelText('Agent');
  expect(first).toHaveProperty('value', 'coder');
  fireEvent.change(first, { target: { value: 'designer' } });
  expect(within(second).queryByText(/designer/)).toBeNull();
});
