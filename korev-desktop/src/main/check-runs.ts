import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  CheckRun,
  CheckRunState,
  Repo,
  RepoCheck,
  TriedCheck,
  Workspace,
} from '../shared/model';
import type { TeamCheck } from '../shared/teams';
import {
  FAILS_WITHOUT_FIX,
  PASSES_WITHOUT_FIX,
  testChecks,
} from '../shared/bug-fix';
import { tryOnMainBranch } from './base-worktree';
import { runCheckCommand } from './check-command';
import { requireApproved } from './command-approval';
import { errorMessage, type Context } from './context';
import {
  newTestsOfFix,
  testWithoutFix,
  type TestWithoutFix,
} from './without-fix';
import { scriptEnv } from './workspaces';

const SAVED_OUTPUT_CHARS = 200_000;
const OUTPUT_DIR = 'check-output';
const STOPPED_FOR_A_MISSION =
  'Korev stopped this command, because the check of a mission needed the main branch. Try it again later.';

export interface FailedCheck {
  command: string;
  output: string;
}

export type ChecksResult =
  | { kind: 'passed' }
  | { kind: 'failed'; failures: FailedCheck[] }
  | { kind: 'blocked'; message: string }
  | { kind: 'cancelled' };

export interface CheckRuns {
  run(workspace: Workspace, checks: TeamCheck[]): Promise<ChecksResult>;
  runWithoutFix(workspace: Workspace, checks: TeamCheck[]): Promise<void>;
  tryOut(repo: Repo, check: RepoCheck): Promise<TriedCheck | null>;
  cancel(owner: string): void;
  cancelAll(): void;
  output(workspaceId: string, runId: string): Promise<string | null>;
  forget(workspaceId: string): Promise<void>;
}

function notFinished(output: string): TriedCheck {
  return { state: 'not-finished', output: output.slice(-SAVED_OUTPUT_CHARS) };
}

function stoppedTry(signal: AbortSignal): TriedCheck | null {
  return signal.reason === STOPPED_FOR_A_MISSION
    ? notFinished(STOPPED_FOR_A_MISSION)
    : null;
}

