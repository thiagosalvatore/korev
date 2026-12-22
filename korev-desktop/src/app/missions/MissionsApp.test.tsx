import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppState, Workspace } from '../../shared/model';
import { defaultSettings } from '../../shared/settings-registry';
import {
  activateTab,
  archiveWorkspace,
  openAsk,
  openDiff,
  openNewWorkspace,
  selectWorkspace,
} from '../actions';
import { CommandPalette } from '../CommandPalette';
import { runCommand, useCommands } from '../useCommands';
import { getUi, resetUiForTests, setUi } from '../ui-store';
import { MissionsApp } from './MissionsApp';

const call = vi.fn(async (..._args: unknown[]): Promise<unknown> => []);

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

const state = {
  repos: [{ id: 'web', name: 'acme-web' }],
  workspaces: [
    workspace('dark-mode'),
    workspace('billing'),
    workspace('old', { archivedAt: '2026-01-02' }),
  ],
  folders: [],
  rootOrder: ['web'],
  workspaceFolders: [],
  askChats: [],
  runs: [],
  unattendedQueue: [],
  automations: [],
  runningSessions: [],
  waitingSessions: [],
  runtime: {
    'dark-mode': { status: 'working', prs: [] },
    billing: { status: 'waiting', prs: [] },
  },
  runningTerminals: [],
  planLimits: {},
  spotlights: {},
  claudeAccountModels: {},
  editors: [],
  agents: [],
  dictation: { status: 'missing' },
  settings: defaultSettings('/home'),
} as unknown as AppState;

beforeEach(() => {
  window.korev = { call, on: () => () => {} } as unknown as Window['korev'];
});

afterEach(() => {
  cleanup();
  resetUiForTests();
  call.mockClear();
});

function search(query: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), {
    target: { value: query },
  });
}

describe('the switch', () => {
  it('shows the new UI in the command menu only for its full name', () => {
    setUi({ palette: 'all' });
    render(<CommandPalette state={state} />);
    const option = () =>
      screen.queryByRole('option', { name: 'Try the new Korev' });

    search('new korev');
    expect(option()).toBeNull();
    search('try the new korev');
    fireEvent.click(option()!);

    expect(getUi()).toMatchObject({ newUi: true, palette: false });
  });

  it('goes back to the old UI from the command menu', () => {
    setUi({ newUi: true });
    render(<MissionsApp state={state} />);
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.click(
      screen.getByRole('option', { name: 'Go back to the current Korev' }),
    );
    expect(getUi().newUi).toBe(false);
  });
});

describe('MissionsApp', () => {
  it('lists open missions by what they need and opens one', () => {
    setUi({ newUi: true });
    render(<MissionsApp state={state} />);
    const list = screen.getByRole('navigation', { name: 'Missions' });

    expect(list.textContent).toMatch(/Needs you.*billing.*Working.*dark-mode/);
    expect(list.textContent).not.toContain('old');

    fireEvent.click(within(list).getByRole('button', { name: /billing/ }));
    expect(getUi().missionPage).toEqual({ kind: 'mission', id: 'billing' });
    expect(screen.getByRole('heading', { name: 'billing' })).toBeTruthy();
  });

  it.each([
    ['Home', 'What do you want to do?'],
    ['Pull requests', 'Pull requests'],
    ['Scheduled', 'Scheduled'],
    ['All missions', 'All missions'],
    ['Settings', 'General'],
  ])('opens %s from the sidebar', (entry, title) => {
    setUi({ newUi: true, missionPage: { kind: 'mission', id: 'billing' } });
    render(<MissionsApp state={state} />);
    fireEvent.click(screen.getByRole('button', { name: entry }));
    expect(screen.getByRole('heading', { name: title })).toBeTruthy();
  });
});

