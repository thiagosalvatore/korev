import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FAILS_WITHOUT_FIX, PASSES_WITHOUT_FIX } from '../shared/bug-fix';
import type { Repo, RepoCheck, Workspace } from '../shared/model';
import { defaultSettings } from '../shared/settings-registry';
import { removeBaseWorktree } from './base-worktree';
import { createCheckRuns } from './check-runs';
import { runProcess } from './command-runner';
import type { Context } from './context';
import { createGit } from './git';

vi.mock(import('./command-approval'), async (original) => ({
  ...(await original()),
  requireApproved: vi.fn(async () => ({ ok: true as const, value: undefined })),
  approvedEnvironment: vi.fn(async () => ({})),
}));

const TESTS = {
  name: 'tests',
  run: 'for t in tests/*.sh; do sh "$t" || { echo "$t failed"; exit 1; }; done',
  when: 'each-task',
} as const;

describe('a test without the fix', () => {
  let home: string;
  let repoPath: string;
  let setups: string;

  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

  async function write(root: string, file: string, text: string) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(path.join(root, file), text);
  }

  beforeEach(async () => {
    home = await mkdtemp(path.join(tmpdir(), 'korev-fix-'));
    repoPath = path.join(home, 'web');
    setups = path.join(home, 'setups');
    execFileSync('git', ['init', '-q', '-b', 'main', repoPath]);
    git(repoPath, 'config', 'user.email', 'dev@example.com');
    git(repoPath, 'config', 'user.name', 'Dev');
    git(repoPath, 'config', 'commit.gpgsign', 'false');
    await write(repoPath, 'price', '12');
    await write(repoPath, 'tests/exists.sh', 'test -f price');
    await write(
      repoPath,
      '.korev/settings.toml',
      `[scripts]\nsetup = "echo $KOREV_WORKSPACE_NAME >> ${setups}"\n`,
    );
    git(repoPath, 'add', '-A');
    git(repoPath, 'commit', '-q', '-m', 'init');
  });

  afterEach(() => rm(home, { recursive: true, force: true }));

  function setup() {
    const worktree = path.join(home, 'agent');
    git(repoPath, 'worktree', 'add', '-q', '-b', 'fix', worktree);
    const workspace = {
      id: 'ws',
      repoId: 'repo',
      name: 'fix',
      baseBranch: 'main',
      path: worktree,
      port: 4000,
    } as Workspace;
    let ids = 0;
    const settings = { ...defaultSettings(home), workspacesRoot: home };
    const repo = {
      id: 'repo',
      name: 'acme',
      path: repoPath,
      scripts: { run: [] },
      defaultBranch: 'main',
    } as unknown as Repo;
    const other = { ...repo, id: 'other' };
    const repos = [repo, other];
    const ctx = {
      deps: {
        run: runProcess,
        env: process.env,
        shell: '/bin/sh',
        userDataPath: path.join(home, 'user-data'),
        newId: () => `run-${++ids}`,
        now: () => new Date(0),
      },
      git: createGit(runProcess, process.env),
      store: {
        state: { settings, workspaces: [workspace], repos },
        save: () => undefined,
      },
      emitState: () => undefined,
      repo: (id: string) => repos.find((one) => one.id === id),
      workspace: () => workspace,
    } as unknown as Context;
    return { workspace, checks: createCheckRuns(ctx), repo, other, ctx };
  }

  it('is confirmed when only the fix makes it pass, and leaves the agent alone', async () => {
    const { workspace, checks } = setup();
    await write(workspace.path, 'price', '1200');
    await write(workspace.path, 'tests/yen.sh', 'grep -q 1200 price');
    const before = git(workspace.path, 'status', '--porcelain', '-uall');

    await checks.runWithoutFix(workspace, [TESTS]);
    expect(workspace.checkRuns).toMatchObject([
      { name: FAILS_WITHOUT_FIX, state: 'passed' },
    ]);
    expect(git(workspace.path, 'status', '--porcelain', '-uall')).toBe(before);
    expect(await readFile(path.join(workspace.path, 'price'), 'utf8')).toBe(
      '1200',
    );

    await checks.runWithoutFix(workspace, [TESTS]);
    expect(await readFile(setups, 'utf8')).toBe('acme-base\n');
  });

  it('is a warning when it also passes without the fix', async () => {
    const { workspace, checks } = setup();
    await write(workspace.path, 'price', '1200');
    await write(workspace.path, 'tests/yen.sh', 'test -s price');
    await checks.runWithoutFix(workspace, [TESTS]);
    expect(workspace.checkRuns).toMatchObject([
      { name: PASSES_WITHOUT_FIX, state: 'warned' },
    ]);
  });

  it('keeps what the setup made, and removes what an earlier run made', async () => {
    await write(repoPath, '.gitignore', 'dist/\n');
    await write(repoPath, 'tests/exists.sh', 'test -f generated');
    await write(
      repoPath,
      '.korev/settings.toml',
      '[scripts]\nsetup = "touch generated"\n',
    );
    git(repoPath, 'add', '-A');
    git(repoPath, 'commit', '-q', '-m', 'build the tests');
    const { workspace, checks } = setup();
    await write(workspace.path, 'price', '1200');
    await write(workspace.path, 'tests/yen.sh', 'grep -q 1200 price');
    const run =
      'mkdir -p dist && cp tests/*.sh dist && for t in dist/*.sh; do sh "$t" || exit 1; done';
    await checks.runWithoutFix(workspace, [{ ...TESTS, run }]);
    expect(workspace.checkRuns).toMatchObject([{ state: 'passed' }]);
  });

  it('does not run a test that the agent renamed or deleted', async () => {
    const { workspace, checks } = setup();
    await write(workspace.path, 'price', '1200');
    git(workspace.path, 'mv', 'tests/exists.sh', 'tests/présent.sh');
    const run = 'test "$(ls tests | wc -l)" -eq 1';
    await checks.runWithoutFix(workspace, [{ ...TESTS, run }]);
    expect(workspace.checkRuns).toMatchObject([{ state: 'warned' }]);
  });

  it('tries a command on the main branch, not on the work of an agent', async () => {
    const { workspace, checks, repo } = setup();
    await write(workspace.path, 'price', '1200');
    const check = { name: 'price', run: 'cat price; exit 1' } as RepoCheck;
    expect(await checks.tryOut(repo, check)).toEqual({
      state: 'failed',
      output: '12',
    });
    const watch = checks.tryOut(repo, { ...check, run: 'sleep 60' });
    checks.cancel(repo.id);
    expect(await watch).toBeNull();
  });

  it('says why a try stopped when a mission needs the main branch', async () => {
    const { workspace, checks, repo } = setup();
    const waiting = { name: 'watch', run: 'sleep 60' } as RepoCheck;
    const watch = checks.tryOut(repo, waiting);
    await checks.runWithoutFix(workspace, [TESTS]);
    await write(workspace.path, 'price', '1200');
    await write(workspace.path, 'tests/yen.sh', 'grep -q 1200 price');
    await checks.runWithoutFix(workspace, [TESTS]);
    expect(workspace.checkRuns).toMatchObject([{ state: 'passed' }]);
    expect(await watch).toMatchObject({
      state: 'not-finished',
      output: expect.stringContaining('the check of a mission'),
    });
  });

  it('gives the main branch of each repository a port that stays', async () => {
    const { checks, repo, other, ctx } = setup();
    const port = { name: 'port', run: 'echo $KOREV_PORT' } as RepoCheck;
    const [first, second] = await Promise.all([
      checks.tryOut(repo, port),
      checks.tryOut(other, port),
    ]);
    expect(first).toMatchObject({ state: 'passed' });
    expect(second).toMatchObject({ state: 'passed' });
    expect(first!.output).not.toBe(second!.output);
    ctx.store.state.repos.reverse();
    expect(await checks.tryOut(repo, port)).toEqual(first);
  });

  it('tries nothing in a repository that is being removed', async () => {
    const { checks, repo, ctx } = setup();
    const check = { name: 'price', run: 'cat price' } as RepoCheck;
    await checks.tryOut(repo, check);
    const removal = removeBaseWorktree(ctx, repo);
    const late = checks.tryOut(repo, check);
    await removal;
    expect(await late).toMatchObject({ state: 'not-finished' });
    expect(git(repoPath, 'worktree', 'list')).not.toContain('.base-repo');
  });

  it('does not run the hooks of the repository', async () => {
    const { workspace, checks } = setup();
    const hook = path.join(repoPath, '.git/hooks/post-checkout');
    const marker = path.join(home, 'hook-ran');
    await writeFile(hook, `#!/bin/sh\ntouch ${marker}\n`, { mode: 0o755 });
    await write(workspace.path, 'price', '1200');
    await write(workspace.path, 'tests/yen.sh', 'grep -q 1200 price');
    await checks.runWithoutFix(workspace, [TESTS]);
    expect(workspace.checkRuns).toMatchObject([{ state: 'passed' }]);
    await expect(readFile(marker)).rejects.toThrow();
  });

  it('says nothing about the test when the base already fails', async () => {
    await write(repoPath, 'tests/broken.sh', 'exit 1');
    git(repoPath, 'add', '-A');
    git(repoPath, 'commit', '-q', '-m', 'broken');
    const { workspace, checks } = setup();
    await write(workspace.path, 'price', '1200');
    await write(workspace.path, 'tests/yen.sh', 'grep -q 1200 price');
    await checks.runWithoutFix(workspace, [TESTS]);
    const [run] = workspace.checkRuns!;
    expect(run).toMatchObject({ name: FAILS_WITHOUT_FIX, state: 'cancelled' });
    expect(await checks.output('ws', run.id)).toContain(
      'tests/broken.sh failed',
    );
  });

  it('does not run when the change has no test, or only tests', async () => {
    const { workspace, checks } = setup();
    await write(workspace.path, 'tests/yen.sh', 'true');
    await checks.runWithoutFix(workspace, [TESTS]);
    await rm(path.join(workspace.path, 'tests/yen.sh'));
    await write(workspace.path, 'price', '1200');
    await checks.runWithoutFix(workspace, [TESTS]);
    expect(workspace.checkRuns).toBeUndefined();
  });
});
