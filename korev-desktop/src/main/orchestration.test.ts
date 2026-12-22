import { describe, expect, it, vi } from 'vitest';
import {
  MAX_WAKES_PER_RUN,
  type ChatItem,
  type OrchestrationRun,
  type Result,
  type Workspace,
} from '../shared/model';
import type { Context } from './context';
import { createOrchestration, MAX_RUN_DEPTH } from './orchestration';
import { defaultSettings } from '../shared/settings-registry';
import { autoTeam, type Team } from '../shared/teams';

const TURN_ENDED = { kind: 'result', ok: true } as ChatItem;
const OK: Result = { ok: true, value: undefined };

function workspace(name: string, groupId: string | null): Workspace {
  return {
    id: `${name}-ws`,
    repoId: 'repo',
    groupId,
    name,
    label: null,
    branch: name,
    baseBranch: 'main',
    path: `/work/${name}`,
    port: 0,
    createdAt: '',
    archivedAt: null,
    restoredAt: null,
    archiveSnapshot: null,
    keepAfterMerge: false,
    pausePrReady: false,
    keepPrReady: false,
    prReadyHandled: [],
    prProblemsDismissed: [],
    untrackedPrs: [],
    awaitsLane: false,
    prs: [],
    sessions: [
      {
        id: `${name}-chat`,
        title: name,
        agent: 'claude',
        model: 'claude-model',
        effort: 'high',
        fast: false,
        planMode: false,
        agentSessionId: null,
        forkOnNextTurn: false,
        createdAt: '',
      },
    ],
  };
}

function setup() {
  const state = {
    repos: [{ id: 'repo', name: 'acme' }],
    workspaces: [workspace('lead', null)],
    runs: [] as OrchestrationRun[],
    settings: defaultSettings('/home'),
  };
  const notify = vi.fn();
  let ids = 0;
  const ctx = {
    store: { state, save: () => undefined },
    emitState: () => undefined,
    runningSessions: new Set<string>(),
    deps: { newId: () => `id-${++ids}`, now: () => new Date(0), notify },
    runtime: () => ({ status: 'idle', prs: [] }),
    repo: (id: string) => state.repos.find((repo) => repo.id === id)!,
    git: { tryRun: async () => '1' },
    workspace: (id: string) => state.workspaces.find((ws) => ws.id === id)!,
  } as unknown as Context;
  const delivered: { sessionId: string; text: string }[] = [];
  const transcript: ChatItem[] = [];
  const firstMessages: string[] = [];
  const startedOn: string[][] = [];
  const waitingSessions: string[] = [];
  const taskChecks = {
    required: vi.fn(async () => false),
    start: vi.fn(),
    stop: vi.fn(),
    wereInterrupted: vi.fn(() => true),
    messaged: vi.fn(),
    accept: vi.fn(),
  };
  const orchestration = createOrchestration({
    ctx,
    send: async () => OK,
    continueChat: async (sessionId, text) => {
      delivered.push({ sessionId, text });
      return OK;
    },
    startWorker: (origin, lane, task, buildsOn) => {
      startedOn.push(buildsOn);
      origin.groupId ??= 'group';
      const created = workspace(lane.name, origin.groupId);
      Object.assign(created.sessions[0], {
        agent: task.agent,
        model: task.model,
      });
      state.workspaces.push(created);
      firstMessages.push(task.text);
      return created;
    },
    stopWorkspace: () => undefined,
    archive: async () => OK,
    transcript: async () => transcript,
    waitingSessions: () => waitingSessions,
    taskChecks,
  });
  const cli = (sessionId: string, ...argv: string[]) =>
    orchestration.runCli({ sessionId, argv });
  async function startWorker(
    coordinator: string,
    title: string,
    ...extra: string[]
  ) {
    await cli(
      coordinator,
      'task',
      'create',
      '--title',
      title,
      '--spec',
      'do it',
    );
    const run = state.runs.findLast(
      (entry) => entry.coordinatorSessionId === coordinator,
    )!;
    const id = run.tasks.at(-1)!.id;
    const started = await cli(
      coordinator,
      'worker',
      'start',
      '--task',
      id,
      ...extra,
    );
    expect(started.ok).toBe(true);
    return `${title}-chat`;
  }
  return {
    ctx,
    state,
    cli,
    orchestration,
    delivered,
    notify,
    taskChecks,
    transcript,
    startWorker,
    firstMessages,
    startedOn,
    waitingSessions,
  };
}

