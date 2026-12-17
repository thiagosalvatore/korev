import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppState } from '../shared/model';
import { showOnBoard } from './actions';
import { EMPTY_BOARD } from './BoardByTask';
import { BoardView } from './BoardView';
import { getUi, resetUiForTests, setUi } from './ui-store';

afterEach(() => {
  cleanup();
  resetUiForTests();
});

beforeEach(() => {
  window.korev = {
    call: vi.fn(async (method: string, args: unknown[]) =>
      method === 'transcript' && args[0] === 's1'
        ? [
            {
              id: 'i1',
              kind: 'assistant',
              text: 'Looked at the form.\nLogin is fixed.',
            },
          ]
        : [],
    ),
    on: () => () => {},
  } as unknown as Window['korev'];
});

function workspace(id: string, repoId: string, sessionId: string) {
  return {
    id,
    repoId,
    name: id,
    label: null,
    branch: `branch-${id}`,
    createdAt: '2026-01-01T00:00:00Z',
    archivedAt: null,
    sessions: [{ id: sessionId, title: id, agent: 'claude' }],
  };
}

const state = {
  repos: [
    { id: 'r1', name: 'korev' },
    { id: 'r2', name: 'site' },
  ],
  folders: [],
  rootOrder: ['r1', 'r2'],
  workspaces: [
    workspace('login', 'r1', 's1'),
    workspace('docs', 'r2', 's2'),
    workspace('old', 'r1', 's3'),
  ],
  runtime: {
    login: { status: 'idle', unread: true, prs: [] },
    docs: { status: 'working', unread: false, prs: [] },
    old: { status: 'idle', unread: false, prs: [] },
  },
  unattendedQueue: [],
} as unknown as AppState;

function column(name: string) {
  return within(screen.getByRole('region', { name }));
}

describe('BoardView', () => {
  it('puts workspaces from every repository in their columns', () => {
    render(<BoardView state={state} />);

    expect(column('Working').getByText('branch-docs')).toBeTruthy();
    expect(column('Working').getByText('site')).toBeTruthy();
    expect(column('Done').getByText('branch-login')).toBeTruthy();
    expect(column('Idle').getByText('branch-old')).toBeTruthy();
    expect(column('Needs you').queryAllByRole('button')).toHaveLength(0);
  });

  it('shows the last line the agent wrote', async () => {
    render(<BoardView state={state} />);

    expect(await column('Done').findByText('Login is fixed.')).toBeTruthy();
  });

  it('opens the workspace of a clicked card', () => {
    render(<BoardView state={state} />);

    fireEvent.click(screen.getByRole('button', { name: 'Workspace login' }));

    expect(getUi().page).toEqual({ kind: 'workspace' });
    expect(getUi().workspaceId).toBe('login');
  });
});

