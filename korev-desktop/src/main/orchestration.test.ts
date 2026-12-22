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
    runtime: () => ({ status: 'idle' }),
    workspace: (id: string) => state.workspaces.find((ws) => ws.id === id)!,
  } as unknown as Context;
  const delivered: { sessionId: string; text: string }[] = [];
  const transcript: ChatItem[] = [];
  const firstMessages: string[] = [];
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
    startWorker: (origin, lane, task) => {
      origin.groupId ??= 'group';
      const created = workspace(lane.name, origin.groupId);
      created.sessions[0].agent = task.agent;
      state.workspaces.push(created);
      firstMessages.push(task.text);
      return created;
    },
    stopWorkspace: () => undefined,
    archive: async () => OK,
    transcript: async () => transcript,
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