describe('orchestration', () => {
  it('holds messages after too many and delivers them when the run resumes', async () => {
    const { cli, orchestration, delivered, notify, state, startWorker } =
      setup();
    const worker = await startWorker('lead-chat', 'docs');

    for (let sent = 0; sent <= MAX_WAKES_PER_RUN; sent++)
      await cli(
        worker,
        'send',
        '--to',
        '@coordinator',
        '--body',
        `update ${sent}`,
      );

    expect(delivered).toHaveLength(MAX_WAKES_PER_RUN);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Orchestration paused' }),
    );
    const [run] = state.runs;
    expect(await orchestration.resumeRun(run.id)).toEqual(OK);
    expect(delivered.at(-1)?.text).toContain(`update ${MAX_WAKES_PER_RUN}`);
  });

  it('sends to idle workers and to workers of one agent', async () => {
    const { ctx, cli, delivered, startWorker } = setup();
    const busy = await startWorker('lead-chat', 'busy');
    const idle = await startWorker('lead-chat', 'idle', '--agent', 'codex');
    ctx.runningSessions.add(busy);

    await cli('lead-chat', 'send', '--to', '@idle', '--body', 'hello idle');
    await cli('lead-chat', 'send', '--to', '@codex', '--body', 'hello codex');

    expect(delivered.map((message) => message.sessionId)).toEqual([idle, idle]);
  });

  it(`stops workers from nesting runs more than ${MAX_RUN_DEPTH} levels deep`, async () => {
    const { cli, startWorker } = setup();
    let coordinator = 'lead-chat';
    for (let depth = 0; depth <= MAX_RUN_DEPTH; depth++)
      coordinator = await startWorker(coordinator, `level-${depth}`);

    const nested = await cli(
      coordinator,
      'run',
      'create',
      '--objective',
      'more',
    );

    expect(nested).toMatchObject({ ok: false });
    expect(nested.output).toContain('nest');
  });

  it('fails a running task whose workspace is archived and tells the coordinator', async () => {
    const { orchestration, state, delivered, startWorker } = setup();
    await startWorker('lead-chat', 'docs');

    await orchestration.workspaceArchived('docs-ws');

    expect(state.runs[0].tasks[0].status).toBe('failed');
    expect(delivered).toEqual([
      expect.objectContaining({
        sessionId: 'lead-chat',
        text: expect.stringContaining('Its workspace was archived.'),
      }),
    ]);
  });

  it('only lets a task depend on tasks created before it', async () => {
    const { cli } = setup();
    await cli('lead-chat', 'task', 'create', '--title', 'a', '--spec', 'a');
    await cli(
      'lead-chat',
      'task',
      'create',
      '--title',
      'b',
      '--spec',
      'b',
      '--deps',
      't1',
    );

    const cycle = await cli(
      'lead-chat',
      'task',
      'update',
      '--id',
      't1',
      '--deps',
      't2',
    );

    expect(cycle).toMatchObject({ ok: false });
    expect(cycle.output).toContain('created before it');
  });

  it('answers an unknown flag with an error instead of crashing', async () => {
    const { cli } = setup();

    const reply = await cli('lead-chat', 'task', 'list', '--colour');

    expect(reply).toMatchObject({ ok: false });
    expect(reply.output).toContain('--colour');
  });

  it('passes a worker question to the coordinator and the reply back, without reporting the worker idle', async () => {
    const { cli, orchestration, delivered, startWorker } = setup();
    const worker = await startWorker('lead-chat', 'docs');

    await cli(worker, 'ask', '--question', 'Which API?', '--options', 'v1,v2');
    await orchestration.turnFinished(worker);
    await cli('lead-chat', 'reply', '--id', 'q1', '--body', 'v2');

    expect(delivered).toEqual([
      expect.objectContaining({
        sessionId: 'lead-chat',
        text: expect.stringContaining('q1: Which API?'),
      }),
      expect.objectContaining({
        sessionId: worker,
        text: expect.stringContaining('v2'),
      }),
    ]);
  });

  it('blocks a task behind a gate until the user picks an option', async () => {
    const { cli, orchestration, state, delivered, notify, firstMessages } =
      setup();
    await cli(
      'lead-chat',
      'task',
      'create',
      '--title',
      'db',
      '--spec',
      'migrate',
    );
    await cli(
      'lead-chat',
      'gate',
      'create',
      '--task',
      't1',
      '--question',
      'Drop the old table?',
      '--options',
      'yes,no',
    );
    const [run] = state.runs;

    const blocked = await cli('lead-chat', 'worker', 'start', '--task', 't1');
    const wrongChoice = await orchestration.resolveGate(run.id, 'g1', 'maybe');
    const resolved = await orchestration.resolveGate(run.id, 'g1', 'no');
    const started = await cli('lead-chat', 'worker', 'start', '--task', 't1');

    expect(blocked.output).toContain('decision gate');
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Decision needed' }),
    );
    expect(wrongChoice.ok).toBe(false);
    expect(resolved.ok).toBe(true);
    expect(delivered[0].text).toContain('The user chose: no');
    expect(started.ok).toBe(true);
    expect(firstMessages[0]).toContain('Drop the old table? no');
  });

  it('resumes a task that was interrupted when Korev quit', async () => {
    const { orchestration, state, delivered, startWorker } = setup();
    const worker = await startWorker('lead-chat', 'docs');
    const [run] = state.runs;
    run.tasks[0].status = 'interrupted';

    await orchestration.resumeTask(run.id, 't1');

    expect(run.tasks[0].status).toBe('dispatched');
    expect(delivered).toEqual([expect.objectContaining({ sessionId: worker })]);
  });

  it('lets the coordinator close a task whose worker is idle', async () => {
    const { ctx, cli, state, transcript, startWorker } = setup();
    const worker = await startWorker('lead-chat', 'docs');
    const close = () =>
      cli('lead-chat', 'task', 'update', '--id', 't1', '--status', 'completed');

    expect(await close()).toMatchObject({ ok: false });
    transcript.push(TURN_ENDED);
    ctx.runningSessions.add(worker);
    expect(await close()).toMatchObject({ ok: false });
    ctx.runningSessions.delete(worker);
    expect(await close()).toMatchObject({ ok: true });
    expect(state.runs[0].tasks[0].status).toBe('completed');
  });

  describe('with checks', () => {
    async function setupChecked() {
      const t = setup();
      t.taskChecks.required.mockResolvedValue(true);
      const worker = await t.startWorker('lead-chat', 'docs');
      const [task] = t.state.runs[0].tasks;
      t.transcript.push(TURN_ENDED);
      const report = () =>
        t.cli(worker, 'done', '--outcome', 'succeeded', '--summary', 'written');
      return { ...t, worker, task, report };
    }

    it('wakes the coordinator once, after the checks pass', async () => {
      const t = await setupChecked();
      await t.report();
      await t.orchestration.turnFinished(t.worker);
      expect(t.task.status).toBe('checking');
      expect(t.delivered).toEqual([]);

      await t.orchestration.taskChecked('docs-ws', null);
      expect(t.task.status).toBe('completed');
      expect(t.delivered).toEqual([
        expect.objectContaining({
          sessionId: 'lead-chat',
          text: expect.stringContaining('written'),
        }),
      ]);
    });

    it('tells the coordinator what failed, and lets it accept the work', async () => {
      const t = await setupChecked();
      await t.report();
      await t.orchestration.taskChecked('docs-ws', '`npm test` still fails');
      expect(t.task.status).toBe('failed');
      expect(t.delivered[0].text).toContain('`npm test` still fails');
      expect(t.task.result?.summary).toBe('written');

      await t.cli(
        'lead-chat',
        'task',
        'update',
        '--id',
        't1',
        '--status',
        'completed',
      );
      expect(t.task).toMatchObject({
        status: 'completed',
        result: { outcome: 'succeeded' },
      });
      expect(t.taskChecks.accept).toHaveBeenCalledWith('docs-ws');
    });

    it('does not resume a task whose workspace is archived', async () => {
      const t = await setupChecked();
      await t.report();
      t.task.status = 'interrupted';
      t.state.workspaces[1].archivedAt = '2026-01-01';
      const resumed = await t.orchestration.resumeTask(
        t.state.runs[0].id,
        't1',
      );
      expect(resumed.ok).toBe(false);
      expect(t.task.status).toBe('interrupted');
    });

    it.each(['dispatched', 'interrupted'] as const)(
      'checks a %s task that the coordinator closes',
      async (status) => {
        const t = await setupChecked();
        t.task.status = status;
        await t.cli(
          'lead-chat',
          'task',
          'update',
          '--id',
          't1',
          '--status',
          'completed',
        );
        expect(t.task.status).toBe('checking');
        expect(t.taskChecks.start).toHaveBeenCalledWith('docs-ws');
      },
    );

    it('takes the task back when its worker asks a question', async () => {
      const t = await setupChecked();
      await t.report();
      await t.cli(t.worker, 'ask', '--question', 'Which API?');
      expect(t.task).toMatchObject({ status: 'dispatched', result: null });
      expect(t.taskChecks.stop).toHaveBeenCalledWith('docs-ws');
    });

    it('continues the checks, not the agent, after a restart', async () => {
      const t = await setupChecked();
      await t.report();
      t.task.status = 'interrupted';
      await t.orchestration.resumeTask(t.state.runs[0].id, 't1');
      expect(t.task.status).toBe('checking');
      expect(t.taskChecks.start).toHaveBeenCalledWith('docs-ws');
      expect(t.delivered).toEqual([]);
    });

    it('sends the worker on after a restart when it was still at work', async () => {
      const t = await setupChecked();
      await t.report();
      t.task.status = 'interrupted';
      t.taskChecks.wereInterrupted.mockReturnValue(false);
      await t.orchestration.resumeTask(t.state.runs[0].id, 't1');
      expect(t.task).toMatchObject({ status: 'dispatched', result: null });
      expect(t.delivered).toHaveLength(1);
    });
  });

  it('interrupts the running tasks of a mission without waking its lead', async () => {
    const { orchestration, state, delivered, startWorker } = setup();
    const worker = await startWorker('lead-chat', 'docs');
    const [run] = state.runs;
    const { workspaceId } = run.tasks[0];

    orchestration.interruptTasks(['lead-ws', workspaceId!]);
    await orchestration.turnFinished(worker);
    await orchestration.workspaceArchived(workspaceId!);

    expect(run.tasks[0].status).toBe('interrupted');
    expect(delivered).toEqual([]);

    state.workspaces.find((ws) => ws.id === workspaceId)!.archivedAt =
      '2026-01-02';
    const resumed = await orchestration.resumeTask(run.id, 't1');
    expect(resumed.ok).toBe(false);
    expect(run.tasks[0].status).toBe('interrupted');
  });

  it('sends to another workspace by name without a run', async () => {
    const { cli, state, delivered } = setup();
    state.workspaces.push(workspace('other', null));

    const reply = await cli(
      'lead-chat',
      'send',
      '--to',
      'other',
      '--body',
      'hi',
    );

    expect(reply.ok).toBe(true);
    expect(delivered).toEqual([
      {
        sessionId: 'other-chat',
        text: expect.stringContaining('korev send --to lead'),
      },
    ]);
  });

  it('lists the open workspaces when the target name is unknown', async () => {
    const { cli, state } = setup();
    state.workspaces.push(workspace('other', null));

    const reply = await cli(
      'lead-chat',
      'send',
      '--to',
      'nope',
      '--body',
      'hi',
    );

    expect(reply).toMatchObject({ ok: false });
    expect(reply.output).toContain('other');
  });

  it('still needs a run for @ targets', async () => {
    const { cli } = setup();

    const reply = await cli(
      'lead-chat',
      'send',
      '--to',
      '@all',
      '--body',
      'hi',
    );

    expect(reply).toMatchObject({ ok: false });
    expect(reply.output).toContain('not part of any run');
  });
});

