import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { missions } from '../../shared/missions';
import type {
  AppState,
  ChatItem,
  PrStatus,
  Workspace,
} from '../../shared/model';
import { defaultSettings } from '../../shared/settings-registry';
import { soloTeam } from '../../shared/teams';
import { getUi, resetUiForTests, setUi } from '../ui-store';
import { HomePage } from './HomePage';

const transcripts: Record<string, ChatItem[]> = {};
const call = vi.fn(async (method: string, args: unknown[]) => {
  if (method === 'transcript') return transcripts[args[0] as string] ?? [];
  if (method === 'teams') return [];
  return { ok: true, value: undefined };
});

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
    sessions: [{ id: `${id}-chat`, title: id, agent: 'claude' }],
    prs: [],
    prProblemsDismissed: [],
    ...extra,
  } as unknown as Workspace;
}

function permission(extra: object): ChatItem {
  return {
    id: 'p1',
    kind: 'permission',
    tool: 'Bash',
    summary: 'npm test',
    detail: null,
    plan: null,
    questions: null,
    status: 'pending',
    ...extra,
  } as unknown as ChatItem;
}

function appState(extra: object = {}): AppState {
  return {
    repos: [{ id: 'web', name: 'acme-web', defaultBranch: 'main' }],
    workspaces: [],
    askChats: [],
    runs: [],
    agents: [],
    unattendedQueue: [],
    runtime: {},
    runningSessions: [],
    waitingSessions: [],
    dictation: { status: 'missing' },
    settings: {
      ...defaultSettings('/home'),
      defaultAgent: 'claude',
      defaultModels: { claude: 'opus' },
      defaultEffort: { claude: 'high' },
      loadout: [],
      snippets: [],
      claudeAccounts: [],
      claudeAccount: null,
    },
    ...extra,
  } as unknown as AppState;
}

function show(state: AppState) {
  render(
    <HomePage
      state={state}
      missions={missions(state)}
      start={{ kind: 'home' }}
    />,
  );
}

function waiting(items: ChatItem[]) {
  transcripts['login-chat'] = items;
  return appState({
    workspaces: [workspace('login')],
    waitingSessions: ['login-chat'],
    runtime: { login: { status: 'waiting', prs: [] } },
  });
}

const region = (name: string) => screen.getByRole('region', { name });

beforeEach(() => {
  setUi({ newUi: true });
  window.korev = { call, on: () => () => {} } as unknown as Window['korev'];
});

afterEach(() => {
  cleanup();
  resetUiForTests();
  localStorage.clear();
  call.mockClear();
});

