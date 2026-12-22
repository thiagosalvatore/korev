import { describe, expect, it } from 'vitest';
import type {
  PrStatus,
  SendOptions,
  UnattendedTask,
  Workspace,
  WorkspaceRuntime,
  WorkspaceSource,
} from '../shared/model';
import { defaultSettings } from '../shared/settings-registry';
import type { Context } from './context';
import { createUnattendedQueue } from './unattended-queue';

function setup(maxUnattended: number) {
  const state = {
    repos: [{ id: 'repo' }],
    workspaces: [] as Workspace[],
    runs: [],
    unattendedQueue: [] as UnattendedTask[],
    settings: { ...defaultSettings('/home'), maxUnattended },
  };
  const clock = { ms: 0 };
  const notices: string[] = [];
  const failure: { message: string | null } = { message: null };
  let nextId = 0;
  const ctx = {
    store: { state, save: () => undefined },
    emitState: () => undefined,
    runtime: () => ({ status: 'idle' }) as WorkspaceRuntime,
    deps: {
      newId: () => `id-${nextId++}`,
      now: () => new Date(clock.ms),
      notify: (notice: { body: string }) => notices.push(notice.body),
    },
    background: (task: Promise<unknown>) => void task,
  } as unknown as Context;
  const started: SendOptions[] = [];
  const sources: WorkspaceSource[] = [];
  const pullRequest = {
    read: async (): Promise<PrStatus['state'] | null> => 'OPEN',
  };
  const queue = createUnattendedQueue(ctx, {
    pullRequestState: () => pullRequest.read(),
    createWorkspaces: async (_repoIds, task, source) => {
      if (failure.message) return { ok: false, message: failure.message };
      started.push(task);
      sources.push(source);
      const workspace = {
        id: `ws-${started.length}`,
        sessions: [{ id: `chat-${started.length}` }],
      } as Workspace;
      state.workspaces.push(workspace);
      return { ok: true, value: [workspace] };
    },
  });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const addTasks = async (...prompts: string[]) => {
    queue.add(
      prompts.map((prompt) => ({
        repoId: 'repo',
        prompt,
        goal: true,
        source: 'cli' as const,
      })),
    );
    await settle();
  };
  return {
    state,
    queue,
    started,
    sources,
    addTasks,
    settle,
    clock,
    notices,
    failure,
    pullRequest,
  };
}

describe('unattended queue', () => {
  it('starts tasks up to the limit and keeps the rest waiting', async () => {
    const { state, started, addTasks } = setup(2);

    await addTasks('one', 'two', 'three');

    expect(started.map((task) => [task.text, task.planMode])).toEqual([
      ['one', false],
      ['two', false],
    ]);
    expect(state.workspaces[0]).toMatchObject({
      unattended: true,
      goal: true,
      workflow: { armed: true, builderSessionId: 'chat-1' },
    });
    expect(state.unattendedQueue.map((task) => task.prompt)).toEqual(['three']);
  });

  it('starts the next task when a workflow finishes or a workspace is archived', async () => {
    const { state, queue, started, addTasks } = setup(2);
    await addTasks('one', 'two', 'three', 'four');

    state.workspaces[0].workflow = {
      stage: 'idle',
      reason: { code: 'clean' },
    } as Workspace['workflow'];
    await queue.startWaiting();
    state.workspaces[1].archivedAt = '2026-12-17';
    await queue.startWaiting();

    expect(started.map((task) => task.text)).toEqual([
      'one',
      'two',
      'three',
      'four',
    ]);
  });

  it('starts a task with the model and base branch it was queued with', async () => {
    const { state, queue, started, sources, settle } = setup(1);
    const options = {
      agent: 'codex' as const,
      model: 'gpt-5',
      effort: 'high',
      fast: true,
    };

    queue.add([
      {
        repoId: 'repo',
        folderId: 'launch',
        prompt: 'Fix it',
        goal: false,
        source: 'new-workspace',
        options,
        baseBranch: 'release',
      },
    ]);
    expect(state.unattendedQueue).toEqual([]);
    await settle();

    expect(started).toEqual([{ ...options, text: 'Fix it', planMode: false }]);
    expect(sources).toEqual([{ kind: 'new', baseBranch: 'release' }]);
    expect(state.workspaces[0].folderId).toBe('launch');
  });

  const pullRequest = {
    kind: 'pr' as const,
    url: 'https://pr/7',
    number: 7,
    branch: 'feature/login',
    baseBranch: 'main',
  };
  const onPullRequest = {
    repoId: 'repo',
    prompt: 'fix the build',
    goal: false,
    source: 'automation' as const,
    pullRequest,
  };

  it('drops a task when its pull request merged while it waited', async () => {
    const t = setup(1);
    t.pullRequest.read = async () => 'MERGED';
    t.queue.add([onPullRequest]);
    await t.settle();
    expect(t.started).toEqual([]);
    expect(t.state.unattendedQueue).toEqual([]);
    expect(t.notices).toEqual(['Pull request #7 is merged.']);
  });

  it('keeps a task in the queue while it reads the pull request, so that you can remove it', async () => {
    const t = setup(1);
    let answer = (_state: PrStatus['state']) => {};
    t.pullRequest.read = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    const [task] = t.queue.add([onPullRequest]);
    await t.settle();
    expect(t.state.unattendedQueue).toEqual([task]);
    t.queue.remove(task.id);
    answer('OPEN');
    await t.settle();
    expect(t.started).toEqual([]);
    expect(t.state.unattendedQueue).toEqual([]);
  });

  it('keeps a task when it cannot read the pull request', async () => {
    const t = setup(1);
    t.pullRequest.read = async () => {
      throw new Error('gh is gone');
    };
    t.queue.add([onPullRequest]);
    await t.settle();
    expect(t.started).toEqual([]);
    expect(t.state.unattendedQueue).toMatchObject([
      { problem: 'Korev could not read pull request #7.' },
    ]);
  });

  it('starts a task on the pull request it was queued with', async () => {
    const t = setup(1);
    t.queue.add([onPullRequest]);
    await t.settle();
    expect(t.sources).toEqual([pullRequest]);
    expect(t.state.workspaces[0].prs).toMatchObject([{ url: 'https://pr/7' }]);
  });

  it('keeps a task that cannot start, says why once, and tries again later', async () => {
    const { state, queue, started, addTasks, clock, notices, failure } =
      setup(1);
    failure.message = 'The team night has an error on line 3';

    await addTasks('one');
    await queue.startWaiting();

    expect(state.unattendedQueue).toMatchObject([
      { prompt: 'one', problem: failure.message },
    ]);
    expect(notices).toEqual([failure.message]);

    failure.message = null;
    clock.ms = 60_000;
    await queue.startWaiting();

    expect(started.map((task) => task.text)).toEqual(['one']);
    expect(state.unattendedQueue).toEqual([]);
  });
});
