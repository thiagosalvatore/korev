import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { missions } from '../../../shared/missions';
import type {
  AppState,
  MissionMerge,
  PauseReason,
  PrStatus,
  Workspace,
} from '../../../shared/model';
import { resetUiForTests } from '../../ui-store';
import { OpenMergeDialog } from './MergeDialog';
import { MissionActions } from './MissionActions';

const answer = async (method: string): Promise<unknown> =>
  method === 'repoIcon' ? null : { ok: true, value: undefined };
const call = vi.fn(answer);

function pr(number: number, head: string, extra: Partial<PrStatus> = {}) {
  return {
    number,
    url: `https://github.com/acme/web/pull/${number}`,
    title: `Title of ${head}`,
    state: 'OPEN',
    isDraft: false,
    mergeable: 'MERGEABLE',
    reviewDecision: null,
    headRefName: head,
    headRefOid: `${head}-1`,
    baseRefName: 'main',
    checks: [],
    stack: null,
    unansweredThreads: [],
    ...extra,
  } as unknown as PrStatus;
}

function app(prs: (PrStatus | null)[], extra: Partial<Workspace> = {}) {
  const workspaces = prs.map((_, index) => ({
    id: `lane-${index}`,
    repoId: index ? 'web' : 'api',
    name: `lane-${index}`,
    label: null,
    branch: `lane-${index}`,
    createdAt: `2026-01-0${index + 1}`,
    groupId: 'mission',
    archivedAt: null,
    sessions: [{ id: `chat-${index}` }],
    prs: [],
    prProblemsDismissed: [],
    prReadyHandled: [],
    ...(index ? {} : extra),
  }));
  return {
    repos: [
      { id: 'api', name: 'acme-api' },
      { id: 'web', name: 'acme-web' },
    ],
    workspaces,
    askChats: [],
    runs: [],
    unattendedQueue: [],
    runningSessions: [],
    waitingSessions: [],
    agents: [],
    settings: { keepPrsReady: false },
    runtime: Object.fromEntries(
      prs.map((entry, index) => [
        `lane-${index}`,
        {
          status: 'idle',
          stats: { additions: 1, deletions: 0 },
          prs: entry ? [entry] : [],
        },
      ]),
    ),
  } as unknown as AppState;
}

const actions = (state: AppState) => (
  <>
    <MissionActions state={state} mission={missions(state)[0]} />
    <OpenMergeDialog state={state} missions={missions(state)} />
  </>
);

beforeEach(() => {
  window.korev = { call, on: () => () => {} } as unknown as Window['korev'];
});

afterEach(() => {
  cleanup();
  call.mockReset().mockImplementation(answer);
  resetUiForTests();
});

const click = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));

