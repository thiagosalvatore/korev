import { describe, expect, it } from 'vitest';
import { finishedAt, isLaneFolder, missions, missionTeam } from './missions';
import { missionGroups, missionLine } from './mission-labels';
import { defaultSettings } from './settings-registry';
import { soloTeam } from './teams';
import {
  type AppState,
  type AskChat,
  type ChatSession,
  type MergingPr,
  type MissionMerge,
  type OrchestrationRun,
  type OrchestrationTask,
  type PrStatus,
  type Workspace,
  type WorkspaceRuntime,
} from './model';

function workspace(id: string, extra: Partial<Workspace> = {}): Workspace {
  return {
    id,
    repoId: 'web',
    name: id,
    label: null,
    branch: id,
    createdAt: `2026-01-01T00:00:00.00${id.length}Z`,
    groupId: null,
    folderId: null,
    archivedAt: null,
    awaitsLane: false,
    sessions: [],
    prs: [],
    prProblemsDismissed: [],
    prReadyHandled: [],
    ...extra,
  } as unknown as Workspace;
}

function runtime(extra: Partial<WorkspaceRuntime> = {}): WorkspaceRuntime {
  return {
    status: 'idle',
    unread: false,
    stats: null,
    prs: [],
    message: null,
    ...extra,
  } as WorkspaceRuntime;
}

function pullRequest(extra: Partial<PrStatus> = {}): PrStatus {
  return {
    number: 1,
    url: 'https://github.com/acme/web/pull/1',
    state: 'OPEN',
    isDraft: false,
    mergeable: 'MERGEABLE',
    reviewDecision: null,
    headRefName: 'one',
    checks: [],
    stack: null,
    unansweredThreads: [],
    ...extra,
  } as PrStatus;
}

function task(
  id: string,
  extra: Partial<OrchestrationTask> = {},
): OrchestrationTask {
  return {
    id,
    title: id,
    spec: '',
    deps: [],
    repoId: null,
    status: 'pending',
    workspaceId: null,
    sessionId: null,
    result: null,
    ...extra,
  };
}

function run(
  id: string,
  coordinatorWorkspaceId: string,
  tasks: OrchestrationTask[],
  extra: Partial<OrchestrationRun> = {},
): OrchestrationRun {
  return {
    id,
    coordinatorWorkspaceId,
    coordinatorSessionId: `${coordinatorWorkspaceId}-chat`,
    objective: '',
    depth: 0,
    parentRunId: null,
    tasks,
    questions: [],
    gates: [],
    wakes: 0,
    paused: false,
    heldMessages: [],
    createdAt: '2026-01-01',
    ...extra,
  };
}

function ask(id: string, extra: Partial<AskChat> = {}): AskChat {
  return {
    id,
    repoIds: ['web'],
    session: { id: `${id}-chat`, title: id },
    createdAt: '2026-01-01',
    lastMessageAt: '2026-01-02',
    ...extra,
  } as AskChat;
}

function appState(extra: Partial<AppState>): AppState {
  return {
    repos: [],
    workspaces: [],
    workspaceFolders: [],
    askChats: [],
    runs: [],
    unattendedQueue: [],
    runtime: {},
    runningSessions: [],
    waitingSessions: [],
    settings: { keepPrsReady: false },
    ...extra,
  } as unknown as AppState;
}

const only = (state: AppState) => {
  const found = missions(state);
  expect(found).toHaveLength(1);
  return found[0];
};