describe('BoardView by task', () => {
  const stageWorkspace = (id: string, extra: Record<string, unknown> = {}) => ({
    ...workspace(id, 'r1', `s-${id}`),
    sessions: [
      {
        id: `s-${id}`,
        title: id,
        agent: 'claude',
        model: 'opus',
        planMode: false,
      },
    ],
    groupId: null,
    folderId: 'checkout',
    awaitsLane: false,
    prs: [],
    prProblemsDismissed: [],
    ...extra,
  });
  const pr = (number: number, head: string, base: string) => ({
    url: `https://github.com/o/r/pull/${number}`,
    number,
    state: 'OPEN',
    isDraft: false,
    mergeable: 'MERGEABLE',
    reviewDecision: 'REVIEW_REQUIRED',
    headRefName: head,
    baseRefName: base,
    createdAt: '2026-01-01T00:00:00Z',
    checks: [],
    stack: null,
    unansweredThreads: [],
  });
  const idle = (extra: Record<string, unknown> = {}) => ({
    status: 'idle',
    unread: false,
    stats: null,
    prs: [],
    ...extra,
  });
  const apiPr = pr(41, 'branch-api', 'main');
  const webPr = pr(43, 'branch-web', 'branch-api');
  const stageState = (extra: Record<string, unknown> = {}) =>
    ({
      ...state,
      settings: { keepPrsReady: false },
      runs: [],
      unattendedQueue: [],
      waitingSessions: [],
      workspaceFolders: [{ id: 'checkout', repoId: 'r1', name: 'Checkout' }],
      workspaces: [
        stageWorkspace('form'),
        stageWorkspace('api', {
          prs: [{ url: apiPr.url, sessionId: null }],
        }),
        stageWorkspace('web', {
          prs: [{ url: webPr.url, sessionId: null }],
        }),
        stageWorkspace('mobile', {
          prs: [{ url: 'https://github.com/o/r/pull/44', sessionId: null }],
        }),
      ],
      runtime: {
        form: idle({ status: 'failed' }),
        api: idle({ prs: [apiPr] }),
        web: idle({ prs: [webPr] }),
        mobile: idle(),
      },
      ...extra,
    }) as unknown as AppState;

  beforeEach(() => setUi({ boardLayout: 'task' }));

  it('switches between the status and task layouts', () => {
    setUi({ boardLayout: 'status' });
    render(<BoardView state={stageState()} />);

    fireEvent.click(screen.getByRole('tab', { name: 'By task' }));

    expect(getUi().boardLayout).toBe('task');
    expect(screen.getByRole('columnheader', { name: 'To test' })).toBeTruthy();
  });

  it('shows each workspace of a folder as a row at its stage', () => {
    render(<BoardView state={stageState()} />);
    const checkout = within(screen.getByRole('region', { name: 'Checkout' }));

    const failed = checkout.getByRole('button', { name: 'form, Build' });
    expect(within(failed).getByText('Needs you')).toBeTruthy();
    const stacked = checkout.getByRole('button', { name: 'web, PR review' });
    expect(within(stacked).getByText('stacked on #41')).toBeTruthy();
    expect(
      checkout.getByRole('button', { name: 'api, PR review' }),
    ).toBeTruthy();
    const loading = checkout.getByRole('button', { name: 'mobile, PR checks' });
    expect(within(loading).getByText('PR #44 · loading')).toBeTruthy();
    expect(checkout.getByText('0 of 4 done')).toBeTruthy();
  });

  it('lists each PR of a stack in one workspace under its row', () => {
    const merged = { ...pr(51, 'one', 'main'), state: 'MERGED' };
    const reviewed = {
      ...pr(52, 'two', 'one'),
      reviewDecision: 'CHANGES_REQUESTED',
    };
    const checking = {
      ...pr(53, 'branch-api', 'two'),
      checks: [{ required: true, state: 'pending' }],
    };
    render(
      <BoardView
        state={stageState({
          workspaces: [stageWorkspace('api'), stageWorkspace('form')],
          runtime: {
            api: idle({ prs: [checking, merged, reviewed] }),
            form: idle({ prs: [apiPr] }),
          },
        })}
      />,
    );

    const stackRows = screen
      .getAllByRole('button', { name: /^#\d+, / })
      .map((row) => row.getAttribute('aria-label'));
    expect(stackRows).toEqual([
      '#51, Merged',
      '#52, PR review',
      '#53, PR checks',
    ]);
    const reviewRow = screen.getByRole('button', { name: '#52, PR review' });
    expect(within(reviewRow).getByText('Changes requested')).toBeTruthy();

    fireEvent.click(reviewRow);

    expect(getUi().workspaceId).toBe('api');
    expect(getUi().workspaces.api?.prUrl).toBe(reviewed.url);
  });

  it('shows the agent review round and the reason a loop ended', () => {
    const loop = (stage: string, reason: unknown = null) => ({
      workflow: { stage, round: 1, armed: false, paused: false, reason },
    });
    render(
      <BoardView
        state={stageState({
          workspaces: [
            stageWorkspace('form', loop('reviewing')),
            stageWorkspace(
              'api',
              loop('idle', { code: 'findings-left', detail: '2' }),
            ),
          ],
          runtime: {
            form: idle({ status: 'working' }),
            api: idle({ stats: { additions: 1, deletions: 0 } }),
          },
        })}
      />,
    );

    const reviewing = screen.getByRole('button', {
      name: 'form, Agent review',
    });
    expect(within(reviewing).getByText('Review 1/2')).toBeTruthy();
    const left = screen.getByRole('button', { name: 'api, To test' });
    expect(
      within(left).getByText('2 blocking findings left after 2 rounds'),
    ).toBeTruthy();
    expect(within(left).getByText('Needs you')).toBeTruthy();
  });

  it('starts a finished swimlane folded', () => {
    const merged = { ...apiPr, state: 'MERGED' };
    render(
      <BoardView
        state={stageState({
          workspaces: [
            stageWorkspace('api', {
              prs: [{ url: apiPr.url, sessionId: null }],
            }),
          ],
          runtime: { api: idle({ prs: [merged] }) },
        })}
      />,
    );

    expect(
      screen
        .getByRole('button', { name: 'Checkout' })
        .getAttribute('aria-expanded'),
    ).toBe('false');
  });

  it('opens a folded swimlane that Show on board points at', () => {
    setUi({ swimlaneFolds: { checkout: true } });
    showOnBoard('checkout', 'Checkout');

    render(<BoardView state={stageState()} />);

    expect(
      screen
        .getByRole('button', { name: 'Checkout' })
        .getAttribute('aria-expanded'),
    ).toBe('true');
    expect(getUi().boardTarget).toBeNull();
  });

  it('says what to do when there are no workspaces', () => {
    render(<BoardView state={stageState({ workspaces: [], runtime: {} })} />);

    expect(screen.getByText(EMPTY_BOARD)).toBeTruthy();
  });

  it('says why GitHub status is missing', () => {
    const runtime = stageState().runtime;
    render(
      <BoardView
        state={stageState({
          runtime: {
            ...runtime,
            form: { ...runtime.form, prPollError: 'gh: not logged in' },
          },
        })}
      />,
    );

    expect(
      screen.getByText('GitHub status unavailable: gh: not logged in'),
    ).toBeTruthy();
  });
});
