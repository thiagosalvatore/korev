import { isTestFile } from '../shared/bug-fix';
import type { FileChange, Workspace } from '../shared/model';
import { withBaseWorktree, type RunCommand } from './base-worktree';
import type { Context } from './context';
import { changedFiles, mergeBase } from './git';

const FAILS_ON_BASE =
  'The tests also fail on the base branch, without the new test. So Korev cannot say if the new test finds this bug.';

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

export async function testWithoutFix(
  ctx: Context,
  workspace: Workspace,
  tests: FileChange[],
  commands: string[],
  signal: AbortSignal,
  runCommand: RunCommand,
): Promise<TestWithoutFix> {
  const commit = await mergeBase(ctx.git, workspace.path, workspace.baseBranch);
  return withBaseWorktree(
    ctx,
    workspace,
    commit,
    signal,
    runCommand,
    async (base) => {
      await base.copyIn(tests);
      const failing: string[] = [];
      for (const command of commands)
        if (!(await base.run(command)).passed) failing.push(command);
      if (!failing.length) return { kind: 'passes' };

      await base.reset();
      const outputs: string[] = [];
      for (const command of failing) {
        const { passed, output } = await base.run(command);
        if (passed) return { kind: 'fails' };
        outputs.push(output);
      }
      const reason = [FAILS_ON_BASE, ...outputs].join('\n\n');
      return { kind: 'unknown', reason };
    },
  );
}
