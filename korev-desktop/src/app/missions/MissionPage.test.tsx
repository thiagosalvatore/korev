import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppState, Workspace } from '../../shared/model';
import { defaultSettings } from '../../shared/settings-registry';
import {
  openDiff,
  openFoundChat,
  selectWorkspace,
  sendDiffComments,
} from '../actions';
import { getUi, resetUiForTests, setUi, updateWorkspaceUi } from '../ui-store';
import { runCommand } from '../useCommands';
import { MissionsApp } from './MissionsApp';
import {
  AGENT_CHAT_TAB,
  isWorkOnScreen,
  openTasks,
  openWork,
  TERMINAL_TAB,
} from './navigation';

vi.mock('../XTerm', () => ({ XTerm: () => null }));

const HIDDEN_BESIDE_CHAT = '@4xl:hidden';
const OK = { ok: true, value: undefined };
const replies: Record<string, unknown> = {};
const call = vi.fn(async (method: string, _args: unknown[]) =>
  method in replies ? replies[method] : [],
);

function chat(id: string, title = id) {
  return { id, title, agent: 'claude', model: '', effort: '', fast: false };
}

function workspace(id: string, extra: Partial<Workspace> = {}): Workspace {
  return {
    id,
    repoId: 'web',
    name: id,
    label: null,
    branch: `dev/${id}`,
    baseBranch: 'main',
    createdAt: '2026-01-01',
    groupId: null,
    archivedAt: null,
    sessions: [chat(`${id}-chat`)],
    prs: [],
    prProblemsDismissed: [],
    ...extra,
  } as unknown as Workspace;
}

function stateWith(
  workspaces: Workspace[],
  extra: Partial<AppState> = {},
): AppState {
  return {
    repos: [{ id: 'web', name: 'acme-web' }],
    workspaces,
    folders: [],
    rootOrder: ['web'],
    workspaceFolders: [],
    askChats: [],
    runs: [],
    unattendedQueue: [],
    automations: [],
    runningSessions: [],
    waitingSessions: [],
    runningTerminals: [],
    planLimits: {},
    spotlights: {},
    claudeAccountModels: {},
    editors: [{ id: 'cursor', label: 'Cursor' }],
    agents: [],
    runtime: Object.fromEntries(
      workspaces.map(({ id }) => [id, { status: 'idle', prs: [] }]),
    ),
    settings: defaultSettings('/home'),
    ...extra,
  } as unknown as AppState;
}

const lanes = stateWith([
  workspace('lead', { groupId: 'g', createdAt: '2026-01-01' }),
  workspace('worker', { groupId: 'g', createdAt: '2026-01-02' }),
]);

const ledByRun = {
  ...lanes,
  runs: [
    {
      id: 'run',
      coordinatorSessionId: 'lead-chat',
      coordinatorWorkspaceId: 'lead',
      parentRunId: null,
      createdAt: '2026-01-01',
      tasks: [
        {
          id: 'docs',
          spec: 'Write docs',
          deps: [],
          status: 'dispatched',
          workspaceId: 'worker',
        },
      ],
      questions: [],
      gates: [],
    },
  ],
} as unknown as AppState;

function menuItem(name: string | RegExp) {
  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  fireEvent.click(screen.getByRole('menuitem', { name }));
}

beforeEach(() => {
  window.korev = { call, on: () => () => {} } as unknown as Window['korev'];
  replies.workspaceConfig = {
    archiveOnMerge: false,
    deleteBranchOnArchive: false,
    runScripts: [],
    previewUrls: [],
  };
  replies.archiveMission = OK;
  replies.restoreMission = OK;
  setUi({ newUi: true });
  Element.prototype.checkVisibility = function (this: Element) {
    return !this.classList.contains(HIDDEN_BESIDE_CHAT);
  };
});

afterEach(() => {
  cleanup();
  resetUiForTests();
  call.mockClear();
  for (const method of Object.keys(replies)) delete replies[method];
});

