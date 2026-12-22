import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { CheckRun, CheckRunState, Workspace } from '../shared/model';
import type { TeamCheck } from '../shared/teams';
import { requireApproved } from './command-approval';
import { errorMessage, type Context } from './context';
import { DEFAULT_SHELL } from './login-path';
import { scriptEnv } from './workspaces';

const CHECK_TIMEOUT_MS = 20 * 60_000;
const SAVED_OUTPUT_CHARS = 200_000;
const OUTPUT_DIR = 'check-output';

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
  cancel(workspaceId: string): void;
  cancelAll(): void;
  output(workspaceId: string, runId: string): Promise<string | null>;
  forget(workspaceId: string): Promise<void>;
}

interface CommandOutcome {
  passed: boolean;
  output: string;
}

function untilAborted<T>(
  task: Promise<T>,
  signal: AbortSignal,
): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const giveUp = () => resolve(null);
    if (signal.aborted) giveUp();
    signal.addEventListener('abort', giveUp, { once: true });
    task
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', giveUp));
  });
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

  async function firstRefusal(workspace: Workspace, checks: TeamCheck[]) {
    const repo = ctx.repo(workspace.repoId);
    for (const { run } of checks) {
      const approved = await requireApproved(ctx, repo, run);
      if (!approved.ok) return approved.message;
    }
    return null;
  }

  async function runCommand(
    workspace: Workspace,
    command: string,
    env: NodeJS.ProcessEnv,
    signal: AbortSignal,
  ): Promise<CommandOutcome> {
    try {
      const result = await ctx.deps.run(
        ctx.deps.shell || DEFAULT_SHELL,
        ['-lc', command],
        {
          cwd: workspace.path,
          env,
          timeoutMs: CHECK_TIMEOUT_MS,
          signal,
          ownProcessGroup: true,
        },
      );
      return {
        passed: result.exitCode === 0,
        output: `${result.stdout}\n${result.stderr}`.trim(),
      };
    } catch (error) {
      return { passed: false, output: errorMessage(error) };
    }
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
    const refused = await untilAborted(firstRefusal(workspace, checks), signal);
    if (signal.aborted) return { kind: 'cancelled' };
    if (refused !== null) return { kind: 'blocked', message: refused };
    const env = await untilAborted(
      scriptEnv(ctx, ctx.repo(workspace.repoId), workspace),
      signal,
    );
    const commit = await headCommit(workspace);
    if (signal.aborted || !env) return { kind: 'cancelled' };
    await dropRunsOf(workspace, checks);
    const failures: FailedCheck[] = [];
    for (const check of checks) {
      if (signal.aborted) return { kind: 'cancelled' };
      const started = startRun(workspace, check, commit);
      const { passed, output } = await runCommand(
        workspace,
        check.run,
        env,
        signal,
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

  return {
    async run(workspace, checks) {
      if (!checks.length) return { kind: 'passed' };
      active.get(workspace.id)?.abort();
      const controller = new AbortController();
      active.set(workspace.id, controller);
      try {
        const result = await runAll(workspace, checks, controller.signal);
        return controller.signal.aborted ? { kind: 'cancelled' } : result;
      } catch (error) {
        if (controller.signal.aborted) return { kind: 'cancelled' };
        return { kind: 'blocked', message: errorMessage(error) };
      } finally {
        if (active.get(workspace.id) === controller)
          active.delete(workspace.id);
      }
    },
    cancel(workspaceId) {
      active.get(workspaceId)?.abort();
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