describe('Needs you', () => {
  it('says so when nothing needs you', () => {
    show(appState());
    expect(region('Nothing needs you')).toBeTruthy();
    expect(region('Working now').textContent).toContain('No agent is working');
  });

  it('answers the question of an agent without opening its chat', async () => {
    const questions = [
      {
        question: 'Which login?',
        header: 'Login',
        options: [{ label: 'Password' }, { label: 'Passkey' }],
        multiSelect: false,
      },
    ];
    show(waiting([permission({ questions })]));

    const send = await screen.findByRole<HTMLButtonElement>('button', {
      name: 'Send answer',
    });
    expect(send.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Passkey' }));
    fireEvent.click(send);

    expect(call).toHaveBeenCalledWith('respondPermission', [
      'login-chat',
      'p1',
      { allow: true, answers: { 'Which login?': 'Passkey' } },
    ]);
    expect(getUi().missionPage.kind).toBe('home');
  });

  it('allows a command, but never takes the focus from the start box', async () => {
    show(waiting([permission({})]));
    const allow = await screen.findByRole('button', { name: 'Allow' });
    expect(document.activeElement).not.toBe(allow);
    fireEvent.click(allow);
    expect(call).toHaveBeenCalledWith('respondPermission', [
      'login-chat',
      'p1',
      { allow: true },
    ]);
  });

  it('approves a plan', async () => {
    show(waiting([permission({ plan: 'Add a passkey table.' })]));
    expect(await screen.findByText('Add a passkey table.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Approve plan' }));
    expect(call).toHaveBeenCalledWith('respondPermission', [
      'login-chat',
      'p1',
      expect.objectContaining({ allow: true }),
    ]);
  });

  it('answers a mission that reached its cost limit', () => {
    const team = soloTeam(defaultSettings('/home'));
    show(
      appState({
        workspaces: [
          workspace('login', {
            pause: { by: 'cost-limit', at: '', stopped: [], waiting: [] },
            costUsd: 10.5,
            costIsPartial: true,
            teamCopy: { ...team, limits: { ...team.limits, cost: 10 } },
          }),
        ],
      }),
    );
    const needs = region('Needs you').textContent;
    expect(needs).toContain('reached the $10 limit');
    expect(needs).toContain('at least $10.50');
    fireEvent.click(screen.getByRole('button', { name: 'Stop here' }));
    expect(call).toHaveBeenCalledWith('answerCostLimit', ['login', 'stop']);
  });

  it('decides for a run, and shows its decisions only once', () => {
    const gate = (id: string) => ({
      id,
      taskId: 't1',
      question: `Which ${id}?`,
      options: [`Any ${id}`],
      resolution: null,
    });
    show(
      appState({
        workspaces: [workspace('lead'), workspace('worker')],
        runtime: {
          lead: { status: 'idle', prs: [] },
          worker: { status: 'working', prs: [] },
        },
        runs: [
          {
            id: 'r',
            coordinatorWorkspaceId: 'lead',
            coordinatorSessionId: 'lead-chat',
            paused: false,
            questions: [],
            gates: [gate('store'), gate('region')],
            tasks: [
              {
                id: 't1',
                title: 'Save it',
                deps: [],
                status: 'dispatched',
                workspaceId: 'worker',
              },
            ],
          },
        ],
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Any store' }));
    expect(call).toHaveBeenCalledWith('resolveGate', [
      'r',
      'store',
      'Any store',
    ]);
    expect(screen.getAllByText('Which region?')).toHaveLength(1);
  });

  it('shows the answer of a finished agent in short and opens its mission', async () => {
    transcripts['login-chat'] = [
      {
        id: 'a',
        kind: 'assistant',
        text: '## Result\n**Passkeys** work in `login.ts`.\n   ```ts\n   login();\n   ```\n```npm test```\n#605 needs it.',
      },
    ] as ChatItem[];
    show(
      appState({
        workspaces: [
          workspace('login', {
            sessions: [{ id: 'login-chat' }, { id: 'newer-chat' }] as never,
          }),
        ],
        runtime: {
          login: {
            status: 'idle',
            unread: true,
            lastTurn: { sessionId: 'login-chat', error: null },
            prs: [],
          },
        },
      }),
    );
    await within(region('Needs you')).findByText(
      'Passkeys work in login.ts. npm test #605 needs it.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Mark as read' }));
    expect(call).toHaveBeenCalledWith('markRead', ['login']);
    fireEvent.click(screen.getByRole('button', { name: 'login' }));
    expect(getUi().missionPage).toEqual({ kind: 'mission', id: 'login' });
  });
});

it('shows the unread answer of an agent next to the merge', async () => {
  transcripts['login-chat'] = [
    { id: 'a', kind: 'assistant', text: 'Do not merge yet.' },
  ] as ChatItem[];
  show(
    appState({
      workspaces: [workspace('login')],
      runtime: {
        login: {
          status: 'idle',
          unread: true,
          lastTurn: { sessionId: 'login-chat', error: null },
          prs: [
            {
              number: 1,
              url: 'https://github.com/acme/web/pull/1',
              state: 'OPEN',
              mergeable: 'MERGEABLE',
              checks: [],
              unansweredThreads: [],
            },
          ],
        },
      },
    }),
  );
  await screen.findByText('Do not merge yet.');
  screen.getByRole('button', { name: 'Merge' });
});

describe('running and finished work', () => {
  it('shows three running missions and says how many more there are', async () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    show(
      appState({
        workspaces: ids.map((id) => workspace(id)),
        runtime: Object.fromEntries(
          ids.map((id) => [id, { status: 'working', prs: [] }]),
        ),
      }),
    );
    const working = within(region('Working now'));
    expect(working.getAllByRole('article')).toHaveLength(3);
    expect(working.getByText('2 more on the board')).toBeTruthy();
    fireEvent.click(working.getByRole('button', { name: 'Open the board' }));
    await waitFor(() =>
      expect(getUi().missionPage).toEqual({
        kind: 'missions',
        layout: 'board',
      }),
    );
  });

  it('lists what finished since yesterday, newest first', () => {
    const daysAgo = (days: number) =>
      new Date(Date.now() - days * 86_400_000).toISOString();
    const merged = (days: number) =>
      ({
        number: days,
        url: `https://github.com/acme/web/pull/${days}`,
        state: 'MERGED',
        mergedAt: daysAgo(days),
        checks: [],
      }) as unknown as PrStatus;
    show(
      appState({
        workspaces: [
          workspace('long-ago', { archivedAt: daysAgo(3) }),
          workspace('yesterday', { prs: [] }),
          workspace('today', { archivedAt: daysAgo(0) }),
        ],
        runtime: { yesterday: { status: 'idle', prs: [merged(1)] } },
      }),
    );
    const rows = within(region('Since yesterday')).getAllByRole('button');
    expect(rows.map((row) => row.textContent)).toEqual([
      'All history',
      expect.stringContaining('today'),
      expect.stringContaining('yesterday'),
    ]);
  });
});