describe('the menu of a mission in the sidebar', () => {
  const openRowMenu = (title: string) => {
    const list = screen.getByRole('navigation', { name: 'Missions' });
    const row = within(list).getByRole('button', { name: new RegExp(title) });
    fireEvent.click(
      within(row.parentElement!).getByRole('button', {
        name: 'Mission actions',
      }),
    );
  };

  beforeEach(() => {
    setUi({ newUi: true });
    call.mockImplementation(async (method) =>
      method === 'archiveMission' ? { ok: true, value: undefined } : [],
    );
  });

  afterEach(() => {
    call.mockImplementation(async () => []);
  });

  it('archives an unfinished mission after it asks, and stays on the page', () => {
    render(<MissionsApp state={state} />);
    openRowMenu('billing');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Archive' }));
    const dialog = screen.getByRole('dialog', { name: 'Archive billing?' });
    expect(call).not.toHaveBeenCalledWith('archiveMission', expect.anything());

    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));

    expect(call).toHaveBeenCalledWith('archiveMission', [['billing']]);
    expect(getUi().missionPage).toEqual({ kind: 'home' });
  });

  it('archives a question at once, and cannot rename it', () => {
    const ask = {
      id: 'why',
      repoIds: ['web'],
      createdAt: '2026-01-01',
      archivedAt: null,
      session: { id: 'why-chat', title: 'Why is it slow', agent: 'claude' },
    };
    render(
      <MissionsApp
        state={{ ...state, askChats: [ask] } as unknown as AppState}
      />,
    );
    openRowMenu('Why is it slow');
    expect(screen.queryByRole('menuitem', { name: 'Rename' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Archive' }));
    expect(call).toHaveBeenCalledWith('archiveAskChat', ['why']);
  });

  it('keeps the name you type when the mission moves to another group', () => {
    const { rerender } = render(<MissionsApp state={state} />);
    openRowMenu('dark-mode');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Mission name' }), {
      target: { value: 'Night theme' },
    });

    const runtime = {
      ...state.runtime,
      'dark-mode': { status: 'waiting', prs: [] },
    };
    rerender(
      <MissionsApp state={{ ...state, runtime } as unknown as AppState} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));

    expect(call).toHaveBeenCalledWith('renameWorkspace', [
      'dark-mode',
      'Night theme',
    ]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('has no menu for a mission that waits in the queue', () => {
    const queued = { id: 'later', repoId: 'web', prompt: 'Fix the login' };
    render(
      <MissionsApp
        state={
          {
            ...state,
            workspaces: [],
            unattendedQueue: [queued],
          } as unknown as AppState
        }
      />,
    );
    const list = screen.getByRole('navigation', { name: 'Missions' });
    expect(list.textContent).toContain('Fix the login');
    expect(
      within(list).queryByRole('button', { name: 'Mission actions' }),
    ).toBeNull();
  });
});

describe('commands in the new UI', () => {
  it('never act on the workspace that the old UI had open', () => {
    setUi({ newUi: true, workspaceId: 'dark-mode' });
    runCommand(state, 'archive-workspace');
    runCommand(state, 'create-pr');
    runCommand(state, 'cancel-agent');
    expect(call).not.toHaveBeenCalled();
  });

  it('open the new pages', () => {
    setUi({ newUi: true });
    runCommand(state, 'toggle-board');
    expect(getUi().missionPage).toEqual({ kind: 'missions', layout: 'board' });
    runCommand(state, 'show-settings');
    expect(getUi().missionPage).toEqual({
      kind: 'settings',
      section: 'general',
    });
    runCommand(state, 'new-workspace');
    expect(getUi().missionPage).toEqual({ kind: 'home' });
  });

  it('open the merge dialog of the mission, and merge nothing themselves', () => {
    const pr = {
      state: 'OPEN',
      checks: [],
      stack: null,
      unansweredThreads: [],
    };
    const ready = {
      ...state,
      runtime: { ...state.runtime, billing: { status: 'idle', prs: [pr] } },
    } as unknown as AppState;
    setUi({ newUi: true, missionPage: { kind: 'mission', id: 'dark-mode' } });
    runCommand(ready, 'merge-pr');
    expect(getUi().mergeDialog).toBeNull();

    setUi({ missionPage: { kind: 'mission', id: 'billing' } });
    runCommand(ready, 'merge-pr');
    expect(getUi().mergeDialog).toBe('billing');
    expect(call).not.toHaveBeenCalled();
  });
});

describe('usage', () => {
  it('shows the highest plan limit, and every limit that still counts', () => {
    const limit = (label: string, usedPercent: number, resetsAt: number) => ({
      label,
      usedPercent,
      resetsAt,
    });
    const later = Date.now() + 60_000;
    setUi({ newUi: true });
    render(
      <MissionsApp
        state={{
          ...state,
          planLimits: {
            'claude:default': [
              limit('5-hour limit', 38, later),
              limit('Weekly limit', 99, 1),
            ],
            codex: [limit('5-hour limit', 9, later)],
          },
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Usage 38%' }));
    const usage = screen.getByRole('dialog', { name: 'Usage' });
    expect(usage.textContent).toMatch(/Claude.*38%.*Codex.*9%/);
    expect(usage.textContent).not.toContain('Weekly limit');
  });
});

describe('many missions', () => {
  const crowded = {
    ...state,
    workspaces: Array.from({ length: 7 }, (_, index) =>
      workspace(`quiet-${index + 1}`, { createdAt: `2026-01-0${index + 1}` }),
    ),
    runtime: {},
  } as unknown as AppState;
  const rows = () =>
    within(screen.getByRole('navigation', { name: 'Missions' }))
      .getAllByRole('button')
      .map((row) => row.textContent)
      .filter(Boolean);
  const shows = (...names: string[]) =>
    names.map((name) => expect.stringContaining(name));

  beforeEach(() => setUi({ newUi: true }));

  it('shows the newest five of a group, the open mission, and the rest on demand', () => {
    setUi({ missionPage: { kind: 'mission', id: 'quiet-1' } });
    render(<MissionsApp state={crowded} />);
    expect(rows()).toEqual(
      shows(
        'quiet-7',
        'quiet-6',
        'quiet-5',
        'quiet-4',
        'quiet-3',
        'quiet-1',
        'Show 1 more',
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show 1 more' }));
    expect(rows()).toHaveLength(8);
    expect(rows().at(-1)).toBe('Show fewer');
  });

  it('steps through every mission, and picks the rows of the sidebar by number', () => {
    const openId = () => {
      const { missionPage } = getUi();
      return missionPage.kind === 'mission' && missionPage.id;
    };
    runCommand(crowded, 'previous-workspace');
    expect(openId()).toBe('quiet-1');
    runCommand(crowded, 'next-workspace');
    expect(openId()).toBe('quiet-7');
    runCommand(crowded, 'next-workspace');
    expect(openId()).toBe('quiet-6');
    runCommand(crowded, 'select-workspace-3');
    expect(openId()).toBe('quiet-5');
    runCommand(crowded, 'select-workspace-9');
    expect(openId()).toBe('quiet-5');
  });
});

describe('⌘K in the new UI', () => {
  const option = (name: RegExp) => screen.findByRole('option', { name });

  beforeEach(() => {
    setUi({ newUi: true, palette: 'all' });
    call.mockImplementation(async (method) =>
      method === 'searchChats'
        ? [
            {
              sessionId: 'old-chat',
              owner: { kind: 'workspace', id: 'old' },
              title: 'Rate limits',
              snippet: 'the limit is 40',
            },
          ]
        : [],
    );
  });

  afterEach(() => {
    call.mockImplementation(async () => []);
  });

  it('finds a chat and opens it without taking its mission out of history', async () => {
    render(<MissionsApp state={state} />);
    search('limit');
    fireEvent.click(await option(/Rate limits/));

    expect(getUi().missionPage).toMatchObject({ kind: 'mission', id: 'old' });
    expect(getUi().workspaces.old.activeKey).toBe('chat:old-chat');
    expect(call).not.toHaveBeenCalledWith(
      'restoreWorkspace',
      expect.anything(),
    );
  });

  it.each([
    ['side by side', { kind: 'missions', layout: 'side-by-side' }],
    ['scheduled', { kind: 'scheduled' }],
    ['acme-web settings', { kind: 'settings', section: 'repo:web' }],
    ['old', { kind: 'mission', id: 'old' }],
  ])('opens %s', async (query, page) => {
    render(<MissionsApp state={state} />);
    search(query);
    fireEvent.click(await option(new RegExp(query, 'i')));
    expect(getUi().missionPage).toEqual(page);
  });
});

describe('opening things in the new UI', () => {
  const lanes = {
    ...state,
    workspaces: [
      workspace('lead', { groupId: 'g', createdAt: '2026-01-01' }),
      workspace('worker', { groupId: 'g', createdAt: '2026-01-02' }),
      workspace('gone', {
        groupId: 'g',
        createdAt: '2026-01-03',
        archivedAt: '2026-01-04',
      }),
    ],
    runtime: {
      lead: { status: 'idle', prs: [] },
      worker: { status: 'idle', prs: [] },
      gone: { status: 'idle', prs: [] },
    },
  } as unknown as AppState;

  beforeEach(() => setUi({ newUi: true }));

  it('shows the mission of any of its workspaces, and clears its unread marks', () => {
    selectWorkspace('worker');
    render(<MissionsApp state={lanes} />);
    expect(screen.getByRole('heading', { name: 'lead' })).toBeTruthy();
    expect(call).toHaveBeenCalledWith('focusWorkspaces', [['worker', 'lead']]);
  });

  it('clears the unread marks again when you open the same mission again', () => {
    selectWorkspace('lead');
    render(<MissionsApp state={lanes} />);
    call.mockClear();
    act(() => selectWorkspace('lead'));
    expect(call).toHaveBeenCalledWith('focusWorkspaces', [['lead', 'worker']]);
  });

  it('stays on the page when a notification has no workspace', () => {
    const listeners: Record<string, (payload: unknown) => void> = {};
    window.korev = {
      call,
      on: (event: string, listener: (payload: unknown) => void) => {
        listeners[event] = listener;
        return () => {};
      },
    } as unknown as Window['korev'];
    renderHook(() => useCommands(lanes));

    listeners['focus-workspace']('');
    expect(getUi().missionPage).toEqual({ kind: 'home' });
    listeners['focus-workspace']('worker');
    expect(getUi().missionPage).toEqual({ kind: 'mission', id: 'worker' });
  });

  it('opens Home to start work or to ask, and a question by its id', () => {
    openNewWorkspace('web', true);
    expect(getUi().missionPage).toMatchObject({
      kind: 'home',
      mode: 'build',
      repoIds: ['web'],
      worksAlone: true,
    });
    openAsk(null, ['web']);
    expect(getUi().missionPage).toMatchObject({ kind: 'home', mode: 'ask' });
    openAsk('question');
    expect(getUi().missionPage).toEqual({ kind: 'mission', id: 'question' });
  });

  it('keeps the open chat when a diff opens next to it', () => {
    selectWorkspace('lead');
    activateTab('lead', 'chat:lead-chat');
    openDiff('lead');
    expect(getUi().workspaces.lead).toMatchObject({
      activeKey: 'chat:lead-chat',
      workKey: 'diff',
    });
  });

  it('stays on a mission after you archive it', async () => {
    setUi({ workspaceId: 'billing' });
    selectWorkspace('billing');
    call.mockResolvedValueOnce({ ok: true, value: undefined });
    await archiveWorkspace(state, state.workspaces[1]);
    expect(getUi().missionPage).toEqual({ kind: 'mission', id: 'billing' });
  });
});