describe('a mission with a team', () => {
  function teamSetup(change: Partial<Team> = {}) {
    const all = setup();
    const [lead] = all.state.workspaces;
    const auto = autoTeam(all.state.settings);
    lead.teamCopy = {
      ...auto,
      roles: auto.roles.map((role) =>
        role.id === 'builder' ? { ...role, model: 'builder-model' } : role,
      ),
      ...change,
    };
    const create = (title: string, ...extra: string[]) =>
      all.cli(
        'lead-chat',
        'task',
        'create',
        '--title',
        title,
        '--spec',
        'do',
        ...extra,
      );
    const start = (task: string, ...extra: string[]) =>
      all.cli('lead-chat', 'worker', 'start', '--task', task, ...extra);
    return { ...all, lead, create, start };
  }

  it('shows the tasks to the user first, and starts them as the user changed them', async () => {
    const { lead, create, start, orchestration, delivered, notify, state } =
      teamSetup();
    await create('api');
    await create('page', '--deps', 't1');

    await start('t1');
    await start('t1');

    expect(state.workspaces).toHaveLength(1);
    expect(notify).toHaveBeenCalledTimes(1);
    const { tasks } = lead.plan!;
    expect(tasks.map(({ id, after }) => [id, after])).toEqual([
      ['t1', []],
      ['t2', ['t1']],
    ]);

    const approved = await orchestration.approvePlan(
      lead.id,
      [{ ...tasks[0], title: 'endpoint' }],
      lead.plan!.id!,
    );
    const started = await start('t1');

    expect(approved.ok && started.ok).toBe(true);
    expect(delivered[0].text).toContain('t1 [ready] endpoint');
    expect(state.workspaces[1]).toMatchObject({
      name: 'endpoint',
      sessions: [{ model: 'builder-model', role: 'builder' }],
    });
  });

  it('asks again about a task that was not in the approved plan', async () => {
    const { lead, create, start, orchestration, state } = teamSetup();
    await create('api');
    await start('t1');
    await orchestration.approvePlan(lead.id, lead.plan!.tasks, lead.plan!.id!);
    await create('extra');

    await start('t2');

    expect(state.workspaces).toHaveLength(1);
    expect(lead.plan).toMatchObject({
      approvedAt: null,
      tasks: [{ id: 't2' }],
    });
  });

  it('refuses an answer to a plan that the lead changed since', async () => {
    const { lead, create, start, cli, orchestration } = teamSetup();
    await create('api');
    await start('t1');
    const shown = lead.plan!;
    await cli('lead-chat', 'task', 'update', '--id', 't1', '--spec', 'other');
    await start('t1');

    const answered = await orchestration.approvePlan(
      lead.id,
      shown.tasks,
      shown.id!,
    );

    expect(answered.ok).toBe(false);
    expect(lead.plan).toMatchObject({
      approvedAt: null,
      tasks: [{ spec: 'other' }],
    });
  });

  it('shows each change of the lead on the open plan, and refuses an answer to the old one', async () => {
    const { lead, create, start, cli, orchestration, notify } = teamSetup();
    await create('api');
    await start('t1');
    const shown = lead.plan!;

    await cli(
      'lead-chat',
      ...['task', 'update', '--id', 't1', '--spec', 'other'],
      ...['--done-when', 'It works; It is fast'],
    );
    await create('page', '--deps', 't1');

    expect(lead.plan).toMatchObject({
      approvedAt: null,
      tasks: [
        { id: 't1', spec: 'other', doneWhen: ['It works', 'It is fast'] },
        { id: 't2', after: ['t1'] },
      ],
    });
    expect(notify).toHaveBeenCalledTimes(1);
    const answered = await orchestration.approvePlan(
      lead.id,
      shown.tasks,
      shown.id!,
    );
    expect(answered.ok).toBe(false);
  });

  it('removes a task from the open plan when the lead closes it', async () => {
    const { lead, create, start, cli } = teamSetup();
    await create('api');
    await create('page');
    await start('t1');
    const close = (id: string) =>
      cli('lead-chat', 'task', 'update', '--id', id, '--status', 'failed');

    await close('t1');
    expect(lead.plan!.tasks.map(({ id }) => id)).toEqual(['t2']);

    await close('t2');
    expect(lead.plan).toBeUndefined();
  });

  it('keeps the open plan when the lead closes a task that is not on it', async () => {
    const { lead, create, start, cli, orchestration } = teamSetup();
    await create('api');
    await start('t1');
    await orchestration.approvePlan(lead.id, lead.plan!.tasks, lead.plan!.id!);
    await create('extra');
    await start('t2');
    const { id } = lead.plan!;

    await cli(
      'lead-chat',
      ...['task', 'update', '--id', 't1', '--status', 'failed'],
    );

    expect(lead.plan!.id).toBe(id);
  });

  it('tells the lead that a running worker does not see a change of its task', async () => {
    const { lead, create, start, cli, orchestration } = teamSetup();
    const change = (spec: string) =>
      cli('lead-chat', 'task', 'update', '--id', 't1', '--spec', spec);
    await create('api');
    expect((await change('first')).output).not.toContain('korev send');
    await start('t1');
    await orchestration.approvePlan(lead.id, lead.plan!.tasks, lead.plan!.id!);
    await start('t1');

    expect((await change('second')).output).toContain('korev send --to t1');
  });

  it('keeps the plan open while the lead waits for an answer', async () => {
    const { lead, create, start, orchestration, delivered, waitingSessions } =
      teamSetup();
    await create('api');
    await start('t1');
    waitingSessions.push('lead-chat');

    const answered = await orchestration.approvePlan(
      lead.id,
      lead.plan!.tasks,
      lead.plan!.id!,
    );

    expect(answered.ok).toBe(false);
    expect(lead.plan!.approvedAt).toBeNull();
    expect(delivered).toEqual([]);
  });

  it('refuses more tasks without stopping the tasks that already run', async () => {
    const { lead, create, start, orchestration, delivered } = teamSetup();
    await create('api');
    await start('t1');
    await orchestration.approvePlan(lead.id, lead.plan!.tasks, lead.plan!.id!);
    await start('t1');
    await create('extra');
    await start('t2');

    await orchestration.approvePlan(lead.id, [], lead.plan!.id!);

    expect(delivered.at(-1)!.text).toContain('Go on with the other tasks');
    expect((await start('t2')).ok).toBe(false);
  });

  it('starts without asking when the mission works alone', async () => {
    const { lead, create, start, state } = teamSetup();
    lead.unattended = true;
    await create('api');

    await start('t1');

    expect(state.workspaces).toHaveLength(2);
  });

  it('holds a team to its limits', async () => {
    const { create, start, cli } = teamSetup({
      addAgents: 'freely',
      limits: { agents: 1, messages: 100, cost: null },
    });
    await create('one');
    await create('two');

    expect((await create('x', '--role', 'writer')).output).toContain(
      'There is no role writer',
    );
    expect((await start('t1', '--model', 'other')).ok).toBe(false);
    expect((await start('t1')).ok).toBe(true);
    expect((await start('t2')).output).toContain('At most 1 agents');
    expect(
      (await cli('one-chat', 'run', 'create', '--objective', 'more')).output,
    ).toContain('Only the lead adds agents');
  });

  it('adds no agents when the team never does', async () => {
    const { create, start } = teamSetup({ addAgents: 'never' });
    await create('one');

    expect((await start('t1')).output).toContain('Do the work yourself');
  });

  it('asks again when the lead changes a task that has not started', async () => {
    const { lead, create, start, cli, orchestration, state } = teamSetup();
    await create('api');
    await start('t1');
    await orchestration.approvePlan(lead.id, lead.plan!.tasks, lead.plan!.id!);
    await cli('lead-chat', 'task', 'update', '--id', 't1', '--spec', 'other');

    await start('t1');

    expect(state.workspaces).toHaveLength(1);
    expect(lead.plan!.tasks).toMatchObject([{ id: 't1', spec: 'other' }]);
  });

  it('starts a failed worker again after the user allows its new role', async () => {
    const { lead, create, start, cli, orchestration, state } = teamSetup({
      roles: [
        ...autoTeam(defaultSettings('/home')).roles,
        {
          id: 'expert',
          agent: 'codex',
          model: 'big',
          effort: 'high',
          prompt: '',
          joins: 'when-needed',
          canEdit: true,
        },
      ],
    });
    await create('api');
    await start('t1');
    await orchestration.approvePlan(lead.id, lead.plan!.tasks, lead.plan!.id!);
    await start('t1');
    await cli('api-chat', 'done', '--outcome', 'failed', '--summary', 'no');
    await cli('lead-chat', 'task', 'update', '--id', 't1', '--role', 'expert');

    await start('t1');
    expect(lead.plan!.tasks).toMatchObject([{ id: 't1', role: 'expert' }]);
    await orchestration.approvePlan(lead.id, lead.plan!.tasks, lead.plan!.id!);
    await start('t1');

    expect(state.workspaces.at(-1)?.sessions[0]).toMatchObject({
      role: 'expert',
      model: 'big',
    });
  });

  it('starts a task on the branches of the tasks it needs', async () => {
    const { lead, create, start, cli, startedOn, firstMessages } = teamSetup();
    lead.unattended = true;
    await create('api');
    await create('schema');
    await create('page', '--deps', 't1,t2');
    for (const [task, chat] of [
      ['t1', 'api-chat'],
      ['t2', 'schema-chat'],
    ]) {
      await start(task);
      await cli(chat, 'done', '--outcome', 'succeeded', '--summary', 'ok');
    }

    await start('t3');

    expect(startedOn.at(-1)).toEqual(['api', 'schema']);
    expect(firstMessages.at(-1)).toContain('on these branches: api, schema');
  });

  it('looks further back when the task before it left no commits', async () => {
    const { ctx, lead, create, start, cli, startedOn } = teamSetup();
    lead.unattended = true;
    ctx.git.tryRun = async (_cwd, args) =>
      args.at(-1)?.endsWith('heads/look') ? '0' : '1';
    await create('api');
    await create('look', '--deps', 't1');
    await create('page', '--deps', 't2');
    for (const [task, chat] of [
      ['t1', 'api-chat'],
      ['t2', 'look-chat'],
    ]) {
      await start(task);
      await cli(chat, 'done', '--outcome', 'succeeded', '--summary', 'ok');
    }

    await start('t3');

    expect(startedOn.at(-1)).toEqual(['api']);
  });
});