describe('mission page', () => {
  it('asks before it archives every workspace of an unfinished mission', async () => {
    selectWorkspace('lead');
    render(<MissionsApp state={lanes} />);
    menuItem(/Archive/);
    const confirm = await screen.findByRole('button', { name: 'Archive' });
    expect(call).not.toHaveBeenCalledWith('archiveMission', expect.anything());

    fireEvent.click(confirm);

    expect(call).toHaveBeenCalledWith('archiveMission', [['lead', 'worker']]);
  });

  it('shows the chat of a worker that a search found in an archived mission', () => {
    const workspaces = ledByRun.workspaces.map((ws) => ({
      ...ws,
      archivedAt: '2026-01-05',
    }));
    const archived = { ...ledByRun, workspaces };
    setUi({ newUi: true });
    openFoundChat(archived, workspaces[1], 'worker-chat');
    render(<MissionsApp state={archived} />);
    expect(call).toHaveBeenCalledWith('transcript', ['worker-chat']);
    expect(call).not.toHaveBeenCalledWith('transcript', ['lead-chat']);
  });

  it('picks the only open answer with a number key, but not while you type', async () => {
    replies.resolveGate = OK;
    replies.transcript = [{ id: 'u', kind: 'user', text: 'Go', at: '' }];
    const gate = {
      id: 'g1',
      taskId: 'docs',
      question: 'Drop the old table?',
      options: ['yes', 'no'],
      resolution: null,
    };
    const [run] = ledByRun.runs;
    const withGates = (...gates: unknown[]) =>
      ({ ...ledByRun, runs: [{ ...run, gates }] }) as AppState;
    document.elementFromPoint = () =>
      screen.queryByRole('button', { name: 'no' });
    selectWorkspace('lead');
    const { rerender } = render(<MissionsApp state={withGates(gate)} />);
    const chatPane = screen.getByRole('region', { name: 'Chat' });
    await within(chatPane).findByText('Drop the old table?');
    expect(document.activeElement).toBe(document.body);
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Message' }), {
      key: '2',
    });
    rerender(<MissionsApp state={withGates(gate, { ...gate, id: 'g2' })} />);
    fireEvent.keyDown(document.body, { key: '2' });
    expect(call).not.toHaveBeenCalledWith('resolveGate', expect.anything());

    rerender(<MissionsApp state={withGates(gate)} />);
    fireEvent.keyDown(document.body, { key: '2' });
    expect(call).toHaveBeenCalledWith('resolveGate', ['run', 'g1', 'no']);
  });

  it('reopens an archived mission from its page', () => {
    const archived = workspace('old', { archivedAt: '2026-01-05' });
    selectWorkspace('old');
    render(<MissionsApp state={stateWith([archived])} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reopen' }));
    expect(call).toHaveBeenCalledWith('restoreMission', [['old']]);
  });

  it('shows the chats of a mission as tabs', async () => {
    const two = workspace('two', {
      sessions: [chat('a', 'First chat'), chat('b', 'Second chat')] as never,
    });
    selectWorkspace('two');
    render(<MissionsApp state={stateWith([two])} />);
    fireEvent.click(screen.getByRole('tab', { name: 'First chat' }));
    await waitFor(() => expect(call).toHaveBeenCalledWith('transcript', ['a']));
  });

  it('shows a question that has no workspace', () => {
    const ask = {
      id: 'ask',
      repoIds: ['web'],
      session: chat('ask-chat', 'Where are the limits?'),
      createdAt: '2026-01-01',
    };
    selectWorkspace('ask');
    render(<MissionsApp state={stateWith([], { askChats: [ask] as never })} />);
    expect(
      screen.getByRole('heading', { name: ask.session.title }),
    ).toBeTruthy();
    expect(call).toHaveBeenCalledWith('focusAsk', ['ask']);
  });
});

