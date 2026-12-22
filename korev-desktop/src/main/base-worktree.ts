import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { FileChange, Repo, Workspace } from '../shared/model';
import { requireApproved } from './command-approval';
import type { Context } from './context';
import {
  addDetachedWorktree,
  checkoutDetached,
  cleanWorktree,
  CONTEXT_DIR,
  removeWorktree,
  slugify,
  type Git,
} from './git';
import { copyLocalFiles, repoConfig, scriptEnv } from './workspaces';

const BASE_WORKTREE_DIR = '.base';
const SETUP_MARKER = 'setup-done';
const NO_HOOKS = ['-c', 'core.hooksPath=/dev/null'];

export interface CommandOutcome {
  passed: boolean;
  output: string;
}

export type RunCommand = (
  workspace: Workspace,
  command: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
) => Promise<CommandOutcome>;

export interface BaseWorktree {
  reset(): Promise<void>;
  copyIn(files: FileChange[]): Promise<void>;
  run(command: string): Promise<CommandOutcome>;
}

export function baseWorktreePath(workspacesRoot: string, repo: Repo): string {
  return path.join(
    workspacesRoot,
    slugify(repo.name) || repo.id,
    BASE_WORKTREE_DIR,
  );
}

const lastUse = new Map<string, Promise<unknown>>();

function inTurn<T>(
  worktree: string,
  signal: AbortSignal,
  use: () => Promise<T>,
): Promise<T> {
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
  if (existsSync(worktree))
    return checkoutDetached(withoutHooks, worktree, commit);
  await removeWorktree(git, repo.path, worktree);
  return addDetachedWorktree(withoutHooks, repo.path, worktree, commit);
}

async function runSetup(
  ctx: Context,
  repo: Repo,
  base: Workspace,
  commit: string,
  signal: AbortSignal,
  run: (command: string) => Promise<CommandOutcome>,
) {
  const { setup } = await repoConfig(ctx, repo);
  if (!setup.trim()) return;
  const marker = path.join(base.path, CONTEXT_DIR, SETUP_MARKER);
  const wanted = `${commit}\n${setup}`;
  if ((await readFile(marker, 'utf8').catch(() => null)) === wanted) return;
  const owner = { workspaceId: base.id, name: 'Setup', signal };
  const approved = await requireApproved(ctx, repo, setup, owner);
  if (!approved.ok) throw new Error(approved.message);
  const { passed, output } = await run(setup);
  if (!passed) throw new Error(`The setup command failed.\n${output}`);
  await writeFile(marker, wanted);
}

export function withBaseWorktree<T>(
  ctx: Context,
  workspace: Workspace,
  commit: string,
  signal: AbortSignal,
  runCommand: RunCommand,
  use: (base: BaseWorktree) => Promise<T>,
): Promise<T> {
  const repo = ctx.repo(workspace.repoId);
  const { workspacesRoot } = ctx.store.state.settings;
  const worktree = baseWorktreePath(workspacesRoot, repo);
  const name = `${path.basename(path.dirname(worktree))}-base`;
  const base = { ...workspace, name, path: worktree };

  async function reset() {
    signal.throwIfAborted();
    await checkOut(ctx.git, repo, worktree, commit);
    await cleanWorktree(ctx.git, worktree);
  }

  return inTurn(worktree, signal, async () => {
    await reset();
    await copyLocalFiles(ctx, repo, base);
    const env = {
      ...(await scriptEnv(ctx, repo, base, signal)),
      KOREV_WORKSPACE_ID: `${repo.id}-base`,
    };
    const run = async (command: string) => {
      signal.throwIfAborted();
      const outcome = await runCommand(base, command, env, signal);
      signal.throwIfAborted();
      return outcome;
    };
    await runSetup(ctx, repo, base, commit, signal, run);
    return use({
      reset,
      run,
      async copyIn(files) {
        for (const { path: file } of files) {
          const target = path.join(worktree, file);
          await mkdir(path.dirname(target), { recursive: true });
          await cp(path.join(workspace.path, file), target);
        }
      },
    });
  });
}