describe('MissionActions', () => {
  it('shows the merge order and sends exactly that list', async () => {
    render(actions(app([pr(214, 'endpoint'), pr(92, 'menu')])));
    click('Merge 2');

    const order = screen.getByRole('list', { name: 'Merge order' });
    expect(order.textContent).toMatch(
      /acme-api.*#214.*endpoint.*acme-web.*#92.*menu/,
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Merge 2' })[1]);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(call).toHaveBeenCalledWith('mergeMission', [
      'lane-0',
      [
        expect.objectContaining({ number: 214, headRefOid: 'endpoint-1' }),
        expect.objectContaining({ number: 92, headRefOid: 'menu-1' }),
      ],
    ]);
  });

  it('offers no next step at the cost limit, until you stop there', () => {
    const pausedBy = (by: PauseReason, prs: (PrStatus | null)[]) =>
      actions(
        app(prs, {
          pause: { by, at: '', stopped: [], waiting: [] },
          costLimit: 1,
        }),
      );
    const { rerender } = render(pausedBy('cost-limit', [null]));
    expect(screen.queryAllByRole('button')).toEqual([]);

    rerender(pausedBy('stopped-at-limit', [null]));
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Review' })).toBeTruthy();

    rerender(pausedBy('stopped-at-limit', [pr(214, 'endpoint')]));
    expect(screen.getByRole('button', { name: 'Merge' })).toBeTruthy();
  });

  it('keeps the list you read while the dialog is open', () => {
    const { rerender } = render(actions(app([pr(214, 'endpoint')])));
    click('Merge');
    rerender(actions(app([pr(214, 'endpoint', { headRefOid: 'new' })])));
    fireEvent.click(screen.getAllByRole('button', { name: 'Merge' })[1]);
    expect(call).toHaveBeenCalledWith('mergeMission', [
      'lane-0',
      [expect.objectContaining({ headRefOid: 'endpoint-1' })],
    ]);
  });

  it('shows the new list when Korev refuses the old one', async () => {
    const { rerender } = render(actions(app([pr(214, 'endpoint')])));
    click('Merge');
    rerender(actions(app([pr(214, 'endpoint', { headRefOid: 'new' })])));
    let refuse = (_result: unknown) => {};
    call.mockImplementation(async (method) =>
      method === 'mergeMission'
        ? new Promise((resolve) => (refuse = resolve))
        : null,
    );
    const confirm = () =>
      fireEvent.click(screen.getAllByRole('button', { name: 'Merge' })[1]);
    confirm();
    const newer = pr(214, 'endpoint', { headRefOid: 'newer', title: 'Newer' });
    rerender(actions(app([newer])));
    expect(screen.queryByText('Newer')).toBeNull();
    refuse({ ok: false, message: 'Changed' });

    await screen.findByText('Newer');
    confirm();
    expect(call).toHaveBeenLastCalledWith('mergeMission', [
      'lane-0',
      [expect.objectContaining({ headRefOid: 'newer' })],
    ]);
  });

  it('does not come back when the mission is ready again later', () => {
    const ready = app([pr(214, 'endpoint')]);
    const { rerender } = render(actions(ready));
    click('Merge');
    rerender(actions(app([pr(214, 'endpoint', { state: 'MERGED' })])));
    rerender(actions(ready));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows what merged after a stop, why it stopped, and offers the rest', () => {
    const merged = pr(214, 'endpoint', { state: 'MERGED' });
    const merge = {
      prs: [
        { ...merged, repoId: 'api', workspaceId: 'lane-0', state: 'merged' },
        {
          ...pr(92, 'menu'),
          repoId: 'web',
          workspaceId: 'lane-1',
          state: 'waiting',
        },
      ],
      stoppedAt: '2026-01-03',
      error: '#92 was closed.',
    } as unknown as MissionMerge;
    render(actions(app([merged, pr(92, 'menu')], { merge })));
    click('Merge stopped at 1 of 2');

    expect(screen.getByText('#92 was closed.')).toBeTruthy();
    expect(screen.getByText('Merged')).toBeTruthy();
    click('Merge the rest');
    expect(call).toHaveBeenCalledWith('mergeMission', [
      'lane-0',
      [expect.objectContaining({ number: 92 })],
    ]);
    click('Leave the rest open');
    expect(call).toHaveBeenCalledWith('stopMissionMerge', ['lane-0']);
  });

  it('warns, but still merges', () => {
    const checkRuns = [{ name: 'Fails without the fix', state: 'warned' }];
    render(
      actions(app([pr(97, 'refund')], { checkRuns } as Partial<Workspace>)),
    );
    click('Merge');
    expect(screen.getByRole('dialog').textContent).toContain(
      '1 warning: Fails without the fix. You can still merge.',
    );
  });

  it('offers the pull request that is missing, and the next step of the one there is', () => {
    const { rerender } = render(actions(app([null])));
    click('Create pull request');
    expect(call).toHaveBeenCalledWith('createPr', ['lane-0', 'chat-0']);

    const conflict = pr(1, 'lane-0', { mergeable: 'CONFLICTING' });
    rerender(actions(app([conflict])));
    click('Resolve conflicts');
    expect(call).toHaveBeenCalledWith('resolveConflicts', [
      'lane-0',
      'chat-0',
      1,
    ]);
  });
});
