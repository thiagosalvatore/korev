import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AppState, AskChat, Automation } from '../../shared/model';
import { resetUiForTests } from '../ui-store';
import { ScheduledPage } from './ScheduledPage';

const AUTOMATION: Automation = {
  id: 'deps',
  name: 'Dependency updates',
  prompt: 'Update what is old',
  schedule: { kind: 'times', times: ['09:00'], days: [1] },
  repoIds: ['web'],
  enabled: true,
  unattended: true,
  createdAt: '2026-12-01T10:00:00Z',
  lastRunAt: null,
  usedKeys: [],
};

const stateWith = (automations: Automation[], askChats: AskChat[] = []) =>
  ({
    repos: [{ id: 'web', name: 'acme-web' }],
    workspaces: [],
    askChats,
    automations,
    runningSessions: [],
    settings: { recentRepoIds: [] },
  }) as unknown as AppState;

const runOf = (id: string, day: number, automationRun: object) =>
  ({
    id,
    repoIds: [],
    session: { id: `chat-${id}` },
    createdAt: `2026-12-0${day}T10:00:00Z`,
    lastMessageAt: `2026-12-0${day}T10:00:00Z`,
    automationRun: {
      automationId: 'deps',
      workspaceIds: [],
      notes: [],
      ...automationRun,
    },
  }) as unknown as AskChat;

const call = vi.fn(async (_method: string, _args: unknown[]) => undefined);
const callsOf = (name: string) =>
  call.mock.calls.filter(([method]) => method === name).map(([, args]) => args);
const click = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  window.korev = { call, on: () => () => {} } as unknown as Window['korev'];
});

afterEach(() => {
  cleanup();
  call.mockClear();
  resetUiForTests();
});

it('shows what the newest run did, and turns a schedule off', () => {
  const runs = [
    {
      ...runOf('old', 1, { notes: ['Skipped'] }),
      lastMessageAt: '2026-12-09T10:00:00Z',
    },
    runOf('new', 2, { queued: 2 }),
  ];
  render(<ScheduledPage state={stateWith([AUTOMATION], runs)} />);
  const row = screen.getByRole('listitem', { name: 'Dependency updates' });
  expect(within(row).getByText(/Mondays at 09:00 · acme-web/)).toBeTruthy();
  expect(within(row).getByText(/Started 2 missions/)).toBeTruthy();
  fireEvent.click(
    screen.getByRole('switch', { name: 'Dependency updates is on' }),
  );
  expect(callsOf('updateAutomation')).toEqual([['deps', { enabled: false }]]);
});

it('says that a run did not finish when Korev quit during it', () => {
  const run = runOf('cut', 1, { stage: 'working' });
  render(<ScheduledPage state={stateWith([AUTOMATION], [run])} />);
  expect(screen.getByText(/Did not finish/)).toBeTruthy();
});

it('schedules a mission that works alone with the default team', async () => {
  render(<ScheduledPage state={stateWith([])} />);
  click('New scheduled mission');
  const create = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Schedule it',
  });
  expect(create.disabled).toBe(true);
  for (const [field, value] of [
    ['Name', 'Changelog'],
    ['What should it do?', 'Update the changelog'],
  ])
    fireEvent.change(screen.getByRole('textbox', { name: field }), {
      target: { value },
    });
  fireEvent.click(create);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(callsOf('createAutomation')).toMatchObject([
    [
      {
        name: 'Changelog',
        unattended: true,
        team: 'default',
        repoIds: ['web'],
        enabled: true,
      },
    ],
  ]);
});

it('keeps a schedule off when you edit it, and asks before it deletes', async () => {
  render(
    <ScheduledPage state={stateWith([{ ...AUTOMATION, enabled: false }])} />,
  );
  click('Edit Dependency updates');
  click('Save');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(callsOf('updateAutomation')[0][1]).not.toHaveProperty('enabled');

  click('Edit Dependency updates');
  click('Delete');
  expect(callsOf('deleteAutomation')).toEqual([]);
  click('Delete it');
  await waitFor(() => expect(callsOf('deleteAutomation')).toEqual([['deps']]));
});
