import { isTestFile } from '../shared/bug-fix';
import type { FileChange, Workspace } from '../shared/model';
import { withBaseWorktree } from './base-worktree';
import type { Context } from './context';
import { changedFiles, mergeBase } from './git';

const FAILS_ON_BASE =
  'The tests also fail on the base branch, without the new test. So Korev cannot say if the new test finds this bug.';
const NOT_FINISHED = 'The tests did not finish without the fix.';

export type TestWithoutFix =
  | { kind: 'fails' }
  | { kind: 'passes' }
  | { kind: 'unknown'; reason: string };

export async function newTestsOfFix(
  ctx: Context,
  { path, baseBranch }: Workspace,
): Promise<FileChange[]> {
  const files = await changedFiles(ctx.git, path, baseBranch);
  if (files.every((file) => isTestFile(file.path))) return [];
  return files.filter((file) => isTestFile(file.path) && file.status !== 'D');
}

async function baseCommit(
  { git }: Context,
  { path, baseBranch }: Workspace,
): Promise<string> {
  const base = await mergeBase(git, path, baseBranch);
  return (await git.run(path, ['rev-parse', base])).trim();
}

function unknown(...reason: string[]): TestWithoutFix {
  return { kind: 'unknown', reason: reason.join('\n\n') };
}

export async function testWithoutFix(
  ctx: Context,
  workspace: Workspace,
  tests: FileChange[],
  commands: string[],
  signal: AbortSignal,
): Promise<TestWithoutFix> {
  const commit = await baseCommit(ctx, workspace);
  return withBaseWorktree(ctx, workspace, commit, signal, async (base) => {
    await base.copyIn(tests);
    const failing: string[] = [];
    for (const command of commands) {
      const { passed, finished, output } = await base.run(command);
      if (!finished) return unknown(NOT_FINISHED, output);
      if (!passed) failing.push(command);
    }
    if (!failing.length) return { kind: 'passes' };

    await base.reset();
    const outputs: string[] = [];
    for (const command of failing) {
      const { passed, output } = await base.run(command);
      if (passed) return { kind: 'fails' };
      outputs.push(output);
    }
    return unknown(FAILS_ON_BASE, ...outputs);
  });
}
