import { mkdir, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import type { Repo } from '../shared/model';
import { askWorktreePath, prepareAskWorktree } from './ask-worktrees';
import type { Git } from './git';

function recordingGit(calls: string[][]): Git {
  const run = async (_cwd: string, args: string[]) => {
    calls.push(args);
    await new Promise((resolve) => setTimeout(resolve, 10));
    return '';
  };
  return { run, tryRun: run, stdout: run };
}

it('checks out the Ask worktree once when two Ask chats start on the same repository at once', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'korev-ask-'));
  const repo = {
    id: 'repo',
    name: 'web',
    path: '/repos/web',
    defaultBranch: 'main',
  } as Repo;
  await mkdir(askWorktreePath(root, repo), { recursive: true });
  const calls: string[][] = [];
  const git = recordingGit(calls);

  const prepared = await Promise.all([
    prepareAskWorktree(git, root, repo, false),
    prepareAskWorktree(git, root, repo, false),
  ]);

  expect(prepared).toEqual([
    askWorktreePath(root, repo),
    askWorktreePath(root, repo),
  ]);
  expect(calls.filter(([command]) => command === 'checkout')).toHaveLength(1);
});