export function createCheckRuns(ctx: Context): CheckRuns {
  const active = new Map<string, AbortController>();

  function save() {
    ctx.store.save();
    ctx.emitState();
  }

  function outputDir(workspaceId: string): string {
    return path.join(ctx.deps.userDataPath, OUTPUT_DIR, workspaceId);
  }

  function outputFile(workspaceId: string, runId: string): string {
    return path.join(outputDir(workspaceId), `${runId}.txt`);
  }

  async function firstRefusal(
    workspace: Workspace,
    checks: TeamCheck[],
    signal: AbortSignal,
  ) {
    const repo = ctx.repo(workspace.repoId);
    const workspaceId = workspace.id;
    for (const { name, run } of checks) {
      const owner = { workspaceId, name, signal };
      const approved = await requireApproved(ctx, repo, run, owner);
      if (!approved.ok) return approved.message;
    }
    return null;
  }

  async function headCommit(workspace: Workspace): Promise<string | null> {
    const head = await ctx.git.tryRun(workspace.path, ['rev-parse', 'HEAD']);
    return head?.trim() || null;
  }

  async function dropRunsOf(workspace: Workspace, checks: TeamCheck[]) {
    const times = new Set(checks.map((check) => check.when));
    const isReplaced = (run: CheckRun) =>
      times.has('each-task') || times.has(run.when);
    const runs = workspace.checkRuns ?? [];
    workspace.checkRuns = runs.filter((run) => !isReplaced(run));
    await Promise.all(
      runs
        .filter(isReplaced)
        .map((run) => rm(outputFile(workspace.id, run.id), { force: true })),
    );
  }

  function startRun(
    workspace: Workspace,
    { name, run, when }: TeamCheck,
    commit: string | null,
  ): CheckRun {
    const started: CheckRun = {
      id: ctx.deps.newId(),
      name,
      command: run,
      when,
      state: 'running',
      commit,
      startedAt: ctx.deps.now().toISOString(),
      finishedAt: null,
    };
    workspace.checkRuns = [...(workspace.checkRuns ?? []), started];
    save();
    return started;
  }

  function endRun(run: CheckRun, state: CheckRunState) {
    run.state = state;
    run.finishedAt = ctx.deps.now().toISOString();
    save();
  }

  async function saveOutput(workspaceId: string, runId: string, text: string) {
    await mkdir(outputDir(workspaceId), { recursive: true });
    await writeFile(
      outputFile(workspaceId, runId),
      text.slice(-SAVED_OUTPUT_CHARS),
    );
  }

  async function runAll(
    workspace: Workspace,
    checks: TeamCheck[],
    signal: AbortSignal,
  ): Promise<ChecksResult> {
    const refused = await firstRefusal(workspace, checks, signal);
    if (signal.aborted) return { kind: 'cancelled' };
    if (refused !== null) return { kind: 'blocked', message: refused };
    const repo = ctx.repo(workspace.repoId);
    const env = await scriptEnv(ctx, repo, workspace, signal);
    const commit = await headCommit(workspace);
    if (signal.aborted) return { kind: 'cancelled' };
    await dropRunsOf(workspace, checks);
    const failures: FailedCheck[] = [];
    for (const check of checks) {
      if (signal.aborted) return { kind: 'cancelled' };
      const started = startRun(workspace, check, commit);
      const { passed, output } = await runCheckCommand(
        ctx,
        workspace.path,
        check.run,
        { env, signal },
      );
      if (signal.aborted) {
        endRun(started, 'cancelled');
        return { kind: 'cancelled' };
      }
      await saveOutput(workspace.id, started.id, output).catch(() => undefined);
      endRun(started, passed ? 'passed' : 'failed');
      if (!passed) failures.push({ command: check.run, output });
    }
    return failures.length ? { kind: 'failed', failures } : { kind: 'passed' };
  }

  async function saveTestWithoutFix(
    workspace: Workspace,
    run: CheckRun,
    result: TestWithoutFix,
  ) {
    switch (result.kind) {
      case 'fails':
        return endRun(run, 'passed');
      case 'passes':
        run.name = PASSES_WITHOUT_FIX;
        return endRun(run, 'warned');
      case 'unknown':
        await saveOutput(workspace.id, run.id, result.reason).catch(
          () => undefined,
        );
        return endRun(run, 'cancelled');
    }
  }

  async function runWithoutFix(
    workspace: Workspace,
    checks: TeamCheck[],
    signal: AbortSignal,
  ) {
    const tests = await newTestsOfFix(ctx, workspace);
    if (!tests.length || signal.aborted) return;
    active.get(workspace.repoId)?.abort(STOPPED_FOR_A_MISSION);
    const commands = checks.map((check) => check.run);
    const started = startRun(
      workspace,
      {
        name: FAILS_WITHOUT_FIX,
        run: commands.join(' && '),
        when: 'each-task',
      },
      await headCommit(workspace),
    );
    const result = await testWithoutFix(
      ctx,
      workspace,
      tests,
      commands,
      signal,
    ).catch(
      (error): TestWithoutFix => ({
        kind: 'unknown',
        reason: errorMessage(error),
      }),
    );
    if (signal.aborted) return endRun(started, 'cancelled');
    await saveTestWithoutFix(workspace, started, result);
  }

  async function tryCheck(
    repo: Repo,
    { name, run }: RepoCheck,
    signal: AbortSignal,
  ): Promise<TriedCheck | null> {
    const approved = await requireApproved(ctx, repo, run, { name, signal });
    if (signal.aborted) return stoppedTry(signal);
    if (!approved.ok) return notFinished(approved.message);
    try {
      const outcome = await tryOnMainBranch(ctx, repo, run, signal);
      if (!outcome.finished) return notFinished(outcome.output);
      const output = outcome.output.slice(-SAVED_OUTPUT_CHARS);
      return { state: outcome.passed ? 'passed' : 'failed', output };
    } catch (error) {
      return signal.aborted
        ? stoppedTry(signal)
        : notFinished(errorMessage(error));
    }
  }

  async function alone<T>(
    workspaceId: string,
    task: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    active.get(workspaceId)?.abort();
    const controller = new AbortController();
    active.set(workspaceId, controller);
    try {
      return await task(controller.signal);
    } finally {
      if (active.get(workspaceId) === controller) active.delete(workspaceId);
    }
  }

  return {
    async run(workspace, checks) {
      if (!checks.length) return { kind: 'passed' };
      return alone(workspace.id, async (signal) => {
        const result = await runAll(workspace, checks, signal).catch(
          (error): ChecksResult => ({
            kind: 'blocked',
            message: errorMessage(error),
          }),
        );
        return signal.aborted ? { kind: 'cancelled' } : result;
      });
    },
    async runWithoutFix(workspace, checks) {
      const commands = testChecks(checks);
      if (!commands.length) return;
      await alone(workspace.id, (signal) =>
        runWithoutFix(workspace, commands, signal),
      ).catch((error) =>
        console.warn(`[checks] ${workspace.id}: ${errorMessage(error)}`),
      );
    },
    tryOut: (repo, check) =>
      alone(repo.id, (signal) => tryCheck(repo, check, signal)),
    cancel(owner) {
      active.get(owner)?.abort();
    },
    cancelAll() {
      for (const controller of active.values()) controller.abort();
    },
    async output(workspaceId, runId) {
      const runs = ctx.workspace(workspaceId).checkRuns ?? [];
      if (!runs.some((run) => run.id === runId)) return null;
      return readFile(outputFile(workspaceId, runId), 'utf8').catch(() => null);
    },
    forget: (workspaceId) =>
      rm(outputDir(workspaceId), { recursive: true, force: true }),
  };
}