describe('work of a mission', () => {
  const change = {
    path: 'limits.ts',
    status: 'M',
    additions: 1,
    deletions: 0,
  };
  const comment = {
    id: 'c1',
    file: 'limits.ts',
    line: 2,
    code: 'const LIMIT = 100;',
    body: 'Read this from the settings',
  };

  it('sends the comments on a diff to the agent that owns the branch', async () => {
    replies.changes = [change];
    replies.fileDiff = '@@ -1 +1,2 @@\n a\n+const LIMIT = 100;';
    replies.send = OK;
    openWork('worker');
    updateWorkspaceUi('worker', () => ({ comments: [comment] }));
    render(<MissionsApp state={ledByRun} />);

    fireEvent.click(await screen.findByRole('button', { name: /1 comment/ }));

    await waitFor(() =>
      expect(getUi().workspaces.worker).toMatchObject({
        comments: [],
        workKey: AGENT_CHAT_TAB,
      }),
    );
    expect(call).toHaveBeenCalledWith('send', [
      'worker-chat',
      expect.objectContaining({ text: expect.stringContaining(comment.body) }),
    ]);
  });

  it('keeps the comments when they cannot be sent', async () => {
    replies.changes = [change];
    replies.fileDiff = '';
    replies.send = Promise.reject(new Error('Chat is gone'));
    openWork('worker');
    updateWorkspaceUi('worker', () => ({ comments: [comment] }));
    await act(() => sendDiffComments(ledByRun, ledByRun.workspaces[1]));
    expect(getUi().workspaces.worker.comments).toEqual([comment]);
  });

  it('does not answer a question with comments on the diff', async () => {
    updateWorkspaceUi('worker', () => ({ comments: [comment] }));
    const waiting = { ...ledByRun, waitingSessions: ['worker-chat'] };
    await sendDiffComments(waiting, waiting.workspaces[1]);
    expect(call).not.toHaveBeenCalledWith('send', expect.anything());
    expect(getUi().workspaces.worker.comments).toEqual([comment]);
  });

  it('stays on the same tab when a worker starts to wait', () => {
    openWork('worker');
    const { rerender } = render(<MissionsApp state={ledByRun} />);
    rerender(
      <MissionsApp state={{ ...ledByRun, waitingSessions: ['worker-chat'] }} />,
    );
    expect(
      screen.getByRole('tab', { name: 'Changes', selected: true }),
    ).toBeTruthy();
  });

  it('opens the chat of a worker that waits for an answer', () => {
    selectWorkspace('lead');
    openWork('worker');
    render(
      <MissionsApp state={{ ...ledByRun, waitingSessions: ['worker-chat'] }} />,
    );
    expect(
      screen.getByRole('tab', { name: 'Agent chat', selected: true }),
    ).toBeTruthy();
  });

  it('shows only the chat of an archived worker', () => {
    const state = {
      ...ledByRun,
      workspaces: ledByRun.workspaces.map((ws) =>
        ws.id === 'worker' ? { ...ws, archivedAt: '2026-01-05' } : ws,
      ),
    };
    openWork('worker', TERMINAL_TAB);
    render(<MissionsApp state={state} />);
    const work = screen.getByRole('tablist', { name: 'Work' });
    expect(within(work).getAllByRole('tab')).toHaveLength(1);
  });
});

