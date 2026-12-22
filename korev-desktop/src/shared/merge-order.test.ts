import { describe, expect, it } from 'vitest';
import { mergePlan, mergeUnits } from './merge-order';
import { missions } from './missions';
import type { AppState, OrchestrationTask, PrStatus, Workspace } from './model';

const URLS: Record<string, string> = {
  api: 'https://github.com/acme/api/pull/',
  web: 'https://github.com/acme/web/pull/',
};

function pr(
  number: number,
  head: string,
  extra: Partial<PrStatus> = {},
): PrStatus {
  return {
    number,
    title: head,
    state: 'OPEN',
    isDraft: false,
    mergeable: 'MERGEABLE',
    reviewDecision: null,
    headRefName: head,
    headRefOid: `${head}-commit`,
    baseRefName: 'main',
    checks: [],
    stack: null,
    unansweredThreads: [],
    ...extra,
  } as PrStatus;
}

interface Lane {
  id: string;
  repoId?: string;
  after?: string[];
  prs: PrStatus[];
}

function mission(lanes: Lane[]) {
  const workspaces = [{ id: 'lead' }, ...lanes].map((lane, index) => ({
    id: lane.id,
    repoId: 'repoId' in lane ? lane.repoId : 'web',
    name: lane.id,
    label: null,
    branch: lane.id,
    createdAt: `2026-01-0${index + 1}`,
    groupId: 'group',
    archivedAt: null,
    sessions: [],
    prs: [],
    prProblemsDismissed: [],
    prReadyHandled: [],
  })) as unknown as Workspace[];
  const tasks = lanes.map(
    (lane) =>
      ({
        id: lane.id,
        title: lane.id,
        deps: lane.after ?? [],
        status: 'completed',
        workspaceId: lane.id,
        repoId: null,
      }) as unknown as OrchestrationTask,
  );
  const state = {
    repos: [],
    workspaces,
    askChats: [],
    runs: [
      {
        id: 'run',
        coordinatorWorkspaceId: 'lead',
        tasks,
        questions: [],
        gates: [],
      },
    ],
    unattendedQueue: [],
    runningSessions: [],
    waitingSessions: [],
    settings: { keepPrsReady: false },
    runtime: Object.fromEntries(
      lanes.map((lane) => [
        lane.id,
        {
          status: 'idle',
          prs: lane.prs.map((entry) => ({
            ...entry,
            url: `${URLS[lane.repoId ?? 'web']}${entry.number}`,
          })),
        },
      ]),
    ),
  } as unknown as AppState;
  return { state, mission: missions(state)[0] };
}

function plan(lanes: Lane[]) {
  const built = mission(lanes);
  return mergePlan(built.state, built.mission);
}

const numbers = (prs: { number: number }[]) => prs.map(({ number }) => number);

describe('mergePlan', () => {
  it('merges a task after the tasks it needs, also through a task without a pull request', () => {
    const { ready, notReady } = plan([
      { id: 'guide', after: ['checked'], prs: [pr(93, 'guide')] },
      { id: 'checked', after: ['endpoint'], prs: [] },
      { id: 'endpoint', repoId: 'api', prs: [pr(214, 'endpoint')] },
    ]);

    expect(numbers(ready)).toEqual([214, 93]);
    expect(notReady).toEqual([]);
    expect(ready[0]).toEqual({
      workspaceId: 'endpoint',
      repoId: 'api',
      number: 214,
      url: `${URLS.api}214`,
      title: 'endpoint',
      headRefName: 'endpoint',
      headRefOid: 'endpoint-commit',
      baseRefName: 'main',
      stacked: false,
      state: 'waiting',
    });
  });

  it('merges the pull requests of one workspace from the bottom of the stack', () => {
    const { ready } = plan([
      {
        id: 'top',
        prs: [
          pr(3, 'top', { baseRefName: 'middle' }),
          pr(1, 'bottom'),
          pr(2, 'middle', { baseRefName: 'bottom' }),
        ],
      },
    ]);
    expect(numbers(ready)).toEqual([1, 2, 3]);
  });

  it('leaves out what is not ready and everything that needs it, and says why', () => {
    const { ready, notReady } = plan([
      {
        id: 'alone',
        prs: [pr(1, 'alone'), pr(9, 'merged', { state: 'MERGED' })],
      },
      { id: 'draft', prs: [pr(2, 'draft', { isDraft: true })] },
      { id: 'after', after: ['draft'], prs: [pr(3, 'after')] },
      { id: 'on-top', prs: [pr(4, 'on-top', { baseRefName: 'after' })] },
    ]);
    expect(numbers(ready)).toEqual([1]);
    expect(notReady.map(({ pr: { number }, why }) => [number, why])).toEqual([
      [2, 'Draft'],
      [3, 'Waits for #2'],
      [4, 'Waits for #3'],
    ]);
  });

  it('waits for a task that is listed later, also with a pull request on top', () => {
    const { ready, notReady } = plan([
      {
        id: 'first',
        after: ['base'],
        prs: [pr(1, 'first', { isDraft: true })],
      },
      { id: 'base', repoId: 'api', prs: [pr(2, 'base')] },
      {
        id: 'top',
        repoId: 'api',
        after: ['first'],
        prs: [pr(3, 'top', { baseRefName: 'base' })],
      },
    ]);
    expect(numbers(ready)).toEqual([2]);
    expect(notReady.map(({ pr: { number } }) => number)).toEqual([1, 3]);
  });

  it('merges what an upper layer needs before the stack, to keep the stack whole', () => {
    const stack = (openBelow: number) => ({
      openBelow,
      openAbove: 1 - openBelow,
      belowReady: true,
    });
    const { ready } = plan([
      { id: 'bottom', prs: [pr(1, 'bottom', { stack: stack(0) })] },
      { id: 'endpoint', repoId: 'api', prs: [pr(2, 'endpoint')] },
      {
        id: 'top',
        after: ['bottom', 'endpoint'],
        prs: [pr(3, 'top', { baseRefName: 'bottom', stack: stack(1) })],
      },
    ]);
    expect(mergeUnits(ready).map(numbers)).toEqual([[2], [1, 3]]);
  });

  it('does not merge a stack that also holds pull requests of somebody else', () => {
    const stack = { openBelow: 1, openAbove: 0, belowReady: true };
    const { ready, notReady } = plan([
      { id: 'top', prs: [pr(8, 'top', { baseRefName: 'theirs', stack })] },
    ]);
    expect(ready).toEqual([]);
    expect(notReady[0].why).toBe('Sits on a pull request outside this mission');
  });
});

describe('mergeUnits', () => {
  it('merges a stack that GitHub knows in one go, and the rest one by one', () => {
    const layer = (number: number, openBelow: number) =>
      pr(number, `s${number}`, {
        baseRefName: openBelow ? `s${number - 1}` : 'main',
        stack: { openBelow, openAbove: 2 - openBelow, belowReady: true },
      });
    const { ready } = plan([
      { id: 'other', repoId: 'api', prs: [pr(50, 'other')] },
      { id: 'stack', prs: [layer(3, 2), layer(2, 1), layer(1, 0)] },
      {
        id: 'unlinked',
        prs: [pr(61, 'b', { baseRefName: 'a' }), pr(60, 'a')],
      },
    ]);

    expect(mergeUnits(ready).map(numbers)).toEqual([
      [50],
      [1, 2, 3],
      [60],
      [61],
    ]);
  });
});
