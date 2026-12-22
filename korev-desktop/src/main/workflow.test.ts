import { describe, expect, it, vi } from 'vitest';
import {
  type ChatSession,
  type OrchestrationTask,
  type OrchestrationRun,
  type RepoConfig,
  type Result,
  MAX_CHECK_ROUNDS,
  MAX_GOAL_TURNS,
  type PrStatus,
  type Workspace,
  type WorkspaceRuntime,
} from '../shared/model';
import { defaultSettings } from '../shared/settings-registry';
import { holdsUnattendedSlot } from '../shared/workspaces';
import { autoTeam, soloTeam, type Team } from '../shared/teams';
import type { TurnOutcome } from './chats';
import type { Context } from './context';
import type { ChecksResult } from './check-runs';
import { armWorkflow, createWorkflow, type WorkflowHost } from './workflow';

const OK: Result = { ok: true, value: undefined };
const CHANGED = [{ path: 'a.ts', status: 'M' }] as TurnOutcome['files'];

function chat(id: string): ChatSession {
  return { id, planMode: false } as ChatSession;
}

function reply(blocking: number) {
  return `Findings.\n\`\`\`korev-review\n{"blocking": ${blocking}}\n\`\`\``;
}

const UNIT_TESTS = {
  name: 'tests',
  run: 'npm test',
  when: 'each-task',
} as const;

function failing(output = 'FAIL'): ChecksResult {
  return { kind: 'failed', failures: [{ command: UNIT_TESTS.run, output }] };
}

const E2E = { name: 'e2e', run: 'npm run e2e', when: 'before-pr' } as const;

const GOAL_DONE = 'Done.\n```korev-goal\n{"done": true}\n```';

function turn(overrides: Partial<TurnOutcome> = {}): TurnOutcome {
  return {
    reply: '',
    stopped: false,
    error: null,
    files: CHANGED,
    prUrls: [],
    ...overrides,
  };
}

function setup() {
  const workspace = {
    id: 'ws',
    archivedAt: null,
    coordinatesLanes: false,
    sessions: [chat('builder')],
    prs: [],
  } as unknown as Workspace;
  const state = {
    workspaces: [workspace],
    runs: [] as OrchestrationRun[],
    settings: defaultSettings('/home'),
  };
  const runtime = { prs: [], unread: false } as unknown as WorkspaceRuntime;
  const ctx = {
    store: { state, save: () => undefined },
    emitState: () => undefined,
    focusedWorkspaceIds: [],
    deps: { isWindowFocused: () => false, now: () => new Date() },
    runtime: () => runtime,
    workspace: () => workspace,
    background: (task: Promise<unknown>) => tasks.push(task),
  } as unknown as Context;
  const tasks: Promise<unknown>[] = [];
  const config = {
    agentReview: true,
    checks: [],
    prompts: {},
    sources: { agentReview: 'settings.toml' },
  } as unknown as RepoConfig;
  const checkResults: ChecksResult[] = [];
  const sent: { sessionId: string; text: string }[] = [];
  const running = new Set<string>();
  const host = {
    config: vi.fn(async () => config),
    isRunning: (sessionId: string) => running.has(sessionId),
    hasQueued: vi.fn(async () => false),
    addReviewChat: vi.fn(() => {
      const review = chat(`review-${workspace.sessions.length}`);
      workspace.sessions.push(review);
      return review;
    }),
    send: vi.fn(async (sessionId: string, text: string) => {
      sent.push({ sessionId, text });
      return OK;
    }),
    alert: vi.fn(),
    checks: {
      run: vi.fn(
        async (): Promise<ChecksResult> =>
          checkResults.shift() ?? { kind: 'passed' },
      ),
      cancel: vi.fn(),
      runWithoutFix: vi.fn(async () => undefined),
      output: vi.fn(async () => 'saved output'),
    },
    hasChanges: vi.fn(async () => true),
    fixesBug: vi.fn(async () => false),
    whyOtherCode: vi.fn(async (): Promise<string | null> => null),
    taskChecked: vi.fn(
      async (_workspace: Workspace, problem: string | null) => {
        for (const task of state.runs.flatMap((run) => run.tasks))
          Object.assign(
            task,
            problem === null
              ? { status: 'completed' }
              : { status: 'failed', checkProblem: problem },
          );
      },
    ),
  } satisfies WorkflowHost;
  const workflow = createWorkflow(ctx, host);
  const settled = async () => {
    while (tasks.length) await tasks.shift();
  };
  async function finishTurn(sessionId: string, outcome: TurnOutcome) {
    workflow.turnFinished(chat(sessionId), outcome);
    await settled();
  }
  const reviewId = () => workspace.workflow?.reviewSessionId ?? '';
  return {
    workspace,
    state,
    runtime,
    config,
    host,
    sent,
    running,
    workflow,
    finishTurn,
    settled,
    reviewId,
    checkResults,
  };
}

