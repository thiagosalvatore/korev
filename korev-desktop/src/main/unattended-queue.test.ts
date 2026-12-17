import { describe, expect, it } from 'vitest';
import type {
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
    unattendedQueue: [] as UnattendedTask[],
    settings: { ...defaultSettings('/home'), maxUnattended },
  };
  let nextId = 0;
  const ctx = {
    store: { state, save: () => undefined },
    emitState: () => undefined,
    runtime: () => ({ status: 'idle' }) as WorkspaceRuntime,
    deps: { newId: () => `id-${nextId++}` },
  } as unknown as Context;
  const started: SendOptions[] = [];
  const sources: WorkspaceSource[] = [];
  const queue = createUnattendedQueue(ctx, {
    createWorkspaces: (_repoIds, task, source) => {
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
  const addTasks = (...prompts: string[]) =>
    queue.add(
      prompts.map((prompt) => ({
        repoId: 'repo',
        prompt,
        goal: true,
        source: 'cli' as const,
      })),
    );
  return { state, queue, started, sources, addTasks };
}

describe('unattended queue', () => {
  it('starts tasks up to the limit and keeps the rest waiting', () => {
    const { state, started, addTasks } = setup(2);

    addTasks('one', 'two', 'three');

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

  it('starts the next task when a workflow finishes or a workspace is archived', () => {
    const { state, queue, started, addTasks } = setup(2);
    addTasks('one', 'two', 'three', 'four');

    state.workspaces[0].workflow = {
      stage: 'idle',
      reason: { code: 'clean' },
    } as Workspace['workflow'];
    queue.startWaiting();
    state.workspaces[1].archivedAt = '2026-12-17';
    queue.startWaiting();

    expect(started.map((task) => task.text)).toEqual([
      'one',
      'two',
      'three',
      'four',
    ]);
  });

  it('starts a task with the model and base branch it was queued with', () => {
    const { queue, started, sources } = setup(1);
    const options = {
      agent: 'codex' as const,
      model: 'gpt-5',
      effort: 'high',
      fast: true,
    };

    queue.add([
      {
        repoId: 'repo',
        prompt: 'Fix it',
        goal: false,
        source: 'new-workspace',
        options,
        baseBranch: 'release',
      },
    ]);

    expect(started).toEqual([{ ...options, text: 'Fix it', planMode: false }]);
    expect(sources).toEqual([{ kind: 'new', baseBranch: 'release' }]);
  });
});
