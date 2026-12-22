import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isTestFile } from '../shared/bug-fix';
import type { FileChange, Repo, Workspace } from '../shared/model';
import { requireApproved } from './command-approval';
import { runCheckCommand, type CommandOutcome } from './check-command';
import type { Context } from './context';
import {
  addDetachedWorktree,
  checkoutDetached,
  CONTEXT_DIR,
  isEmptyRepo,
  removeWorktree,
  slugify,
  startPoint,
  type Git,
} from './git';
import { FIRST_PORT, PORTS_PER_WORKSPACE } from './workspace-setup';
import { copyLocalFiles, repoConfig, scriptEnv } from './workspaces';

const BASE_WORKTREE_DIR = '.base';
const SETUP_RECORD = 'setup-done.json';
const REPO_REMOVED = 'This repository was removed.';
const NO_COMMITS = 'The main branch has no commits yet.';
const STATUS_CODE_CHARS = 3;
const NO_HOOKS = ['-c', 'core.hooksPath=/dev/null'];

export interface BaseWorktree {
  reset(): Promise<void>;
  copyIn(files: FileChange[]): Promise<void>;
  run(command: string): Promise<CommandOutcome>;
}

interface SetupRecord {
  commit: string;
  setup: string;
  untracked: string[];
  localFiles: string[];
}

export function baseWorktreePath(workspacesRoot: string, repo: Repo): string {
  return path.join(
    workspacesRoot,
    slugify(repo.name) || repo.id,
    `${BASE_WORKTREE_DIR}-${repo.id}`,
  );
}

const lastUse = new Map<string, Promise<unknown>>();
const removed = new Set<string>();

async function inTurn<T>(
  worktree: string,
  signal: AbortSignal,
  use: () => Promise<T>,
): Promise<T> {
  signal.throwIfAborted();
  const previous = lastUse.get(worktree) ?? Promise.resolve();
  const aborted = new Promise<void>((resolve) =>
    signal.addEventListener('abort', () => resolve(), { once: true }),
  );
  const next = Promise.race([previous, aborted]).then(use);
  lastUse.set(worktree, Promise.allSettled([previous, next]));
  return next;
}

async function checkOut(
  git: Git,
  repo: Repo,
  worktree: string,
  commit: string,
) {
  // A hook can create things for every new worktree, such as a remote machine.
  const withoutHooks: Git = {
    ...git,
    run: (cwd, args) => git.run(cwd, [...NO_HOOKS, ...args]),
  };
  const isWorktree =
    existsSync(worktree) &&
    (await git.tryRun(worktree, ['rev-parse', '--git-dir'])) !== null;
  if (isWorktree) return checkoutDetached(withoutHooks, worktree, commit);
  await rm(worktree, { recursive: true, force: true });
  await removeWorktree(git, repo.path, worktree);
  return addDetachedWorktree(withoutHooks, repo.path, worktree, commit);
}

async function untrackedPaths(git: Git, worktree: string): Promise<string[]> {
  const status = ['status', '--porcelain', '--ignored', '-z'];
  const output = await git.run(worktree, status);
  return output
    .split('\0')
    .filter((entry) => entry.startsWith('??') || entry.startsWith('!!'))
    .map((entry) => entry.slice(STATUS_CODE_CHARS));
}

async function removeUntracked(git: Git, worktree: string, except: string[]) {
  const kept = new Set([...except, `${CONTEXT_DIR}/`]);
  for (const entry of await untrackedPaths(git, worktree))
    if (!kept.has(entry))
      await rm(path.join(worktree, entry), { recursive: true, force: true });
}

async function removeOldTests(git: Git, worktree: string, newest: string) {
  const tracked = await git.run(worktree, ['ls-files', '-z']);
  for (const file of tracked.split('\0').filter(isTestFile))
    if (!existsSync(path.join(newest, file)))
      await rm(path.join(worktree, file), { force: true });
}

function basePort(ctx: Context, repo: Repo): number {
  if (repo.baseWorktreePort) return repo.baseWorktreePort;
  const used = ctx.store.state.repos.map(
    ({ baseWorktreePort }) => baseWorktreePort ?? FIRST_PORT,
  );
  repo.baseWorktreePort = Math.min(FIRST_PORT, ...used) - PORTS_PER_WORKSPACE;
  ctx.store.save();
  return repo.baseWorktreePort;
}

function baseWorkspace(ctx: Context, repo: Repo, from: Workspace): Workspace {
  const { workspacesRoot } = ctx.store.state.settings;
  const worktree = baseWorktreePath(workspacesRoot, repo);
  const name = `${path.basename(path.dirname(worktree))}-base`;
  return { ...from, name, port: basePort(ctx, repo), path: worktree };
}

async function baseEnv(
  ctx: Context,
  repo: Repo,
  base: Workspace,
  signal?: AbortSignal,
): Promise<NodeJS.ProcessEnv> {
  const env = await scriptEnv(ctx, repo, base, signal);
  return { ...env, KOREV_WORKSPACE_ID: `${repo.id}-base` };
}