describe('agent review loop', () => {
  it('reviews an armed build and ends clean on round 1', async () => {
    const t = setup();
    armWorkflow(t.workspace, 'builder');
    await t.finishTurn('builder', turn());
    expect(t.workspace.workflow).toMatchObject({
      stage: 'reviewing',
      round: 1,
      armed: false,
    });
    expect(t.sent.at(-1)?.text).toContain('"blocking"');
    expect(t.workflow.isLoopTurn(t.reviewId())).toBe(true);
    await t.finishTurn(t.reviewId(), turn({ reply: reply(0) }));
    expect(t.workspace.workflow).toMatchObject({
      stage: 'idle',
      reason: { code: 'clean' },
    });
    expect(t.runtime.unread).toBe(true);
    expect(t.host.alert).toHaveBeenCalledTimes(1);
  });

  it('sends blocking findings to the builder and re-checks in the same chat', async () => {
    const t = setup();
    armWorkflow(t.workspace, 'builder');
    await t.finishTurn('builder', turn());
    const review = t.reviewId();
    await t.finishTurn(review, turn({ reply: reply(2) }));
    expect(t.workspace.workflow?.stage).toBe('fixing');
    expect(t.sent.at(-1)).toMatchObject({ sessionId: 'builder' });
    expect(t.sent.at(-1)?.text).toContain('reviewer-output');
    expect(t.workflow.isLoopTurn('builder')).toBe(true);
    await t.finishTurn('builder', turn());
    expect(t.workspace.workflow).toMatchObject({
      stage: 'reviewing',
      round: 2,
    });
    expect(t.sent.at(-1)?.sessionId).toBe(review);
    await t.finishTurn(review, turn({ reply: reply(1) }));
    expect(t.workspace.workflow?.reason).toEqual({
      code: 'findings-left',
      detail: '1',
    });
    expect(t.sent).toHaveLength(3);
  });

  it('stops with a reason when the reply has no block or the builder is busy', async () => {
    const t = setup();
    armWorkflow(t.workspace, 'builder');
    await t.finishTurn('builder', turn());
    await t.finishTurn(t.reviewId(), turn({ reply: 'Looks fine.' }));
    expect(t.workspace.workflow?.reason?.code).toBe('no-review-block');

    await t.workflow.run('ws');
    t.running.add('builder');
    await t.finishTurn(t.reviewId(), turn({ reply: reply(1) }));
    expect(t.workspace.workflow?.reason).toMatchObject({
      code: 'send-failed',
      chat: 'builder',
    });
    expect(t.sent.filter((s) => s.sessionId === 'builder')).toEqual([]);
  });

  it('keeps the workspace armed after a turn with no changes or no checkpoint', async () => {
    const t = setup();
    armWorkflow(t.workspace, 'builder');
    await t.finishTurn('builder', turn({ files: [] }));
    await t.finishTurn('builder', turn({ files: undefined }));
    expect(t.workspace.workflow).toMatchObject({
      stage: 'idle',
      armed: true,
      reason: { code: 'skipped-no-checkpoint' },
    });
    await t.finishTurn('builder', turn({ stopped: true }));
    expect(t.workspace.workflow?.armed).toBe(false);
    expect(t.sent).toEqual([]);
  });

  it('starts no loop for a workspace the guards rule out', async () => {
    const blockers: ((t: ReturnType<typeof setup>) => void)[] = [
      (t) => (t.config.agentReview = false),
      (t) => (t.workspace.coordinatesLanes = true),
      (t) => t.workspace.prs.push({ url: 'https://pr', sessionId: null }),
      (t) => t.host.hasQueued.mockResolvedValue(true),
      (t) =>
        t.state.runs.push({
          coordinatorWorkspaceId: 'ws',
          tasks: [{ status: 'dispatched' }],
        } as OrchestrationRun),
    ];
    for (const block of blockers) {
      const t = setup();
      block(t);
      armWorkflow(t.workspace, 'builder');
      await t.finishTurn('builder', turn());
      expect(t.sent).toEqual([]);
    }
    const t = setup();
    armWorkflow(t.workspace, 'builder');
    await t.finishTurn('builder', turn({ prUrls: ['https://pr'] }));
    expect(t.sent).toEqual([]);
  });

  it('drops the loop when you send a message, even while it waits', async () => {
    const t = setup();
    armWorkflow(t.workspace, 'builder');
    await t.finishTurn('builder', turn());
    let release = () => {};
    t.host.config.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve(t.config);
        }),
    );
    t.workflow.turnFinished(chat(t.reviewId()), turn({ reply: reply(2) }));
    t.workflow.userSent('builder');
    release();
    await t.finishTurn('other', turn());
    expect(t.workspace.workflow?.reason).toEqual({
      code: 'stopped',
      detail: 'you sent a message',
    });
    expect(t.sent).toHaveLength(1);
    expect(t.host.alert).not.toHaveBeenCalled();
  });

  it('marks an attention reason seen when you write to the builder', async () => {
    const t = setup();
    armWorkflow(t.workspace, 'builder');
    await t.finishTurn('builder', turn());
    await t.finishTurn(t.reviewId(), turn({ stopped: true }));
    t.workflow.userSent('builder');
    expect(t.workspace.workflow?.reason).toEqual({
      code: 'review-stopped',
      seen: true,
    });
  });

  it('runs on request in the same review chat without arming', async () => {
    const t = setup();
    armWorkflow(t.workspace, 'builder');
    await t.finishTurn('builder', turn());
    const review = t.reviewId();
    await t.finishTurn(review, turn({ reply: reply(0) }));
    expect(await t.workflow.run('ws')).toEqual(OK);
    expect(t.workspace.workflow).toMatchObject({
      stage: 'reviewing',
      round: 1,
      armed: false,
      reviewSessionId: review,
    });
    expect(t.host.addReviewChat).toHaveBeenCalledTimes(1);
  });

  it('pauses a running loop and does not arm when unpaused', async () => {
    const t = setup();
    armWorkflow(t.workspace, 'builder');
    await t.finishTurn('builder', turn());
    t.workflow.setPaused('ws', true);
    expect(t.workspace.workflow?.stage).toBe('idle');
    t.workflow.setPaused('ws', false);
    expect(t.workspace.workflow).toMatchObject({ paused: false, armed: false });
  });

  it('marks a loop that Korev quit during as interrupted and unread', async () => {
    const t = setup();
    armWorkflow(t.workspace, 'builder');
    await t.finishTurn('builder', turn());
    t.workflow.interruptAll();
    expect(t.workspace.workflow).toMatchObject({
      stage: 'idle',
      reason: { code: 'interrupted' },
    });
    expect(t.runtime.unread).toBe(true);
  });

  it('sends a failing check to the builder, then reviews once it passes', async () => {
    const t = setup();
    t.config.checks = [UNIT_TESTS];
    t.checkResults.push(failing('FAIL a.test.ts'));
    armWorkflow(t.workspace, 'builder');
    await t.finishTurn('builder', turn());
    expect(t.host.checks.run).toHaveBeenCalledWith(t.workspace, [UNIT_TESTS]);
    expect(t.workspace.workflow?.stage).toBe('fixing');
    expect(t.sent.at(-1)).toMatchObject({ sessionId: 'builder' });
    expect(t.sent.at(-1)?.text).toContain('FAIL a.test.ts');
    expect(t.workflow.isLoopTurn('builder')).toBe(true);
    await t.finishTurn('builder', turn());
    expect(t.workspace.workflow).toMatchObject({
      stage: 'reviewing',
      round: 1,
    });
    await t.finishTurn(t.reviewId(), turn({ reply: reply(1) }));
    await t.finishTurn('builder', turn());
    expect(t.host.checks.run).toHaveBeenCalledTimes(3);
    expect(t.workspace.workflow).toMatchObject({
      stage: 'reviewing',
      round: 2,
    });
  });

  it('gives up when the check still fails after the last fix', async () => {
    const t = setup();
    t.config.checks = [UNIT_TESTS];
    t.checkResults.push(...Array(MAX_CHECK_ROUNDS + 1).fill(failing()));
    armWorkflow(t.workspace, 'builder');
    await t.finishTurn('builder', turn());
    for (let fix = 0; fix < MAX_CHECK_ROUNDS; fix++)
      await t.finishTurn('builder', turn());
    expect(t.workspace.workflow).toMatchObject({
      stage: 'idle',
      reason: { code: 'check-failed', detail: 'npm test' },
    });
    expect(t.sent).toHaveLength(MAX_CHECK_ROUNDS);
    expect(t.host.addReviewChat).not.toHaveBeenCalled();
    expect(t.host.alert).toHaveBeenCalledTimes(1);
  });

  it('opens a draft PR after a clean unattended run and keeps it ready', async () => {
    const t = setup();
    t.config.agentReview = false;
    t.workspace.unattended = true;
    armWorkflow(t.workspace, 'builder');
    await t.finishTurn('builder', turn());
    await t.finishTurn(t.reviewId(), turn({ reply: reply(0) }));
    expect(t.workspace.workflow?.stage).toBe('opening-pr');
    expect(t.sent.at(-1)).toMatchObject({ sessionId: 'builder' });
    expect(t.sent.at(-1)?.text).toContain('--draft');
    expect(t.workflow.isLoopTurn('builder')).toBe(true);
    await t.finishTurn('builder', turn({ prUrls: ['https://pr/1'] }));
    expect(t.workspace.workflow).toMatchObject({
      stage: 'idle',
      reason: { code: 'pr-opened', detail: 'https://pr/1' },
    });
    expect(t.workspace.keepPrReady).toBe(true);
  });

  it.each([
    ['without a team', undefined, CHANGED],
    [
      'with a team that has nothing to review',
      soloTeam(defaultSettings('/home')),
      [],
    ],
  ])(
    'ends unattended work on an existing PR, %s, so that the next task can start',
    async (_case, teamCopy, files) => {
      const t = setup();
      Object.assign(t.workspace, { unattended: true, teamCopy });
      t.runtime.prs = [{ url: 'https://pr/1', state: 'OPEN' } as PrStatus];
      armWorkflow(t.workspace, 'builder');
      expect(holdsUnattendedSlot(t.workspace, t.runtime)).toBe(true);
      await t.finishTurn('builder', turn({ files }));
      expect(holdsUnattendedSlot(t.workspace, t.runtime)).toBe(false);
      expect(t.sent).toEqual([]);
    },
  );

  it('does not end unattended work on a PR while another chat still works', async () => {
    const t = setup();
    Object.assign(t.workspace, {
      unattended: true,
      teamCopy: soloTeam(defaultSettings('/home')),
    });
    t.workspace.sessions.push(chat('helper'));
    t.runtime.prs = [{ url: 'https://pr/1', state: 'OPEN' } as PrStatus];
    armWorkflow(t.workspace, 'builder');
    t.running.add('builder');
    await t.finishTurn('helper', turn({ files: [] }));
    expect(t.workspace.workflow).toMatchObject({ armed: true, reason: null });
  });

  it('says so when the unattended builder does not open the PR', async () => {
    const t = setup();
    t.workspace.unattended = true;
    armWorkflow(t.workspace, 'builder');
    await t.finishTurn('builder', turn());
    await t.finishTurn(t.reviewId(), turn({ reply: reply(0) }));
    await t.finishTurn('builder', turn());
    expect(t.workspace.workflow?.reason?.code).toBe('pr-not-opened');
    expect(t.workspace.keepPrReady).toBeFalsy();
  });

  it('keeps a goal workspace going until the done block, then reviews', async () => {
    const t = setup();
    Object.assign(t.workspace, { unattended: true, goal: true });
    armWorkflow(t.workspace, 'builder');
    await t.finishTurn('builder', turn({ files: [] }));
    expect(t.workspace.workflow?.stage).toBe('continuing');
    expect(t.sent.at(-1)).toMatchObject({ sessionId: 'builder' });
    expect(t.sent.at(-1)?.text).toContain('progress.md');
    expect(t.workflow.isLoopTurn('builder')).toBe(true);
    await t.finishTurn('builder', turn());
    expect(t.workspace.workflow?.goalTurns).toBe(2);
    await t.finishTurn('builder', turn({ files: [], reply: GOAL_DONE }));
    expect(t.workspace.workflow).toMatchObject({
      stage: 'reviewing',
      round: 1,
    });
  });

  it('gives up on a goal that is not done after the last turn', async () => {
    const t = setup();
    Object.assign(t.workspace, { unattended: true, goal: true });
    armWorkflow(t.workspace, 'builder');
    for (let turns = 0; turns <= MAX_GOAL_TURNS; turns++)
      await t.finishTurn('builder', turn());
    expect(t.workspace.workflow).toMatchObject({
      stage: 'idle',
      armed: false,
      reason: { code: 'goal-unfinished' },
    });
    expect(t.sent).toHaveLength(MAX_GOAL_TURNS);
    expect(t.host.addReviewChat).not.toHaveBeenCalled();
  });

  it('continues an unattended chat a minute after its usage limit resets', async () => {
    vi.useFakeTimers({ now: 0 });
    try {
      const t = setup();
      t.workspace.unattended = true;
      armWorkflow(t.workspace, 'builder');
      await t.finishTurn(
        'builder',
        turn({ error: 'usage limit', limitResetsAt: 3_600_000 }),
      );
      expect(t.workspace.workflow).toMatchObject({ armed: true, reason: null });
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(t.sent).toEqual([]);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(t.sent).toEqual([
        { sessionId: 'builder', text: expect.stringContaining('Continue') },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a mission with a team', () => {
  function setupTeam(change: (team: Team) => Team = (team) => team) {
    const t = setup();
    t.config.agentReview = false;
    t.config.sources.agentReview = 'default';
    t.config.checks = [UNIT_TESTS];
    t.workspace.teamCopy = change(soloTeam(t.state.settings));
    armWorkflow(t.workspace, 'builder');
    return t;
  }

  it('runs the new test without the fix, only after the checks of a bug fix pass', async () => {
    const t = setupTeam();
    await t.finishTurn('builder', turn());
    expect(t.host.checks.runWithoutFix).not.toHaveBeenCalled();

    t.host.fixesBug.mockResolvedValue(true);
    t.checkResults.push(failing());
    armWorkflow(t.workspace, 'builder');
    await t.finishTurn('builder', turn());
    expect(t.host.checks.runWithoutFix).not.toHaveBeenCalled();
    await t.finishTurn('builder', turn());
    expect(t.host.checks.runWithoutFix).toHaveBeenCalledTimes(1);
    expect(t.workspace.workflow?.reason?.code).toBe('clean');
  });

  it('runs the checks without a review when the team has none', async () => {
    const t = setupTeam();
    await t.finishTurn('builder', turn());
    expect(t.host.checks.run).toHaveBeenCalledTimes(1);
    expect(t.host.addReviewChat).not.toHaveBeenCalled();
    expect(t.workspace.workflow).toMatchObject({
      stage: 'idle',
      reason: { code: 'clean', detail: 'The checks passed' },
    });
  });

  it('runs the checks for after each task, also those of the team', async () => {
    const size = { ...UNIT_TESTS, name: 'size', run: 'npm run size' };
    const t = setupTeam((team) => ({ ...team, checks: [size] }));
    t.config.checks = [UNIT_TESTS, { ...UNIT_TESTS, when: 'before-pr' }];
    await t.finishTurn('builder', turn());
    expect(t.host.checks.run).toHaveBeenCalledWith(t.workspace, [
      UNIT_TESTS,
      size,
    ]);
  });

  it('reviews on the reviewer of the team', async () => {
    const t = setupTeam(() => autoTeam(defaultSettings('/home')));
    await t.finishTurn('builder', turn());
    expect(t.host.addReviewChat).toHaveBeenCalledWith(
      t.workspace,
      expect.objectContaining({ id: 'reviewer' }),
    );
  });

  it('stops after the number of attempts of the team', async () => {
    const t = setupTeam((team) => ({
      ...team,
      steps: { ...team.steps, attempts: 1 },
    }));
    t.checkResults.push(failing(), failing());
    await t.finishTurn('builder', turn());
    await t.finishTurn('builder', turn());
    expect(t.sent).toHaveLength(1);
    expect(t.workspace.workflow?.reason).toMatchObject({
      code: 'check-failed',
      fixes: 1,
    });
  });

  it('gives the failed checks new attempts when you send them back', async () => {
    const t = setupTeam();
    t.workspace.checkRuns = [
      { id: 'c1', command: 'npm run lint', state: 'passed' },
      { id: 'c2', command: 'npm test', state: 'failed' },
    ] as Workspace['checkRuns'];
    t.running.add('builder');
    expect(await t.workflow.sendFailedChecks('ws')).toMatchObject({
      ok: false,
    });
    t.running.clear();

    expect(await t.workflow.sendFailedChecks('ws')).toEqual(OK);
    await t.finishTurn('builder', turn());

    expect(t.host.checks.output.mock.calls).toEqual([['ws', 'c2']]);
    expect(t.sent[0].sessionId).toBe('builder');
    expect(t.sent[0].text).toContain('npm test');
    expect(t.sent[0].text).toContain('saved output');
    expect(t.workspace.workflow?.reason?.code).toBe('clean');
  });

  it('checks again after your next message, also with an open PR', async () => {
    const t = setupTeam();
    await t.finishTurn('builder', turn());
    t.workspace.prs.push({ url: 'https://pr', sessionId: null });
    t.checkResults.push(failing());
    t.workflow.userSent('builder');
    await t.finishTurn('builder', turn());
    expect(t.host.checks.run).toHaveBeenCalledTimes(2);
    expect(t.sent.at(-1)?.text).toContain('commit and push the fix');
  });

  it('stops the checks of a paused mission, and runs them again when it continues', async () => {
    const t = setupTeam();
    let release = () => {};
    t.host.checks.run.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ kind: 'cancelled' });
        }),
    );
    t.workflow.turnFinished(chat('builder'), turn());
    await vi.waitFor(() =>
      expect(t.workspace.workflow?.stage).toBe('checking'),
    );
    t.workspace.pause = { by: 'you', at: '', stopped: [], waiting: [] };
    t.workflow.holdChecks('ws');
    expect(t.host.checks.cancel).toHaveBeenCalledWith('ws');
    release();
    await t.settled();
    t.workflow.interruptAll();
    expect(t.workspace.workflow?.stage).toBe('checking');

    delete t.workspace.pause;
    t.workflow.continueChecks('ws');
    await t.settled();
    expect(t.host.checks.run).toHaveBeenCalledTimes(2);
    expect(t.workspace.workflow?.reason?.code).toBe('clean');
  });

  it('does not go on when a pause stops the test without the fix', async () => {
    const t = setupTeam();
    t.host.fixesBug.mockResolvedValue(true);
    t.host.checks.runWithoutFix.mockImplementationOnce(async () => {
      t.workspace.pause = { by: 'you', at: '', stopped: [], waiting: [] };
      t.workflow.holdChecks('ws');
      return undefined;
    });
    await t.finishTurn('builder', turn());
    expect(t.workspace.workflow?.stage).toBe('checking');

    delete t.workspace.pause;
    t.workflow.continueChecks('ws');
    await t.settled();
    expect(t.host.checks.runWithoutFix).toHaveBeenCalledTimes(2);
    expect(t.workspace.workflow?.reason?.code).toBe('clean');
  });

  it('checks the work from before a pause, also when nothing changes after it', async () => {
    const t = setupTeam();
    t.workspace.pause = {
      by: 'you',
      at: '',
      stopped: ['builder'],
      waiting: [],
    };
    await t.finishTurn('builder', turn({ stopped: true, files: undefined }));
    expect(t.host.checks.run).not.toHaveBeenCalled();

    delete t.workspace.pause;
    await t.finishTurn('builder', turn({ files: [] }));
    expect(t.host.checks.run).toHaveBeenCalledTimes(1);
  });

  it('keeps a review round open while its mission is paused', async () => {
    const t = setup();
    armWorkflow(t.workspace, 'builder');
    await t.finishTurn('builder', turn());
    t.workspace.pause = {
      by: 'you',
      at: '',
      stopped: [t.reviewId()],
      waiting: [],
    };
    await t.finishTurn(t.reviewId(), turn({ stopped: true }));
    expect(t.workspace.workflow).toMatchObject({
      stage: 'reviewing',
      round: 1,
    });

    delete t.workspace.pause;
    await t.finishTurn(t.reviewId(), turn({ reply: reply(0) }));
    expect(t.workspace.workflow?.reason?.code).toBe('clean');
  });

  it('stops running checks when you send a message, and starts them again after the turn', async () => {
    const t = setupTeam();
    let release = () => {};
    t.host.checks.run.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ kind: 'cancelled' });
        }),
    );
    t.workflow.turnFinished(chat('builder'), turn());
    await vi.waitFor(() =>
      expect(t.workspace.workflow?.stage).toBe('checking'),
    );
    t.workflow.userSent('builder');
    expect(t.host.checks.cancel).toHaveBeenCalledWith('ws');
    release();
    await t.finishTurn('builder', turn({ files: [] }));
    expect(t.host.checks.run).toHaveBeenCalledTimes(2);
    expect(t.workspace.workflow?.reason?.code).toBe('clean');
  });

  it('checks the changes of one chat after a question in another one', async () => {
    const t = setupTeam();
    t.workspace.sessions.push(chat('second'));
    t.running.add('second');
    t.workflow.userSent('second');
    await t.finishTurn('builder', turn());
    expect(t.host.checks.run).not.toHaveBeenCalled();
    t.running.delete('second');
    t.checkResults.push(failing());
    await t.finishTurn('second', turn({ files: [] }));
    expect(t.host.checks.run).toHaveBeenCalledTimes(1);
    expect(t.sent.at(-1)?.sessionId).toBe('builder');
  });

  it('does not check after a question when nothing changed since the last check', async () => {
    const t = setupTeam();
    await t.finishTurn('builder', turn());
    t.workflow.setPaused('ws', true);
    t.workflow.setPaused('ws', false);
    t.workflow.userSent('builder');
    await t.finishTurn('builder', turn({ files: [] }));
    expect(t.host.checks.run).toHaveBeenCalledTimes(1);
  });

  it('asks you, not the agent, when a command is not approved', async () => {
    const t = setupTeam();
    t.checkResults.push({ kind: 'blocked', message: 'You did not allow it' });
    await t.finishTurn('builder', turn());
    expect(t.sent).toEqual([]);
    expect(t.workspace.workflow?.reason).toMatchObject({
      code: 'check-blocked',
      detail: 'You did not allow it',
    });
  });

  describe('before the pull request', () => {
    function setupPr() {
      const t = setupTeam();
      t.config.checks = [UNIT_TESTS, E2E];
      return t;
    }
    const ranChecks = (t: ReturnType<typeof setup>) =>
      t.host.checks.run.mock.calls.map((call) => (call as unknown[])[1]);

    it('asks for the pull request after its checks pass', async () => {
      const t = setupPr();
      expect(await t.workflow.createPr('ws', 'builder')).toEqual(OK);
      await t.settled();
      expect(ranChecks(t)).toEqual([[E2E]]);
      expect(t.sent).toHaveLength(1);
      expect(t.sent[0].text).toContain('pull request');
      expect(t.workspace.workflow).toMatchObject({ stage: 'idle' });
    });

    it('lets the agent fix a failure, and checks all of it again', async () => {
      const t = setupPr();
      t.checkResults.push(failing('e2e is red'));
      await t.workflow.createPr('ws', 'builder');
      await t.settled();
      expect(t.sent[0].text).toContain('e2e is red');
      await t.finishTurn('builder', turn());
      expect(ranChecks(t)).toEqual([[E2E], [UNIT_TESTS, E2E]]);
      expect(t.sent).toHaveLength(2);
      expect(t.sent[1].text).toContain('pull request');
    });

    it('asks for no pull request after you write to the agent', async () => {
      const t = setupPr();
      t.checkResults.push(failing());
      await t.workflow.createPr('ws', 'builder');
      await t.settled();
      t.workflow.userSent('builder');
      await t.finishTurn('builder', turn());
      expect(ranChecks(t)).toEqual([[E2E], [UNIT_TESTS]]);
      expect(t.sent).toHaveLength(1);
    });

    it('leaves it to the caller when there is nothing to check, and waits for a busy agent', async () => {
      const t = setupPr();
      t.running.add('builder');
      expect(await t.workflow.createPr('ws', 'builder')).toMatchObject({
        ok: false,
      });
      t.config.checks = [UNIT_TESTS];
      expect(await t.workflow.createPr('ws', 'builder')).toBeNull();
    });

    it('keeps the review result, and never asks the reviewer for the pull request', async () => {
      const t = setupPr();
      t.workspace.sessions.push(chat('review-1'));
      t.workspace.workflow = {
        stage: 'idle',
        round: 2,
        builderSessionId: 'builder',
        reviewSessionId: 'review-1',
        reason: { code: 'findings-left', detail: '2' },
        paused: false,
        armed: false,
      };
      await t.workflow.createPr('ws', 'review-1');
      await t.settled();
      expect(t.sent.map(({ sessionId }) => sessionId)).toEqual(['builder']);
      expect(t.workspace.workflow.reason).toMatchObject({
        code: 'findings-left',
        seen: true,
      });
    });

    it('runs a failed check again after you send it back', async () => {
      const t = setupPr();
      t.workspace.checkRuns = [
        { id: 'run-1', command: E2E.run, when: E2E.when, state: 'failed' },
      ] as Workspace['checkRuns'];
      expect(await t.workflow.sendFailedChecks('ws')).toEqual(OK);
      await t.settled();
      await t.finishTurn('builder', turn());
      expect(ranChecks(t)).toEqual([[UNIT_TESTS, E2E]]);
      expect(t.sent.at(-1)?.text).toContain('pull request');
    });

    it('runs them before the draft of an unattended workspace', async () => {
      const t = setupPr();
      t.workspace.unattended = true;
      await t.finishTurn('builder', turn());
      expect(ranChecks(t)).toEqual([[UNIT_TESTS], [E2E]]);
      expect(t.workspace.workflow?.stage).toBe('opening-pr');
      expect(t.sent.at(-1)?.text).toContain('draft');
    });
  });

  describe('before the merge', () => {
    const size = { ...E2E, name: 'size', when: 'before-merge' } as const;
    const pr = { number: 7, headRefName: 'yen', headRefOid: 'abc' };
    const setupMerge = () => setupTeam((team) => ({ ...team, checks: [size] }));

    it('stops the merge when a check fails or the agent works', async () => {
      const t = setupMerge();
      t.checkResults.push(failing());
      expect(await t.workflow.checkBeforeMerge('ws', pr)).toContain('npm test');
      expect(t.host.checks.run).toHaveBeenCalledWith(t.workspace, [size]);
      expect(t.sent).toEqual([]);
      expect(t.workspace.workflow?.stage).toBe('idle');

      expect(await t.workflow.checkBeforeMerge('ws', pr)).toBeNull();
      t.running.add('builder');
      expect(await t.workflow.checkBeforeMerge('ws', pr)).toContain(
        'still working',
      );
    });

    it('runs nothing when the workspace has other code than the pull request', async () => {
      const t = setupMerge();
      t.host.whyOtherCode.mockResolvedValueOnce('Push your commits first');
      expect(await t.workflow.checkBeforeMerge('ws', pr)).toBe(
        'Push your commits first',
      );
      expect(t.host.checks.run).not.toHaveBeenCalled();
    });

    it('leaves the checks alone that replaced its own', async () => {
      const t = setupMerge();
      t.host.checks.run.mockImplementationOnce(async () => {
        t.workspace.workflow!.stage = 'checking';
        return { kind: 'cancelled' };
      });
      expect(await t.workflow.checkBeforeMerge('ws', pr)).toContain('stopped');
      expect(t.workspace.workflow?.stage).toBe('checking');
    });

    it('still runs when you stopped the mission at its cost limit', async () => {
      const t = setupMerge();
      const pause = { at: '', stopped: [], waiting: [] };
      t.workspace.pause = { ...pause, by: 'cost-limit' };
      expect(await t.workflow.checkBeforeMerge('ws', pr)).toContain('paused');
      t.workspace.pause = { ...pause, by: 'stopped-at-limit' };
      expect(await t.workflow.checkBeforeMerge('ws', pr)).toBeNull();
      expect(t.host.checks.run).toHaveBeenCalledTimes(1);
    });

    it('ends when the mission is paused, and does not start again by itself', async () => {
      const t = setupMerge();
      t.host.checks.run.mockImplementationOnce(async () => {
        t.workspace.pause = { by: 'you', at: '', stopped: [], waiting: [] };
        t.workflow.holdChecks('ws');
        return { kind: 'cancelled' };
      });
      expect(await t.workflow.checkBeforeMerge('ws', pr)).toContain('stopped');
      expect(t.workspace.workflow?.stage).toBe('idle');
      expect(await t.workflow.checkBeforeMerge('ws', pr)).toContain('paused');

      delete t.workspace.pause;
      t.workflow.continueChecks('ws');
      await t.settled();
      expect(t.host.checks.run).toHaveBeenCalledTimes(1);
    });
  });

  describe('with a task of a run', () => {
    function setupTask(change?: (team: Team) => Team) {
      const t = setupTeam(change);
      const task = {
        id: 't1',
        workspaceId: 'ws',
        sessionId: 'builder',
        status: 'checking',
        result: { outcome: 'succeeded', summary: 'done', files: [] },
      } as unknown as OrchestrationTask;
      const waiting = { id: 't2', status: 'pending' } as OrchestrationTask;
      t.state.runs.push({
        coordinatorWorkspaceId: 'lead',
        tasks: [task, waiting],
      } as unknown as OrchestrationRun);
      t.workspace.workflow = undefined;
      const verdicts = () =>
        t.host.taskChecked.mock.calls.map(([, problem]) => problem);
      return { ...t, task, verdicts };
    }

    it('reports the task once, after the fix passes', async () => {
      const t = setupTask();
      t.checkResults.push(failing());
      await t.finishTurn('builder', turn());
      expect(t.verdicts()).toEqual([]);
      await t.finishTurn('builder', turn());
      expect(t.verdicts()).toEqual([null]);
      expect(t.host.alert).not.toHaveBeenCalled();
    });

    it('skips the checks when the task changed nothing', async () => {
      const t = setupTask();
      t.host.hasChanges.mockResolvedValue(false);
      await t.finishTurn('builder', turn({ files: [] }));
      expect(t.host.checks.run).not.toHaveBeenCalled();
      expect(t.verdicts()).toEqual([null]);
    });

    it('reports a problem after the last attempt, and checks again after a message', async () => {
      const t = setupTask((team) => ({
        ...team,
        steps: { ...team.steps, attempts: 0 },
      }));
      t.checkResults.push(failing());
      await t.finishTurn('builder', turn());
      expect(t.verdicts()).toEqual([
        expect.stringContaining('`npm test` still fails'),
      ]);
      t.workflow.agentSent('builder');
      expect(t.task.status).toBe('checking');
      await t.finishTurn('builder', turn());
      expect(t.verdicts().at(-1)).toBeNull();
    });

    it('waits while you paused it, and goes on after the pause', async () => {
      const t = setupTask();
      t.workflow.setPaused('ws', true);
      await t.finishTurn('builder', turn());
      expect(t.host.checks.run).not.toHaveBeenCalled();
      t.workflow.setPaused('ws', false);
      await t.finishTurn('other', turn());
      expect(t.verdicts()).toEqual([null]);
    });

    it('leaves a task alone that its worker reported as failed', async () => {
      const t = setupTask();
      t.task.status = 'failed';
      t.workflow.agentSent('builder');
      expect(t.task.status).toBe('failed');
    });

    it('reports a task whose reviewer chat you close', async () => {
      const t = setupTask(() => autoTeam(defaultSettings('/home')));
      await t.finishTurn('builder', turn());
      t.workflow.chatClosed(t.reviewId());
      await t.finishTurn('other', turn());
      expect(t.verdicts()).toEqual([
        expect.stringContaining('review chat closed'),
      ]);
    });

    it('reports a task whose worker chat you close', async () => {
      const t = setupTask();
      t.workflow.chatClosed('builder');
      await t.finishTurn('other', turn());
      expect(t.verdicts()).toEqual([
        expect.stringContaining('builder chat closed'),
      ]);
    });

    it('does not blame the worker for a review that stops after a message', async () => {
      const t = setupTask(() => autoTeam(defaultSettings('/home')));
      await t.finishTurn('builder', turn());
      t.workflow.agentSent('builder');
      t.running.add('builder');
      await t.finishTurn(t.reviewId(), turn({ stopped: true }));
      expect(t.verdicts()).toEqual([]);
      expect(t.task.status).toBe('checking');
    });

    it('reports a turn that you stopped, but not one that a queued message ends', async () => {
      const t = setupTask();
      t.host.hasQueued.mockResolvedValueOnce(true);
      await t.finishTurn('builder', turn({ stopped: true }));
      expect(t.verdicts()).toEqual([]);
      await t.finishTurn('builder', turn({ stopped: true }));
      expect(t.verdicts()).toEqual([expect.stringContaining('You stopped')]);
      expect(t.host.checks.run).not.toHaveBeenCalled();
    });

    it('never opens a pull request for a task', async () => {
      const t = setupTask();
      t.workspace.unattended = true;
      await t.finishTurn('builder', turn());
      expect(t.sent).toEqual([]);
      expect(t.verdicts()).toEqual([null]);
    });
  });
});