describe('what counts as a mission', () => {
  it('makes a mission of a workspace on its own', () => {
    const mission = only(
      appState({ workspaces: [workspace('one', { label: 'Dark mode' })] }),
    );
    expect(mission).toMatchObject({
      id: 'one',
      kind: 'build',
      title: 'Dark mode',
      repoIds: ['web'],
      tasks: [],
      team: null,
    });
  });

  it('takes the team and the cost limit from its first workspace', () => {
    const mission = only(
      appState({
        workspaces: [workspace('one', { team: 'auto', costLimit: 5 })],
      }),
    );
    expect(mission).toMatchObject({ team: 'auto', costLimit: 5 });
  });

  it('puts a run, its workers and the runs of its workers in one mission', () => {
    const mission = only(
      appState({
        workspaces: [
          workspace('lead', { createdAt: '2026-01-01' }),
          workspace('worker', { createdAt: '2026-01-02', repoId: 'api' }),
          workspace('helper', { createdAt: '2026-01-03' }),
        ],
        runs: [
          run('r1', 'lead', [
            task('t1', { status: 'dispatched', workspaceId: 'worker' }),
            task('t2', { deps: ['t1'] }),
          ]),
          run(
            'r2',
            'worker',
            [task('t1', { status: 'dispatched', workspaceId: 'helper' })],
            { depth: 1, parentRunId: 'r1' },
          ),
        ],
      }),
    );
    expect(mission.id).toBe('lead');
    expect(mission.repoIds).toEqual(['web', 'api']);
    expect(
      mission.tasks.map(({ id, status, after }) => [id, status, after]),
    ).toEqual([
      ['r1:t1', 'working', []],
      ['r1:t2', 'waiting', ['r1:t1']],
      ['r2:t1', 'working', []],
    ]);
  });

  it('puts linked workspaces in one mission, with a task for each lane', () => {
    const mission = only(
      appState({
        workspaces: [
          workspace('lead', {
            createdAt: '2026-01-01',
            groupId: 'g',
            coordinatesLanes: true,
          }),
          workspace('web-lane', { createdAt: '2026-01-02', groupId: 'g' }),
          workspace('api-lane', {
            createdAt: '2026-01-03',
            groupId: 'g',
            awaitsLane: true,
          }),
        ],
        runtime: { 'web-lane': runtime({ status: 'working' }) },
      }),
    );
    expect(mission.tasks.map(({ id, status }) => [id, status])).toEqual([
      ['web-lane', 'working'],
      ['api-lane', 'waiting'],
    ]);
  });

  it('keeps its id when one agent grows into several, or the lead is archived', () => {
    const lead = workspace('lead', { createdAt: '2026-01-01' });
    const lane = workspace('lane', { createdAt: '2026-01-02', groupId: 'g' });
    const ids = [
      [lead],
      [lane, { ...lead, groupId: 'g' }],
      [lane, { ...lead, groupId: 'g', archivedAt: '2026-01-03' }],
    ].map((workspaces) => only(appState({ workspaces })).id);
    expect(ids).toEqual(['lead', 'lead', 'lead']);
  });

  it('lists every workspace exactly once', () => {
    const workspaces = [
      workspace('a', { groupId: 'g' }),
      workspace('bb', { groupId: 'g' }),
      workspace('ccc', { groupId: 'h' }),
      workspace('dddd'),
      workspace('eeeee', { archivedAt: '2026-01-02' }),
    ];
    const runs = [
      run('later', 'ccc', [task('t1', { workspaceId: 'dddd' })]),
      run('first', 'bb', [task('t1', { workspaceId: 'ccc' })]),
      run('orphan', 'deleted', [task('t1', { workspaceId: 'a' })]),
    ];
    const listed = missions(appState({ workspaces, runs })).map((mission) =>
      mission.workspaces.map(({ id }) => id),
    );
    expect(listed).toEqual([['a', 'bb', 'ccc', 'dddd'], ['eeeee']]);
  });

  it('makes a question of an Ask chat, and leaves reviews and other chats out', () => {
    const mission = only(
      appState({
        askChats: [
          ask('Where are the limits set?'),
          ask('review', { reviewOf: 'https://github.com/acme/web/pull/7' }),
          ask('explainer', {
            session: { id: 'x', explainer: { url: 'u' } } as never,
          }),
          ask('korev', { korev: true }),
          ask('nightly', { automationRun: { automationId: 'a' } as never }),
        ],
      }),
    );
    expect(mission).toMatchObject({
      kind: 'question',
      title: 'Where are the limits set?',
    });
  });

  it('makes a waiting mission of a queued task', () => {
    const mission = only(
      appState({
        unattendedQueue: [
          {
            id: 'q1',
            repoId: 'web',
            prompt: 'Update the packages\nKeep Express on 4',
            goal: false,
            source: 'cli',
          },
        ],
      }),
    );
    expect(mission).toMatchObject({
      id: 'q1',
      title: 'Update the packages',
      status: 'waiting',
      worksAlone: true,
    });
  });

  describe('with a merge', () => {
    const conflicting = (url: string) =>
      runtime({
        prs: [pullRequest({ url, mergeable: 'CONFLICTING' })],
      });
    const lanes = (
      merge: Partial<MissionMerge>,
      changed: Record<string, WorkspaceRuntime> = {},
    ) =>
      only(
        appState({
          workspaces: ['lead', 'web', 'api'].map((id) =>
            workspace(id, {
              groupId: 'g',
              coordinatesLanes: id === 'lead',
              createdAt: id === 'lead' ? '2025' : '2026',
              ...(id === 'lead' && {
                merge: {
                  prs: [
                    { url: '#1', workspaceId: 'web', state: 'merged' },
                    { url: '#2', workspaceId: 'api', state: 'waiting' },
                  ] as MergingPr[],
                  stoppedAt: null,
                  error: null,
                  ...merge,
                },
              }),
            }),
          ),
          runtime: {
            lead: runtime(),
            web: runtime(),
            api: conflicting('#2'),
            ...changed,
          },
        }),
      );
    const stopped = { stoppedAt: '2026-01-02', error: 'GitHub refused #2' };

    it('works while the merge runs, also with a conflict in what is left', () => {
      const unread = { ...conflicting('#2'), unread: true };
      const mission = lanes({}, { api: unread });
      expect(mission.status).toBe('working');
      expect(missionLine(mission)).toBe('Merging');
      expect(mission.tasks.map(({ status }) => status)).not.toContain(
        'needs-you',
      );
    });

    it('still shows a problem in a pull request that is not in the merge', () => {
      expect(lanes({}, { api: conflicting('#3') }).needs).toMatchObject([
        { kind: 'pull-request', workspaceId: 'api' },
      ]);
    });

    it('still shows a comment that waits for an answer', () => {
      const commented = runtime({
        prs: [pullRequest({ url: '#2', unansweredThreads: ['t1'] })],
      });
      expect(lanes({}, { api: commented }).needs).toMatchObject([
        { workspaceId: 'api', text: '1 unanswered comment' },
      ]);
    });

    const now = (pr: Partial<PrStatus>) => ({
      api: runtime({ prs: [pullRequest({ url: '#2', ...pr })] }),
    });

    it('says where and why the merge stopped, until an agent works on it', () => {
      for (const pr of [{}, { state: 'CLOSED' as const }])
        expect(lanes(stopped, now(pr)).needs).toMatchObject([
          { workspaceId: 'api', text: 'GitHub refused #2' },
        ]);
      const fixing = lanes(stopped, { api: runtime({ status: 'working' }) });
      expect(fixing.status).toBe('working');
    });

    it('shows the problem of now, not the one that stopped the merge', () => {
      expect(lanes(stopped).needs).toMatchObject([{ text: 'Conflicts' }]);
      expect(lanes(stopped, now({ headRefOid: 'fixed' })).needs).toEqual([]);
    });

    it('asks nothing when you stopped the merge, or merged the rest on GitHub', () => {
      expect(lanes({ ...stopped, error: null }, now({})).needs).toEqual([]);
      expect(lanes(stopped, now({ state: 'MERGED' })).needs).toEqual([]);
    });
  });

  it('says why a waiting mission could not start', () => {
    const problem = 'The team Feature squad is gone';
    const mission = only(
      appState({
        unattendedQueue: [
          {
            id: 'q1',
            repoId: 'web',
            prompt: 'Update the packages',
            goal: false,
            source: 'cli',
            problem,
          },
        ],
      }),
    );
    expect(mission.status).toBe('waiting');
    expect(missionLine(mission)).toBe(problem);
  });

  it('reads the state of a Mac that has no queue yet', () => {
    const older = appState({ workspaces: [workspace('one')] });
    delete (older as Partial<AppState>).unattendedQueue;
    expect(only(older).id).toBe('one');
  });
});