function recordFile(worktree: string): string {
  return path.join(worktree, CONTEXT_DIR, SETUP_RECORD);
}

async function readRecord(worktree: string): Promise<SetupRecord | null> {
  try {
    return JSON.parse(await readFile(recordFile(worktree), 'utf8'));
  } catch {
    return null;
  }
}

async function setUp(
  ctx: Context,
  repo: Repo,
  base: Workspace,
  commit: string,
  signal: AbortSignal,
  run: BaseWorktree['run'],
): Promise<string[]> {
  const { setup } = await repoConfig(ctx, repo);
  const done = await readRecord(base.path);
  if (done?.commit === commit && done.setup === setup) return done.untracked;
  if (setup.trim()) {
    const owner = { workspaceId: base.id, name: 'Setup', signal };
    const approved = await requireApproved(ctx, repo, setup, owner);
    if (!approved.ok) throw new Error(approved.message);
  }
  await rm(recordFile(base.path), { force: true });
  await removeUntracked(ctx.git, base.path, done?.untracked ?? []);
  // ponytail: a local file such as .env that changes later is copied again only
  // for the next base commit. Compare the files if that gives wrong results.
  for (const file of done?.localFiles ?? [])
    await rm(path.join(base.path, file), { force: true });
  const localFiles = await copyLocalFiles(ctx, repo, base);
  if (setup.trim()) {
    const { passed, output } = await run(setup);
    if (!passed) throw new Error(`The setup command failed.\n${output}`);
  }
  const untracked = await untrackedPaths(ctx.git, base.path);
  await checkOut(ctx.git, repo, base.path, commit);
  const record: SetupRecord = { commit, setup, untracked, localFiles };
  await writeFile(recordFile(base.path), JSON.stringify(record));
  return untracked;
}

export function withBaseWorktree<T>(
  ctx: Context,
  workspace: Workspace,
  commit: string,
  signal: AbortSignal,
  use: (base: BaseWorktree) => Promise<T>,
): Promise<T> {
  const repo = ctx.repo(workspace.repoId);
  const base = baseWorkspace(ctx, repo, workspace);
  return inTurn(base.path, signal, async () => {
    signal.throwIfAborted();
    if (removed.has(base.path)) throw new Error(REPO_REMOVED);
    await checkOut(ctx.git, repo, base.path, commit);
    const env = await baseEnv(ctx, repo, base, signal);
    const run = async (command: string) => {
      signal.throwIfAborted();
      const outcome = await runCheckCommand(ctx, base.path, command, {
        env,
        signal,
      });
      signal.throwIfAborted();
      return outcome;
    };
    const untracked = await setUp(ctx, repo, base, commit, signal, run);
    const reset = async () => {
      await checkOut(ctx.git, repo, base.path, commit);
      await removeUntracked(ctx.git, base.path, untracked);
    };
    await reset();
    return use({
      reset,
      run,
      async copyIn(files) {
        await removeOldTests(ctx.git, base.path, workspace.path);
        for (const { path: file } of files) {
          const target = path.join(base.path, file);
          await mkdir(path.dirname(target), { recursive: true });
          await cp(path.join(workspace.path, file), target);
        }
      },
    });
  });
}

async function undoSetup(ctx: Context, repo: Repo, base: Workspace) {
  const { archive } = await repoConfig(ctx, repo);
  if (!archive.trim() || !(await readRecord(base.path))?.setup.trim()) return;
  const approved = await requireApproved(ctx, repo, archive, {
    name: 'Archive',
  });
  if (!approved.ok) return;
  const env = await baseEnv(ctx, repo, base);
  await runCheckCommand(ctx, base.path, archive, { env });
}

function withoutMission(repo: Repo): Workspace {
  return { repoId: repo.id, baseBranch: repo.defaultBranch } as Workspace;
}

export async function tryOnMainBranch(
  ctx: Context,
  repo: Repo,
  command: string,
  signal: AbortSignal,
): Promise<CommandOutcome> {
  if (await isEmptyRepo(ctx.git, repo.path)) throw new Error(NO_COMMITS);
  const from = await startPoint(ctx.git, repo.path, repo.defaultBranch);
  const commit = (await ctx.git.run(repo.path, ['rev-parse', from])).trim();
  return withBaseWorktree(ctx, withoutMission(repo), commit, signal, (base) =>
    base.run(command),
  );
}

export async function removeBaseWorktree(ctx: Context, repo: Repo) {
  const base = baseWorkspace(ctx, repo, withoutMission(repo));
  await inTurn(base.path, new AbortController().signal, async () => {
    if (existsSync(base.path)) {
      await undoSetup(ctx, repo, base).catch((error) =>
        console.warn(`[checks] ${repo.name}: ${error}`),
      );
      await removeWorktree(ctx.git, repo.path, base.path);
    }
    removed.add(base.path);
  });
}
