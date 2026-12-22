import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RepoCheckTime, Workspace } from '../shared/model';
import { defaultSettings } from '../shared/settings-registry';
import { runProcess } from './command-runner';
import { createCheckRuns } from './check-runs';
import { requireApproved } from './command-approval';
import type { Context } from './context';
import { createGit } from './git';

vi.mock(import('./command-approval'), async (original) => ({
  ...(await original()),
  requireApproved: vi.fn(async () => ({ ok: true as const, value: undefined })),
  approvedEnvironment: vi.fn(async () => ({})),
}));

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'korev-checks-'));
});

afterEach(() => rm(dir, { recursive: true, force: true }));

function check(name: string, run: string, when: RepoCheckTime = 'each-task') {
  return { name, run, when };
}

function setup() {
  const workspace = { id: 'ws', repoId: 'repo', path: dir } as Workspace;
  let ids = 0;
  const ctx = {
    deps: {
      run: runProcess,
      env: process.env,
      shell: '/bin/sh',
      userDataPath: path.join(dir, 'user-data'),
      newId: () => `run-${++ids}`,
      now: () => new Date(0),
    },
    git: createGit(runProcess, process.env),
    store: { state: { settings: defaultSettings(dir) }, save: () => undefined },
    emitState: () => undefined,
    repo: () => ({ id: 'repo', name: 'web', path: dir, scripts: { run: [] } }),
    workspace: () => workspace,
  } as unknown as Context;
  return { workspace, checks: createCheckRuns(ctx) };
}

describe('check runs', () => {
  it('runs every check, reports all failures and keeps the output out of the state', async () => {
    const { workspace, checks } = setup();
    const result = await checks.run(workspace, [
      check('types', 'echo wrong type; exit 1'),
      check('lint', 'true'),
      check('tests', 'echo 1 failed >&2; exit 1'),
    ]);
    expect(result).toEqual({
      kind: 'failed',
      failures: [
        { command: 'echo wrong type; exit 1', output: 'wrong type' },
        { command: 'echo 1 failed >&2; exit 1', output: '1 failed' },
      ],
    });
    expect(workspace.checkRuns).toMatchObject([
      { name: 'types', state: 'failed' },
      { name: 'lint', state: 'passed' },
      { name: 'tests', state: 'failed' },
    ]);
    expect(JSON.stringify(workspace)).not.toContain('"wrong type"');
    const [types] = workspace.checkRuns!;
    expect(await checks.output('ws', types.id)).toBe('wrong type');
    expect(await checks.output('ws', '../ws/run-1')).toBeNull();
  });

  it('replaces old results, and keeps those of the task when only the PR checks run', async () => {
    const { workspace, checks } = setup();
    await checks.run(workspace, [check('tests', 'true')]);
    await checks.run(workspace, [check('e2e', 'true', 'before-pr')]);
    await checks.run(workspace, [check('e2e', 'exit 1', 'before-pr')]);
    expect(workspace.checkRuns).toMatchObject([
      { name: 'tests', state: 'passed' },
      { name: 'e2e', state: 'failed' },
    ]);
    await checks.run(workspace, [check('tests', 'true')]);
    expect(workspace.checkRuns).toMatchObject([{ name: 'tests' }]);
  });

  it('runs nothing when you refuse one of the commands', async () => {
    const { workspace, checks } = setup();
    vi.mocked(requireApproved)
      .mockResolvedValueOnce({ ok: true, value: undefined })
      .mockResolvedValueOnce({ ok: false, message: 'Not allowed' });
    const result = await checks.run(workspace, [
      check('types', 'true'),
      check('tests', 'true'),
    ]);
    expect(result).toEqual({ kind: 'blocked', message: 'Not allowed' });
    expect(workspace.checkRuns).toBeUndefined();
  });

  it('stops a cancelled check together with the processes it started', async () => {
    const { workspace, checks } = setup();
    const pidFile = path.join(dir, 'pid');
    const running = checks.run(workspace, [
      check('slow', `sh -c 'echo $$ > ${pidFile}; sleep 60'; true`),
      check('next', 'true'),
    ]);
    await vi.waitFor(() => expect(existsSync(pidFile)).toBe(true));
    const pid = Number(await vi.waitFor(() => readFile(pidFile, 'utf8')));
    checks.cancel('ws');
    expect(await running).toEqual({ kind: 'cancelled' });
    expect(workspace.checkRuns).toMatchObject([
      { name: 'slow', state: 'cancelled' },
    ]);
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow());
  });

  it('stops a cancelled check that ignores the first signal', async () => {
    const { workspace, checks } = setup();
    const started = path.join(dir, 'started');
    const running = checks.run(workspace, [
      check('stubborn', `trap '' TERM; touch ${started}; sleep 60`),
    ]);
    await vi.waitFor(() => expect(existsSync(started)).toBe(true));
    checks.cancel('ws');
    expect(await running).toEqual({ kind: 'cancelled' });
  });
});