describe('isLaneFolder', () => {
  const lanes = ['one', 'two'].map((id) =>
    workspace(id, { groupId: 'g', folderId: 'f' }),
  );
  const folder = { id: 'f', repoId: 'web', name: 'one' };

  it('knows a folder that Korev made by its name, but never hides one that a person made', () => {
    expect(isLaneFolder(lanes, folder)).toBe(true);
    expect(isLaneFolder(lanes, { ...folder, forLanes: false })).toBe(false);
  });
});

describe('missionGroups', () => {
  it('keeps read questions with your questions, new answers and new missions first', () => {
    const groups = missionGroups(
      missions(
        appState({
          workspaces: [workspace('old'), workspace('newer')],
          askChats: [
            ask('read', { lastMessageAt: '2026-01-03' }),
            ask('unread', { unread: true }),
          ],
        }),
      ),
    );
    expect(
      groups.map(({ label, missions: found }) => [
        label,
        found.map(({ id }) => id),
      ]),
    ).toEqual([
      ['Your questions', ['unread', 'read']],
      ['Open', ['newer', 'old']],
    ]);
  });
});

describe('missionTeam', () => {
  it('gives every workspace the team that its mission started with', () => {
    const teamCopy = soloTeam(defaultSettings('/home'));
    const state = appState({
      workspaces: [
        workspace('lead', { teamCopy }),
        workspace('worker'),
        workspace('alone-elsewhere'),
      ],
      runs: [run('r', 'lead', [task('t1', { workspaceId: 'worker' })])],
    });
    expect(missionTeam(state, 'worker')).toEqual(teamCopy);
    expect(missionTeam(state, 'alone-elsewhere')).toBeNull();
  });
});

