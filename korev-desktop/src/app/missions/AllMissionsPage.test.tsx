import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { missions } from '../../shared/missions';
import type { AppState, ChatItem, Workspace } from '../../shared/model';
import { getUi, resetUiForTests, setUi } from '../ui-store';
import { AllMissionsPage } from './AllMissionsPage';

const transcripts: Record<string, ChatItem[]> = {
  'login-chat': [
    {
      id: 'p',
      kind: 'permission',
      status: 'pending',
      plan: null,
      questions: [{ question: 'Which login?', options: [] }],
    },
  ] as unknown as ChatItem[],
  'search-chat': [
    { id: 'u', kind: 'user', text: 'Add search' },
    {
      id: 't',
      kind: 'tool',
      name: 'Bash',
      summary: 'npm test',
      status: 'running',
    },
  ] as unknown as ChatItem[],
};
const call = vi.fn(async (method: string, args: unknown[]) =>
  method === 'transcript' ? (transcripts[args[0] as string] ?? []) : null,
);

function workspace(id: string, extra: Partial<Workspace> = {}): Workspace {
  return {
    id,
    repoId: 'web',
    name: id,
    label: null,
    branch: id,
    createdAt: '2026-01-01',
    groupId: null,
    archivedAt: null,
    sessions: [{ id: `${id}-chat`, title: id }],
    prs: [],
    prProblemsDismissed: [],
    ...extra,
  } as unknown as Workspace;
}

const archived = Array.from({ length: 8 }, (_, index) =>
  workspace(`old-${index + 1}`, { archivedAt: `2026-02-0${index + 1}` }),
);

const state = {
  repos: [
    { id: 'web', name: 'acme-web' },
    { id: 'api', name: 'acme-api' },
  ],
  workspaces: [
    workspace('login', { folderId: 'launch' }),
    workspace('search', { repoId: 'api' }),
    workspace('quiet'),
    workspace('lane-a', { groupId: 'g', folderId: 'lanes' }),
    workspace('lane-b', { groupId: 'g', folderId: 'lanes' }),
    ...archived,
  ],
  workspaceFolders: [
    { id: 'launch', repoId: 'web', name: 'Launch' },
    { id: 'lanes', repoId: 'web', name: 'lane-a' },
  ],
  askChats: [
    {
      id: 'q',
      repoIds: ['api'],
      createdAt: '2026-01-01',
      unread: true,
      session: { id: 'q-chat', title: 'Where are the limits?' },
    },
  ],
  runs: [],
  unattendedQueue: [{ id: 'later', prompt: 'Tidy the docs', repoId: 'web' }],
  runtime: {
    login: { status: 'waiting', prs: [] },
    search: { status: 'working', prs: [] },
  },
  runningSessions: ['search-chat'],
  waitingSessions: ['login-chat'],
  settings: {},
} as unknown as AppState;

const all = missions(state);

function show(layout: 'board' | 'list') {
  render(<AllMissionsPage state={state} missions={all} layout={layout} />);
}

const column = (name: string) =>
  within(screen.getByRole('region', { name }))
    .queryAllByRole('article')
    .map((card) => within(card).getAllByRole('button')[0].textContent);

const select = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('combobox', { name }), {
    target: { value },
  });

beforeEach(() => {
  setUi({ newUi: true });
  window.korev = { call, on: () => () => {} } as unknown as Window['korev'];
});

afterEach(() => {
  cleanup();
  resetUiForTests();
});

it('puts every open mission in one of four columns, with the newest history', () => {
  show('board');
  expect(column('Needs you')).toEqual(['login']);
  expect(column('Working')).toEqual([
    'search',
    'Tidy the docs',
    'quiet',
    'lane-a',
  ]);
  expect(column('Ready to merge')).toEqual([]);
  expect(column('Done')).toEqual([
    'Where are the limits?',
    'old-8',
    'old-7',
    'old-6',
    'old-5',
    'old-4',
    'old-3',
  ]);
  fireEvent.click(screen.getByRole('button', { name: '2 more in the list' }));
  expect(getUi().missionPage).toEqual({ kind: 'missions', layout: 'list' });
});

it('says on a card what the agent asks or does now', async () => {
  show('board');
  expect(await screen.findByText('Which login?')).toBeTruthy();
  expect(await screen.findByText(/npm test/)).toBeTruthy();
});

it('filters by text, repository and folder', () => {
  show('board');
  fireEvent.change(screen.getByRole('searchbox', { name: 'Filter missions' }), {
    target: { value: 'ACME-API' },
  });
  expect(column('Working')).toEqual(['search']);
  expect(column('Done')).toEqual(['Where are the limits?']);

  fireEvent.change(screen.getByRole('searchbox', { name: 'Filter missions' }), {
    target: { value: '' },
  });
  select('Repository', 'web');
  expect(column('Working')).not.toContain('search');
  select('Folder', 'Launch');
  expect(column('Needs you')).toEqual(['login']);
  expect(column('Working')).toEqual([]);
});

it('leaves the folders of linked workspaces out of the filter', () => {
  show('board');
  const folders = screen.getByRole<HTMLSelectElement>('combobox', {
    name: 'Folder',
  });
  expect([...folders.options].map((option) => option.text)).toEqual([
    'All folders',
    'Launch',
  ]);
});

it('lists open missions and all of the history', () => {
  show('list');
  const [open, history] = screen.getAllByRole('table');
  expect(within(open).getAllByRole('row')).toHaveLength(7);
  expect(
    within(history)
      .getAllByRole('button')
      .map((row) => row.textContent),
  ).toEqual(archived.map(({ id }) => id).reverse());

  fireEvent.click(within(history).getByRole('button', { name: 'old-1' }));
  expect(getUi().missionPage).toEqual({ kind: 'mission', id: 'old-1' });
});

it('says when the cost of a mission is not complete', () => {
  const priced = {
    ...state,
    workspaces: [
      workspace('known', { costUsd: 1.5 }),
      workspace('partial', { costUsd: 2, costIsPartial: true }),
    ],
  };
  render(
    <AllMissionsPage
      state={priced}
      missions={missions(priced)}
      layout="list"
    />,
  );
  expect(screen.getByRole('cell', { name: '$1.50' })).toBeTruthy();
  expect(screen.getByRole('cell', { name: 'at least $2.00' })).toBeTruthy();
  expect(screen.getByText(/ · at least \$3\.50$/)).toBeTruthy();
});
