import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Repo } from '../shared/model';
import {
  addDetachedWorktree,
  checkoutDetached,
  slugify,
  startPoint,
  type Git,
} from './git';

const ASK_WORKTREE_DIR = '.ask';
const AUTOMATIONS_DIR = '.automations';

export function askWorktreePath(workspacesRoot: string, repo: Repo): string {
  return path.join(
    workspacesRoot,
    slugify(repo.name) || repo.id,
    ASK_WORKTREE_DIR,
  );
}

export function askScratchPath(workspacesRoot: string): string {
  return path.join(workspacesRoot, ASK_WORKTREE_DIR);
}

export function automationScratchPath(
  workspacesRoot: string,
  automationId: string,
): string {
  return path.join(workspacesRoot, AUTOMATIONS_DIR, automationId);
}

const preparing = new Map<string, Promise<string>>();

async function refreshAskWorktree(
  git: Git,
  repo: Repo,
  worktree: string,
  inUse: boolean,
): Promise<string> {
  const exists = existsSync(worktree);
  if (exists && inUse) return worktree;
  const from = await startPoint(git, repo.path, repo.defaultBranch);
  if (exists) await checkoutDetached(git, worktree, from);
  else await addDetachedWorktree(git, repo.path, worktree, from);
  return worktree;
}

export function prepareAskWorktree(
  git: Git,
  workspacesRoot: string,
  repo: Repo,
  inUse: boolean,
): Promise<string> {
  const worktree = askWorktreePath(workspacesRoot, repo);
  const pending = preparing.get(worktree);
  if (pending) return pending;
  const prepared = refreshAskWorktree(git, repo, worktree, inUse).finally(() =>
    preparing.delete(worktree),
  );
  preparing.set(worktree, prepared);
  return prepared;
}