describe('mission status', () => {
  const solo = (
    of: Partial<WorkspaceRuntime>,
    extra: Partial<Workspace> = {},
  ) =>
    only(
      appState({
        workspaces: [workspace('one', extra)],
        runtime: { one: runtime(of) },
      }),
    );

  it.each([
    ['an agent works', { status: 'working' }, 'working', []],
    ['an agent asks', { status: 'waiting' }, 'needs-you', ['answer']],
    [
      'the workspace failed',
      { status: 'failed', message: 'npm ci failed' },
      'needs-you',
      ['failed'],
    ],
    [
      'an agent finished with changes',
      { unread: true, stats: { additions: 3, deletions: 0 } },
      'needs-you',
      ['finished'],
    ],
    ['nothing happens', {}, 'idle', []],
    [
      'the pull request can merge',
      { prs: [pullRequest()], unread: true },
      'ready-to-merge',
      [],
    ],
    [
      'the pull request has conflicts',
      { prs: [pullRequest({ mergeable: 'CONFLICTING' })] },
      'needs-you',
      ['pull-request'],
    ],
    [
      'the pull request is merged',
      { prs: [pullRequest({ state: 'MERGED' })] },
      'merged',
      [],
    ],
  ] as const)('when %s', (_, of, status, needs) => {
    const mission = solo(of as Partial<WorkspaceRuntime>);
    expect(mission.status).toBe(status);
    expect(mission.needs.map((need) => need.kind)).toEqual(needs);
  });

  it('needs you while a plan waits for your approval', () => {
    const plan = { tasks: [], approvedAt: null };
    expect(solo({ status: 'idle' }, { plan }).needs).toMatchObject([
      { kind: 'plan', workspaceId: 'one' },
    ]);
  });

  it('says why a check loop gave up', () => {
    const mission = solo(
      {},
      {
        workflow: {
          stage: 'idle',
          reason: { code: 'check-failed', detail: 'npm test' },
        } as never,
      },
    );
    expect(mission.needs).toEqual([
      {
        kind: 'stuck',
        workspaceId: 'one',
        text: '`npm test` still fails after 3 fixes',
      },
    ]);
  });

  it('is archived when every workspace is archived', () => {
    expect(solo({}, { archivedAt: '2026-01-02' }).status).toBe('archived');
  });

  it('needs you when its last turn failed, and names the chat', () => {
    const lastTurn = { sessionId: 'a-chat', error: 'You hit your limit' };
    expect(solo({ unread: true, lastTurn }).needs).toEqual([
      expect.objectContaining({
        kind: 'failed',
        text: 'You hit your limit',
        sessionId: 'a-chat',
      }),
    ]);
    const question = ask('q', { unread: true, error: 'You hit your limit' });
    expect(only(appState({ askChats: [question] }))).toMatchObject({
      status: 'needs-you',
      needs: [{ kind: 'failed', text: 'You hit your limit' }],
    });
  });

  it('names the chat of the builder when a review ended last', () => {
    const mission = solo(
      { unread: true, lastTurn: { sessionId: 'review', error: null } },
      {
        sessions: [{ id: 'builder' }, { id: 'review' }] as ChatSession[],
        workflow: {
          stage: 'idle',
          reviewSessionId: 'review',
          builderSessionId: 'builder',
        } as Workspace['workflow'],
      },
    );
    expect(mission.needs[0].sessionId).toBe('builder');
  });

  it('finishes when it is merged or archived, and not before', () => {
    const merged = pullRequest({ state: 'MERGED', mergedAt: '2026-01-03' });
    const finished = (extra: Partial<Workspace>, prs: PrStatus[]) => {
      const state = appState({
        workspaces: [workspace('a', extra)],
        runtime: { a: runtime({ prs }) },
      });
      return finishedAt(state, only(state));
    };
    expect(finished({}, [])).toBeNull();
    expect(finished({}, [merged])).toBe('2026-01-03');
    expect(finished({ archivedAt: '2026-01-04' }, [merged])).toBe('2026-01-04');
  });

  const team = (
    tasks: OrchestrationTask[],
    runtimes: Record<string, WorkspaceRuntime>,
    extra: Partial<OrchestrationRun> = {},
  ) =>
    only(
      appState({
        workspaces: ['lead', 'worker'].map((id) => workspace(id)),
        runs: [run('r', 'lead', tasks, extra)],
        runtime: runtimes,
      }),
    );
  const atWork = task('t1', { status: 'dispatched', workspaceId: 'worker' });

  it('keeps working while the lead waits for its workers', () => {
    const mission = team([atWork], {
      lead: runtime({ unread: true }),
      worker: runtime({ status: 'working' }),
    });
    expect(mission.status).toBe('working');
    expect(mission.needs).toEqual([]);
  });

  it('needs you for an open decision, but not for a question to the lead', () => {
    const waiting = { id: 'g1', taskId: 't1', question: 'Server or browser?' };
    const runtimes = {
      lead: runtime(),
      worker: runtime({ status: 'working' }),
    };
    const decision = team([atWork], runtimes, {
      gates: [{ ...waiting, options: [], resolution: null }],
    });
    const question = team([atWork], runtimes, {
      questions: [
        { ...waiting, options: [], answer: null, askerSessionId: 's' },
      ],
    });
    expect(decision.needs).toEqual([
      {
        kind: 'decision',
        workspaceId: 'worker',
        text: 'Server or browser?',
        runId: 'r',
        gateId: 'g1',
      },
    ]);
    expect(question.status).toBe('working');
  });

  it('keeps a failed task failed after its workspace is archived', () => {
    const mission = only(
      appState({
        workspaces: [
          workspace('lead'),
          workspace('worker', { archivedAt: '2026-01-02' }),
        ],
        runs: [run('r', 'lead', [{ ...atWork, status: 'failed' }])],
      }),
    );
    expect(mission.tasks[0].status).toBe('failed');
  });

  it('gives a shared workspace only to its newest task', () => {
    const first = { ...atWork, status: 'completed' as const };
    const second = { ...atWork, id: 't2' };
    const runtimes = {
      lead: runtime(),
      worker: runtime({ status: 'working' }),
    };
    expect(
      team([first, second], runtimes).tasks.map(({ status }) => status),
    ).toEqual(['done', 'working']);
  });

  it('keeps the tasks of a run after its lead is deleted', () => {
    const mission = only(
      appState({
        workspaces: [workspace('worker')],
        runs: [run('r', 'gone', [atWork, task('t2')])],
      }),
    );
    expect(mission.tasks).toHaveLength(2);
    expect(mission.runs).toHaveLength(1);
  });

  it('keeps working while Korev checks a finished task', () => {
    const checking = { ...atWork, status: 'checking' as const };
    const idle = { lead: runtime(), worker: runtime() };
    expect(team([checking], idle).status).toBe('working');
  });

  it('is ready to merge only when no task is left', () => {
    const done = { ...atWork, status: 'completed' as const };
    const runtimes = {
      lead: runtime(),
      worker: runtime({ prs: [pullRequest()] }),
    };
    expect(team([done, task('t2')], runtimes).status).toBe('idle');
    expect(team([done], runtimes).status).toBe('ready-to-merge');
  });

  it('is ready to merge while the last message of a lead without changes is unread', () => {
    const done = { ...atWork, status: 'completed' as const };
    const mission = (lead: Partial<WorkspaceRuntime>) =>
      team([done], {
        lead: runtime({ unread: true, ...lead }),
        worker: runtime({ prs: [pullRequest()] }),
      });
    const changed = (additions: number) => ({
      stats: { additions, deletions: 0 },
    });
    expect(mission(changed(0)).status).toBe('ready-to-merge');
    expect(mission(changed(3)).status).toBe('needs-you');
    expect(mission({ stats: null }).status).toBe('needs-you');
  });

  it('needs you when Korev quit in the middle of a task', () => {
    const interrupted = { ...atWork, status: 'interrupted' as const };
    const mission = team([interrupted], { lead: runtime(), worker: runtime() });
    expect(mission.tasks[0].status).toBe('stopped');
    expect(mission.needs).toEqual([
      {
        kind: 'stuck',
        workspaceId: 'worker',
        text: 't1 was interrupted',
        runId: 'r',
        taskId: 't1',
      },
    ]);
  });

  it('asks nothing about a task whose workspace is archived', () => {
    const mission = only(
      appState({
        workspaces: [
          workspace('lead'),
          workspace('worker', { archivedAt: '2026-01-02' }),
        ],
        runs: [run('r', 'lead', [{ ...atWork, status: 'interrupted' }])],
      }),
    );
    expect(mission.status).toBe('idle');
  });

  it('waits for every pull request before it is ready to merge', () => {
    const inReview = pullRequest({ reviewDecision: 'REVIEW_REQUIRED' });
    const status = (first: PrStatus, second: PrStatus) =>
      only(
        appState({
          workspaces: ['one', 'two'].map((id) =>
            workspace(id, { groupId: 'g' }),
          ),
          runtime: {
            one: runtime({ prs: [first] }),
            two: runtime({ prs: [second] }),
          },
        }),
      ).status;
    expect(status(pullRequest(), inReview)).toBe('in-review');
    expect(status(pullRequest(), pullRequest({ state: 'MERGED' }))).toBe(
      'ready-to-merge',
    );
  });

  it('shows a question as answered until you read it', () => {
    const answered = (unread: boolean, extra: Partial<AppState> = {}) =>
      only(appState({ askChats: [ask('q', { unread })], ...extra })).status;
    expect(answered(true)).toBe('answered');
    expect(answered(false)).toBe('idle');
    expect(answered(false, { runningSessions: ['q-chat'] })).toBe('working');
    expect(answered(false, { waitingSessions: ['q-chat'] })).toBe('needs-you');
  });
});