describe('split between the chat and the work', () => {
  const PAGE_WIDTH = 1000;
  const alone = stateWith([workspace('alone')]);
  const withStats = {
    ...alone,
    runtime: {
      alone: {
        ...alone.runtime.alone,
        stats: { additions: 3, deletions: 0 },
      },
    },
  } as AppState;

  it('shows only the chat until the mission has changes', () => {
    selectWorkspace('alone');
    const { rerender } = render(<MissionsApp state={alone} />);
    expect(screen.getByRole('button', { name: 'Show the work' })).toBeTruthy();

    rerender(<MissionsApp state={withStats} />);
    expect(screen.getByRole('button', { name: 'Hide the work' })).toBeTruthy();
  });

  it('opens and hides the work of a mission without changes', () => {
    selectWorkspace('alone');
    render(<MissionsApp state={alone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show the work' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hide the work' }));
    expect(screen.getByRole('button', { name: 'Show the work' })).toBeTruthy();
  });

  it('still opens the work at the first change after you hid it empty', () => {
    selectWorkspace('alone');
    const { rerender } = render(<MissionsApp state={alone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show the work' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Terminal' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hide the work' }));
    expect(screen.getByRole('button', { name: 'Show the work' })).toBeTruthy();

    rerender(<MissionsApp state={withStats} />);
    fireEvent.click(screen.getByRole('button', { name: 'Hide the work' }));
    expect(getUi().workHidden).toBe(true);
  });

  it('forgets that you opened the work when you go to another mission', () => {
    const two = stateWith([workspace('alone'), workspace('other')]);
    selectWorkspace('alone');
    render(<MissionsApp state={two} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show the work' }));
    act(() => selectWorkspace('other'));
    expect(screen.getByRole('button', { name: 'Show the work' })).toBeTruthy();
  });

  it('moves with the arrow keys, keeps room for both panes, and resets', () => {
    selectWorkspace('alone');
    render(<MissionsApp state={withStats} />);
    const handle = screen.getByRole('separator', { name: 'Resize the panes' });
    const split = handle.parentElement?.parentElement as HTMLElement;
    split.getBoundingClientRect = () => new DOMRect(0, 0, PAGE_WIDTH, 0);

    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(getUi().chatShare).toBeCloseTo(4 / 9 + 0.02);

    for (let press = 0; press < 20; press += 1)
      fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(getUi().chatShare).toBeCloseTo(0.68);

    fireEvent.doubleClick(handle);
    expect(getUi().chatShare).toBeNull();
  });
});

describe('commands on a mission', () => {
  it('act on the workspace that is on the screen', () => {
    selectWorkspace('worker');
    render(<MissionsApp state={lanes} />);
    runCommand(lanes, 'cancel-agent');
    expect(call).toHaveBeenCalledWith('stop', ['worker-chat']);
    call.mockClear();

    selectWorkspace('lead');
    runCommand(lanes, 'cancel-agent');
    expect(call).toHaveBeenCalledWith('stop', ['lead-chat']);
  });

  it('act on the open lead when the oldest workspace is archived', () => {
    const state = stateWith([
      workspace('first', { groupId: 'g', archivedAt: '2026-01-04' }),
      workspace('second', { groupId: 'g', createdAt: '2026-01-02' }),
    ]);
    selectWorkspace('first');
    runCommand(state, 'open-in');
    expect(call).toHaveBeenCalledWith('openIn', ['second', 'cursor']);
  });

  it('open a file of the workspace on the screen', async () => {
    replies.listFiles = ['src/limits.ts'];
    openWork('worker');
    render(<MissionsApp state={ledByRun} />);
    act(() => runCommand(ledByRun, 'quick-open'));
    fireEvent.click(await screen.findByText('limits.ts'));
    expect(call).toHaveBeenCalledWith('listFiles', ['worker']);
    expect(getUi().workspaces.worker.workKey).toBe('file:src/limits.ts');
  });

  it('do nothing on the other pages', () => {
    selectWorkspace('lead');
    setUi({ missionPage: { kind: 'pull-requests' } });
    for (const command of [
      'cancel-agent',
      'archive-workspace',
      'run-script',
      'open-diff',
      'toggle-terminal',
      'create-pr',
      'quick-open',
    ] as const)
      runCommand(lanes, command);
    expect(call).not.toHaveBeenCalled();
    expect(getUi().missionPage).toEqual({ kind: 'pull-requests' });
  });

  it('act on the lead when the work of a worker is hidden', () => {
    openWork('worker');
    render(<MissionsApp state={ledByRun} />);
    runCommand(ledByRun, 'cancel-agent');
    expect(call).toHaveBeenCalledWith('stop', ['worker-chat']);
    call.mockClear();

    act(() => runCommand(ledByRun, 'toggle-panel'));
    runCommand(ledByRun, 'cancel-agent');
    expect(call).toHaveBeenCalledWith('stop', ['lead-chat']);
  });

  it('leave the work before they close a chat', async () => {
    const two = stateWith([
      workspace('two', { sessions: [chat('a'), chat('b')] as never }),
    ]);
    openDiff('two');
    render(<MissionsApp state={two} />);
    act(() => runCommand(two, 'close-tab'));
    expect(isWorkOnScreen()).toBe(false);
    expect(call).not.toHaveBeenCalledWith('closeSession', expect.anything());

    runCommand(two, 'close-tab');
    expect(call).toHaveBeenCalledWith('closeSession', ['two', 'a']);
  });

  it('leave the hidden tabs of the lead alone while the tasks show', () => {
    updateWorkspaceUi('lead', () => ({
      extraTabs: [{ kind: 'terminal', id: 't', preset: 'shell' }],
      workKey: 'terminal:t',
    }));
    openTasks('lead');
    render(<MissionsApp state={ledByRun} />);
    runCommand(ledByRun, 'close-tab');
    expect(getUi().workspaces.lead.extraTabs).toHaveLength(1);
    expect(getUi().workHidden).toBe(true);

    updateWorkspaceUi('lead', () => ({ workKey: TERMINAL_TAB }));
    openTasks('lead');
    runCommand(ledByRun, 'toggle-terminal');
    expect(getUi().workspaces.lead.workKey).toBe(TERMINAL_TAB);
  });

  it('bring back a hidden terminal', () => {
    openWork('lead', TERMINAL_TAB);
    render(<MissionsApp state={lanes} />);
    act(() => runCommand(lanes, 'toggle-panel'));
    runCommand(lanes, 'toggle-terminal');
    expect(getUi().workHidden).toBe(false);
    expect(getUi().workspaces.lead.workKey).toBe(TERMINAL_TAB);
  });

  it('act on the lead when an older workspace gives the mission its id', () => {
    const state = {
      ...ledByRun,
      workspaces: ledByRun.workspaces.map((ws) =>
        ws.id === 'worker' ? { ...ws, createdAt: '2025-12-31' } : ws,
      ),
    };
    selectWorkspace('worker');
    render(<MissionsApp state={state} />);
    runCommand(state, 'cancel-agent');
    expect(call).toHaveBeenCalledWith('stop', ['lead-chat']);
  });

  it('open the work of a worker next to the chat of its lead', () => {
    openDiff('worker');
    expect(getUi()).toMatchObject({
      missionPage: { kind: 'mission', id: 'worker', focus: true },
      missionPane: 'work',
    });
  });
});
