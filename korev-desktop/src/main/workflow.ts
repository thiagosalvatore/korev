import {
  MAX_GOAL_TURNS,
  MAX_REVIEW_ROUNDS,
  runIsActive,
  taskIsFinished,
  setKeepsPrReady,
  type ChatSession,
  type CheckRun,
  type OrchestrationTask,
  type PrStatus,
  type RepoConfig,
  type Result,
  type WorkflowChat,
  type WorkflowReasonCode,
  type WorkflowStage,
  type PauseReason,
  type WorkflowState,
  type Workspace,
} from '../shared/model';
import { missionPause, missionTeam } from '../shared/missions';
import {
  allSteps,
  loopSteps,
  type TeamAgent,
  type TeamCheckTime,
  type TeamSteps,
} from '../shared/teams';
import {
  loadingPrUrls,
  reasonNeedsYou,
  workflowChatToOpen,
  workflowReasonLabel,
} from '../shared/workspaces';
import type { ChecksResult, CheckRuns, FailedCheck } from './check-runs';
import type { TurnOutcome } from './chats';
import type { Context } from './context';
import { PAUSED_MESSAGE } from './mission-pause';
import {
  blockingFindingCount,
  createDraftPrPrompt,
  createPrPrompt,
  fixCheckPrompt,
  fixFindingsPrompt,
  GOAL_CONTINUE_PROMPT,
  goalDone,
  LOOP_RECHECK_PROMPT,
  LOOP_REVIEW_PROMPT,
  withBlockingCount,
} from './pull-requests';
import { withPrompt } from './repo-config';
import type { Attention } from './voice-commands';

export const AGENT_REVIEW_TITLE = 'Agent review';
const BUILDER_BUSY = 'the builder chat was busy';
const YOU_SENT = 'you sent a message';
const CHECKS_PASSED = 'The checks passed';
const AGENT_SENT = 'another agent sent a message';
const AGENT_WORKS = 'The agent is still working';
const SETTING_OFF = 'setting turned off';
const BUILDER_CHAT_CLOSED = 'builder chat closed';
const WORKED_ON_PR = 'Finished its work on the pull request';
const REVIEW_CHAT_CLOSED = 'review chat closed';
const WORKSPACE_STOPPED = 'its agents were stopped';
const YOU_PAUSED = 'you paused it';
const TURN_STOPPED = 'You stopped the worker before its checks ran.';
const YOU_STOPPED = 'you stopped the turn';
const RESUME_AFTER_RESET_MS = 60_000;
const RESUME_PROMPT =
  'Your usage limit has reset. Continue where you left off.';
const BUILDER_STAGES: ReadonlySet<WorkflowStage> = new Set([
  'continuing',
  'fixing',
  'opening-pr',
]);
const DEFAULT_ACCOUNT = 'default account';
const SUCCESS_REASONS: ReadonlySet<WorkflowReasonCode> = new Set([
  'clean',
  'pr-opened',
]);

const NEW_LOOP: Partial<WorkflowState> = {
  round: 0,
  checkFixes: 0,
  reason: null,
  unchecked: false,
  opens: undefined,
};

const CHECK_PROBLEMS: ReadonlySet<WorkflowReasonCode> = new Set([
  'check-failed',
  'check-blocked',
]);

export type PrHead = Pick<PrStatus, 'number' | 'headRefName' | 'headRefOid'>;

export interface WorkflowHost {
  config(workspace: Workspace): Promise<RepoConfig>;
  isRunning(sessionId: string): boolean;
  hasQueued(sessionId: string): Promise<boolean>;
  addReviewChat(workspace: Workspace, reviewer: TeamAgent | null): ChatSession;
  send(sessionId: string, text: string): Promise<Result>;
  alert(
    workspace: Workspace,
    sessionId: string,
    body: string,
    attention: Attention,
  ): void;
  checks: Pick<CheckRuns, 'run' | 'runWithoutFix' | 'cancel' | 'output'>;
  fixesBug(workspace: Workspace): Promise<boolean>;
  hasChanges(workspace: Workspace): Promise<boolean>;
  whyOtherCode(workspace: Workspace, pr: PrHead): Promise<string | null>;
  taskChecked(workspace: Workspace, problem: string | null): Promise<void>;
}

export interface Workflow {
  turnFinished(session: ChatSession, outcome: TurnOutcome): void;
  isLoopTurn(sessionId: string): boolean;
  userSent(sessionId: string): void;
  agentSent(sessionId: string): void;
  checksTasks(workspaceId: string): Promise<boolean>;
  checkTask(workspaceId: string): void;
  stopLoop(workspaceId: string): void;
  wasInterrupted(workspaceId: string): boolean;
  chatClosed(sessionId: string): void;
  setPaused(workspaceId: string, paused: boolean): void;
  run(workspaceId: string): Promise<Result>;
  sendFailedChecks(workspaceId: string): Promise<Result>;
  createPr(workspaceId: string, sessionId: string): Promise<Result | null>;
  checkBeforeMerge(workspaceId: string, pr: PrHead): Promise<string | null>;
  interruptAll(): void;
  holdChecks(workspaceId: string): void;
  continueChecks(workspaceId: string): void;
  markSeen(workspaceIds: string[]): void;
}

function idleWorkflow(): WorkflowState {
  return {
    stage: 'idle',
    round: 0,
    builderSessionId: null,
    reviewSessionId: null,
    reason: null,
    paused: false,
    armed: false,
    checkFixes: 0,
  };
}

export function armWorkflow(
  workspace: Workspace,
  builderSessionId: string | null,
) {
  workspace.workflow = {
    ...(workspace.workflow ?? idleWorkflow()),
    builderSessionId,
    armed: true,
    goalTurns: 0,
  };
}

function goalMode(workspace: Workspace): boolean {
  return Boolean(workspace.unattended && workspace.goal);
}

function firstLine(text: string): string {
  return text.trim().split('\n')[0] ?? '';
}

function whyNotMerged(result: ChecksResult): string | null {
  switch (result.kind) {
    case 'passed':
      return null;
    case 'cancelled':
      return 'The checks before the merge were stopped';
    case 'blocked':
      return `The checks before the merge did not run: ${firstLine(result.message)}`;
    case 'failed': {
      const commands = result.failures.map(({ command }) => command);
      return `Not merged, because this failed: ${commands.join(', ')}`;
    }
  }
}

export function createWorkflow(ctx: Context, host: WorkflowHost): Workflow {
  const mergeChecks = new Set<string>();
  const latestChecks = new Map<string, symbol>();

  function teamOf(workspace: Workspace) {
    return missionTeam(ctx.store.state, workspace.id);
  }

  function pauseOf(workspace: Workspace) {
    return missionPause(ctx.store.state, workspace.id);
  }

  function stepsOf(workspace: Workspace, config: RepoConfig): TeamSteps | null {
    const steps = loopSteps(
      teamOf(workspace),
      config,
      Boolean(workspace.unattended),
    );
    if (!steps) return null;
    const checks = steps.checks.filter((check) => check.when === 'each-task');
    return { ...steps, checks };
  }

  function checksAt(
    workspace: Workspace,
    config: RepoConfig,
    times: TeamCheckTime[],
  ): TeamSteps {
    const steps = allSteps(
      teamOf(workspace),
      config,
      Boolean(workspace.unattended),
    );
    const checks = steps.checks.filter(({ when }) => times.includes(when));
    return { ...steps, checks };
  }

  function save() {
    ctx.store.save();
    ctx.emitState();
  }

  function log(workspace: Workspace, from: string, event: string) {
    console.info(
      `[workflow] ${workspace.id} ${from} --${event}--> ${workspace.workflow?.stage}`,
    );
  }

  function owner(sessionId: string): Workspace | null {
    return (
      ctx.store.state.workspaces.find((workspace) =>
        workspace.sessions.some((session) => session.id === sessionId),
      ) ?? null
    );
  }

  function hasChat(workspace: Workspace, sessionId: string | null) {
    return workspace.sessions.some((session) => session.id === sessionId);
  }

  function builderOf(workspace: Workspace): string | null {
    const recorded = workspace.workflow?.builderSessionId ?? null;
    if (hasChat(workspace, recorded)) return recorded;
    return workspace.sessions[0]?.id ?? null;
  }

  function hasOpenPr(workspace: Workspace): boolean {
    const runtime = ctx.runtime(workspace.id);
    return (
      runtime.prs.some((pr) => pr.state === 'OPEN') ||
      loadingPrUrls(workspace, runtime).length > 0
    );
  }

  // A mission that works alone keeps its place in the queue until it has a reason to end.
  function endsOnItsPr(workspace: Workspace, outcome: TurnOutcome): boolean {
    return (
      Boolean(workspace.unattended && !workspace.workflow?.reason) &&
      (outcome.prUrls.length > 0 || hasOpenPr(workspace))
    );
  }

  function tasksIn(workspace: Workspace): OrchestrationTask[] {
    return ctx.store.state.runs
      .flatMap((run) => run.tasks)
      .filter((task) => task.workspaceId === workspace.id);
  }

  function checkingTask(workspace: Workspace) {
    return tasksIn(workspace).find((task) => task.status === 'checking');
  }

  function inActiveRun(workspace: Workspace): boolean {
    const hasTeam = teamOf(workspace) !== null;
    const occupies = (task: OrchestrationTask) =>
      task.workspaceId === workspace.id && (!hasTeam || !taskIsFinished(task));
    return ctx.store.state.runs.some(
      (run) =>
        runIsActive(run) &&
        (run.coordinatorWorkspaceId === workspace.id ||
          run.tasks.some(occupies)),
    );
  }

  function isWatching(workspace: Workspace) {
    return (
      ctx.deps.isWindowFocused() &&
      ctx.focusedWorkspaceIds.includes(workspace.id)
    );
  }

  function reviewModelLabel(reviewer: TeamAgent | null): string {
    if (reviewer) return reviewer.model || reviewer.agent;
    const setting = ctx.store.state.settings.reviewModel;
    if (!setting) return ctx.store.state.settings.defaultAgent;
    return `${setting.model} (${setting.claudeAccount ?? DEFAULT_ACCOUNT})`;
  }

  function finish(
    workspace: Workspace,
    code: WorkflowReasonCode,
    detail?: string,
    chat?: WorkflowChat,
    fixes?: number,
  ) {
    const workflow = workspace.workflow!;
    const from = workflow.stage;
    workflow.stage = 'idle';
    workflow.armed = false;
    workflow.opens = undefined;
    workflow.reason = { code, detail, chat, fixes };
    const succeeded = SUCCESS_REASONS.has(code);
    const isTask = checkingTask(workspace) !== undefined;
    const isQuiet = isTask && succeeded;
    if (!isQuiet && !isWatching(workspace))
      ctx.runtime(workspace.id).unread = true;
    log(workspace, from, code);
    save();
    if (isTask)
      ctx.background(
        host.taskChecked(
          workspace,
          succeeded ? null : workflowReasonLabel(workflow.reason),
        ),
      );
    if (isQuiet) return;
    const opens = workflowChatToOpen(workflow) ?? builderOf(workspace);
    if (!opens) return;
    host.alert(
      workspace,
      opens,
      workflowReasonLabel(workflow.reason),
      succeeded ? { kind: 'finished' } : { kind: 'failed' },
    );
  }

  function stop(workspace: Workspace, detail: string) {
    const workflow = workspace.workflow!;
    const from = workflow.stage;
    if (from !== 'idle' && teamOf(workspace)) workflow.unchecked = true;
    workflow.stage = 'idle';
    workflow.armed = false;
    workflow.opens = undefined;
    workflow.reason = { code: 'stopped', detail };
    host.checks.cancel(workspace.id);
    log(workspace, from, `stopped: ${detail}`);
    save();
  }

  function giveUp(workspace: Workspace, detail: string) {
    stop(workspace, detail);
    if (checkingTask(workspace))
      ctx.background(
        host.taskChecked(
          workspace,
          workflowReasonLabel(workspace.workflow!.reason!),
        ),
      );
  }

  function whyNotAllowed(
    workspace: Workspace,
    config: RepoConfig,
  ): string | null {
    const workflow = workspace.workflow!;
    if (workspace.archivedAt) return 'workspace archived';
    if (workflow.opens) return hasOpenPr(workspace) ? 'PR opened' : null;
    if (workflow.round > 0 && !hasChat(workspace, workflow.reviewSessionId))
      return REVIEW_CHAT_CLOSED;
    if (hasOpenPr(workspace) && !teamOf(workspace)) return 'PR opened';
    if (!stepsOf(workspace, config)) return SETTING_OFF;
    return null;
  }

  function unchanged(workspace: Workspace, stage: string, round: number) {
    const workflow = workspace.workflow;
    return workflow?.stage === stage && workflow.round === round;
  }

  async function startLoop(
    workspace: Workspace,
    config: RepoConfig,
    reviewer: TeamAgent | null,
  ) {
    const workflow = workspace.workflow!;
    const from = workflow.stage;
    const review = hasChat(workspace, workflow.reviewSessionId)
      ? workflow.reviewSessionId!
      : host.addReviewChat(workspace, reviewer).id;
    Object.assign(workflow, {
      stage: 'reviewing',
      round: 1,
      reviewSessionId: review,
      reason: null,
    });
    log(workspace, from, 'review started');
    save();
    const prompt = withBlockingCount(
      withPrompt(LOOP_REVIEW_PROMPT, config.prompts.code_review),
    );
    const sent = await host.send(review, prompt);
    if (sent.ok || !unchanged(workspace, 'reviewing', 1)) return;
    console.warn(`[workflow] ${workspace.id} review start: ${sent.message}`);
    finish(
      workspace,
      'start-failed',
      `${reviewModelLabel(reviewer)}: ${firstLine(sent.message)}`,
    );
  }

  async function startIfReady(
    workspace: Workspace,
    session: ChatSession,
    outcome: TurnOutcome,
  ) {
    const workflow = workspace.workflow!;
    if (!workflow.armed || workflow.paused) return;
    if (outcome.stopped || outcome.error) {
      workflow.armed = false;
      save();
      return;
    }
    const goal = goalMode(workspace);
    if (goal && !goalDone(outcome.reply))
      return continueGoal(workspace, session.id);
    if (outcome.files === undefined) {
      workflow.reason = { code: 'skipped-no-checkpoint' };
      save();
      return;
    }
    const team = teamOf(workspace);
    const nothingToReview =
      !outcome.files.length && !goal && !workflow.unchecked;
    const endsHere =
      (nothingToReview || !team) && endsOnItsPr(workspace, outcome);
    if (nothingToReview && !endsHere) return;
    if (team && anyChatRuns(workspace, session.id)) return;
    if (session.planMode && !workspace.unattended) return;
    if (!team && !endsHere && (outcome.prUrls.length || hasOpenPr(workspace)))
      return;
    if (workspace.coordinatesLanes || inActiveRun(workspace)) return;
    if (endsHere) {
      if (await host.hasQueued(session.id)) return;
      if (workflow.stage !== 'idle' || anyChatRuns(workspace)) return;
      return finish(workspace, 'clean', WORKED_ON_PR);
    }
    const config = await host.config(workspace);
    if (!stepsOf(workspace, config)) return;
    if (await host.hasQueued(session.id)) return;
    if (workflow.stage !== 'idle' || host.isRunning(session.id)) return;
    workflow.armed = false;
    await begin(workspace, config);
  }

  async function continueGoal(workspace: Workspace, builder: string) {
    const workflow = workspace.workflow!;
    const turns = workflow.goalTurns ?? 0;
    if (turns >= MAX_GOAL_TURNS)
      return finish(workspace, 'goal-unfinished', `${turns} turns`);
    if (await host.hasQueued(builder)) return;
    if (host.isRunning(builder)) return;
    const from = workflow.stage;
    workflow.stage = 'continuing';
    workflow.goalTurns = turns + 1;
    log(workspace, from, 'goal not done');
    save();
    const sent = await host.send(builder, GOAL_CONTINUE_PROMPT);
    if (sent.ok || workflow.stage !== 'continuing') return;
    finish(workspace, 'send-failed', firstLine(sent.message), 'builder');
  }

  async function goalTurnEnded(
    workspace: Workspace,
    session: ChatSession,
    outcome: TurnOutcome,
  ) {
    if (outcome.stopped) return stop(workspace, YOU_STOPPED);
    if (outcome.error)
      return finish(workspace, 'goal-unfinished', firstLine(outcome.error));
    workspace.workflow!.stage = 'idle';
    await startIfReady(workspace, session, outcome);
  }

  async function checkTask(workspace: Workspace) {
    const task = checkingTask(workspace);
    if (!task) return;
    workspace.workflow ??= idleWorkflow();
    const { workflow } = workspace;
    workflow.builderSessionId = task.sessionId;
    const config = await host.config(workspace);
    const needsNothing =
      !stepsOf(workspace, config) || !(await host.hasChanges(workspace));
    if (await host.hasQueued(task.sessionId!)) return;
    const isWaiting = workflow.stage !== 'idle' || workflow.paused;
    if (isWaiting || task.status !== 'checking') return;
    if (workspace.archivedAt || anyChatRuns(workspace)) return;
    if (needsNothing) return host.taskChecked(workspace, null);
    await begin(workspace, config);
  }

  async function taskTurnEnded(
    workspace: Workspace,
    task: OrchestrationTask,
    sessionId: string,
    outcome: TurnOutcome,
  ) {
    if (ctx.runtime(workspace.id).status === 'archiving') return;
    const problem = outcome.stopped ? TURN_STOPPED : outcome.error;
    if (!problem || sessionId !== task.sessionId) return checkTask(workspace);
    if (await host.hasQueued(sessionId)) return;
    return host.taskChecked(workspace, firstLine(problem));
  }

  async function begin(workspace: Workspace, config: RepoConfig) {
    Object.assign(workspace.workflow!, NEW_LOOP);
    await handOff(workspace, config);
  }

  async function handOff(workspace: Workspace, config: RepoConfig) {
    if (workspace.workflow!.opens)
      return runChecks(
        workspace,
        config,
        checksAt(workspace, config, ['each-task', 'before-pr']),
      );
    const steps = stepsOf(workspace, config);
    if (!steps) return giveUp(workspace, SETTING_OFF);
    if (steps.checks.length) return runChecks(workspace, config, steps);
    return review(workspace, config, steps);
  }

  async function review(
    workspace: Workspace,
    config: RepoConfig,
    steps: TeamSteps,
  ): Promise<void> {
    if (!steps.review) return passed(workspace, CHECKS_PASSED);
    if (workspace.workflow!.round === 0)
      return startLoop(workspace, config, steps.reviewer);
    return recheck(workspace);
  }

  async function runChecks(
    workspace: Workspace,
    config: RepoConfig,
    steps: TeamSteps,
  ): Promise<void> {
    const workflow = workspace.workflow!;
    const { round } = workflow;
    const from = workflow.stage;
    workflow.stage = 'checking';
    log(workspace, from, 'checks started');
    save();
    if (pauseOf(workspace)) return;
    const checks = Symbol(workspace.id);
    latestChecks.set(workspace.id, checks);
    const isCurrent = () =>
      latestChecks.get(workspace.id) === checks &&
      unchanged(workspace, 'checking', round);
    const result = await host.checks.run(workspace, steps.checks);
    const needsProof =
      result.kind === 'passed' && (await isTeamBugFix(workspace));
    if (!isCurrent()) return;
    if (needsProof) await host.checks.runWithoutFix(workspace, steps.checks);
    if (!isCurrent()) return;
    return checksEnded(workspace, config, steps, result);
  }

  async function isTeamBugFix(workspace: Workspace): Promise<boolean> {
    return teamOf(workspace) !== null && host.fixesBug(workspace);
  }

  async function checksEnded(
    workspace: Workspace,
    config: RepoConfig,
    steps: TeamSteps,
    result: ChecksResult,
  ): Promise<void> {
    switch (result.kind) {
      case 'cancelled':
        return;
      case 'blocked':
        return finish(workspace, 'check-blocked', firstLine(result.message));
      case 'failed':
        return fixChecks(workspace, result.failures, steps.attempts);
      case 'passed':
        workspace.workflow!.checkFixes = 0;
        if (workspace.workflow!.opens) return openPr(workspace, config);
        return review(workspace, config, steps);
    }
  }

  async function fixChecks(
    workspace: Workspace,
    failures: FailedCheck[],
    attempts: number,
  ) {
    const workflow = workspace.workflow!;
    const { round } = workflow;
    const fixes = workflow.checkFixes ?? 0;
    if (fixes >= attempts) {
      const commands = failures.map(({ command }) => command).join(', ');
      return finish(workspace, 'check-failed', commands, undefined, attempts);
    }
    const builder = builderOf(workspace)!;
    if (host.isRunning(builder))
      return finish(workspace, 'send-failed', BUILDER_BUSY, 'builder');
    workflow.stage = 'fixing';
    workflow.checkFixes = fixes + 1;
    log(workspace, 'checking', 'check failed');
    save();
    const sent = await host.send(
      builder,
      fixCheckPrompt(failures, hasOpenPr(workspace)),
    );
    if (sent.ok || !unchanged(workspace, 'fixing', round)) return;
    finish(workspace, 'send-failed', firstLine(sent.message), 'builder');
  }

  async function recheck(workspace: Workspace) {
    const workflow = workspace.workflow!;
    const from = workflow.stage;
    const round = workflow.round + 1;
    workflow.stage = 'reviewing';
    workflow.round = round;
    log(workspace, from, 'recheck');
    save();
    const sent = await host.send(
      workflow.reviewSessionId!,
      withBlockingCount(LOOP_RECHECK_PROMPT),
    );
    if (sent.ok || !unchanged(workspace, 'reviewing', round)) return;
    finish(workspace, 'send-failed', firstLine(sent.message), 'review');
  }

  async function reviewEnded(workspace: Workspace, outcome: TurnOutcome) {
    const { round } = workspace.workflow!;
    if (outcome.stopped) return finish(workspace, 'review-stopped');
    if (outcome.error) {
      console.warn(`[workflow] ${workspace.id} review: ${outcome.error}`);
      return finish(workspace, 'review-failed', firstLine(outcome.error));
    }
    const count = blockingFindingCount(outcome.reply);
    if (count === null) return finish(workspace, 'no-review-block');
    if (count === 0) return passed(workspace);
    if (round >= MAX_REVIEW_ROUNDS)
      return finish(workspace, 'findings-left', String(count));
    const blocked = whyNotAllowed(workspace, await host.config(workspace));
    if (!unchanged(workspace, 'reviewing', round)) return;
    if (blocked) return giveUp(workspace, blocked);
    const builder = builderOf(workspace)!;
    if (host.isRunning(builder))
      return finish(workspace, 'send-failed', BUILDER_BUSY, 'builder');
    workspace.workflow!.stage = 'fixing';
    log(workspace, 'reviewing', `${count} blocking`);
    save();
    const sent = await host.send(
      builder,
      fixFindingsPrompt(outcome.reply, hasOpenPr(workspace)),
    );
    if (sent.ok || !unchanged(workspace, 'fixing', round)) return;
    finish(workspace, 'send-failed', firstLine(sent.message), 'builder');
  }

  async function passed(workspace: Workspace, detail?: string): Promise<void> {
    const opensPr =
      workspace.unattended && !hasOpenPr(workspace) && !checkingTask(workspace);
    if (!opensPr) return finish(workspace, 'clean', detail);
    const { round, stage } = workspace.workflow!;
    const config = await host.config(workspace);
    if (!unchanged(workspace, stage, round)) return;
    return checkBeforePr(workspace, config, 'draft');
  }

  async function checkBeforePr(
    workspace: Workspace,
    config: RepoConfig,
    opens: 'draft' | 'ready',
  ): Promise<void> {
    const workflow = workspace.workflow!;
    Object.assign(workflow, { opens, checkFixes: 0 });
    if (workflow.reason) workflow.reason.seen = true;
    const steps = checksAt(workspace, config, ['before-pr']);
    if (steps.checks.length) return runChecks(workspace, config, steps);
    return openPr(workspace, config);
  }

  async function openPr(workspace: Workspace, config: RepoConfig) {
    const builder = builderOf(workspace)!;
    if (host.isRunning(builder))
      return finish(workspace, 'send-failed', BUILDER_BUSY, 'builder');
    const workflow = workspace.workflow!;
    const { round, stage: from, opens } = workflow;
    const isDraft = opens === 'draft';
    const next = isDraft ? 'opening-pr' : 'idle';
    workflow.stage = next;
    workflow.opens = undefined;
    forgetSolvedProblem(workspace);
    log(workspace, from, 'clean');
    save();
    const ask = isDraft ? createDraftPrPrompt : createPrPrompt;
    const sent = await host.send(
      builder,
      withPrompt(ask(workspace.baseBranch), config.prompts.create_pr),
    );
    if (sent.ok || !unchanged(workspace, next, round)) return;
    finish(workspace, 'send-failed', firstLine(sent.message), 'builder');
  }

  function forgetSolvedProblem(workspace: Workspace) {
    const workflow = workspace.workflow!;
    if (failedRuns(workspace).length || !workflow.reason) return;
    if (CHECK_PROBLEMS.has(workflow.reason.code))
      workflow.reason = { code: 'clean', detail: CHECKS_PASSED };
  }

  function prOpenEnded(workspace: Workspace, outcome: TurnOutcome) {
    const url = outcome.prUrls[0];
    if (!url && !hasOpenPr(workspace))
      return finish(workspace, 'pr-not-opened');
    setKeepsPrReady(workspace, ctx.store.state.settings, true);
    finish(workspace, 'pr-opened', url);
  }

  async function fixEnded(workspace: Workspace, outcome: TurnOutcome) {
    const { round } = workspace.workflow!;
    if (outcome.stopped || outcome.error)
      return finish(workspace, 'fix-unfinished');
    const config = await host.config(workspace);
    const blocked = whyNotAllowed(workspace, config);
    if (!unchanged(workspace, 'fixing', round)) return;
    if (blocked) return giveUp(workspace, blocked);
    await handOff(workspace, config);
  }

  // ponytail: a pending resume is lost if Korev quits; persist it if that bites.
  function scheduleResume(
    workspace: Workspace,
    sessionId: string,
    resetsAt: number,
  ) {
    const { stage } = workspace.workflow!;
    const wait = Math.max(0, resetsAt - ctx.deps.now().getTime());
    log(workspace, stage, `usage limit, resumes at ${new Date(resetsAt)}`);
    setTimeout(
      () => ctx.background(resume(workspace, sessionId, stage)),
      wait + RESUME_AFTER_RESET_MS,
    );
  }

  async function resume(
    workspace: Workspace,
    sessionId: string,
    stage: WorkflowStage,
  ) {
    const workflow = workspace.workflow!;
    if (workspace.archivedAt || workflow.stage !== stage) return;
    if (stage === 'idle' && !workflow.armed && !checkingTask(workspace)) return;
    if (host.isRunning(sessionId)) return;
    const sent = await host.send(sessionId, RESUME_PROMPT);
    if (sent.ok) return;
    const chat = sessionId === workflow.reviewSessionId ? 'review' : 'builder';
    finish(workspace, 'send-failed', firstLine(sent.message), chat);
  }

  function armTeam(workspace: Workspace, sessionId: string) {
    if (!teamOf(workspace)) return;
    const { stage = 'idle', reviewSessionId = null } = workspace.workflow ?? {};
    if (stage !== 'idle' || sessionId === reviewSessionId) return;
    armWorkflow(workspace, builderOf(workspace));
    save();
  }

  function anyChatRuns(workspace: Workspace, except?: string): boolean {
    return workspace.sessions.some(
      ({ id }) =>
        id !== except &&
        id !== workspace.workflow?.reviewSessionId &&
        host.isRunning(id),
    );
  }

  function noteUnchecked(
    workspace: Workspace,
    sessionId: string,
    outcome: TurnOutcome,
  ) {
    const workflow = workspace.workflow!;
    if (!outcome.files?.length) return;
    workflow.unchecked = true;
    if (workflow.stage === 'idle') workflow.builderSessionId = sessionId;
  }

  function reopenFailedTask(workspace: Workspace) {
    const tasks = tasksIn(workspace);
    const task = tasks.findLast((entry) => entry.checkProblem);
    if (!task?.result || !tasks.every(taskIsFinished)) return;
    delete task.checkProblem;
    task.status = 'checking';
    task.result = { ...task.result, outcome: 'succeeded' };
  }

  function prepareToRun(
    workspace: Workspace,
    config: RepoConfig,
  ): string | null {
    const workflow = (workspace.workflow ??= idleWorkflow());
    if (!stepsOf(workspace, config) && !prToOpen(workspace))
      return 'Agent review is off for this repository';
    if (workflow.stage !== 'idle') return 'Agent review is already running';
    if (hasOpenPr(workspace) && !teamOf(workspace))
      return 'This workspace already has a PR';
    workflow.builderSessionId = builderOf(workspace);
    reopenFailedTask(workspace);
    return null;
  }

  function whyBusy(
    workspace: Workspace,
    allowedPause?: PauseReason,
  ): string | null {
    const pause = pauseOf(workspace);
    if (pause && pause.by !== allowedPause) return PAUSED_MESSAGE;
    if (anyChatRuns(workspace)) return AGENT_WORKS;
    const { stage = 'idle' } = workspace.workflow ?? {};
    return stage === 'idle' ? null : 'Korev is still checking this change';
  }

  function failedRuns(workspace: Workspace): CheckRun[] {
    return (workspace.checkRuns ?? []).filter((run) => run.state === 'failed');
  }

  function prToOpen(workspace: Workspace): WorkflowState['opens'] {
    const stoppedPr = failedRuns(workspace).some(
      ({ when }) => when === 'before-pr',
    );
    if (!stoppedPr || hasOpenPr(workspace)) return undefined;
    return workspace.unattended ? 'draft' : 'ready';
  }

  function failedChecks(workspace: Workspace): Promise<FailedCheck[]> {
    const failed = failedRuns(workspace);
    return Promise.all(
      failed.map(async ({ id, command }) => ({
        command,
        output: (await host.checks.output(workspace.id, id)) ?? '',
      })),
    );
  }

  function messaged(sessionId: string, detail: string) {
    const workspace = owner(sessionId);
    if (!workspace) return;
    if (teamOf(workspace)) reopenFailedTask(workspace);
    markMessaged(workspace, sessionId, detail);
    armTeam(workspace, sessionId);
  }

  function markMessaged(
    workspace: Workspace,
    sessionId: string,
    detail: string,
  ) {
    const { workflow } = workspace;
    if (!workflow) return;
    const isBuilder = sessionId === builderOf(workspace);
    if (workflow.stage !== 'idle') {
      if (!isBuilder && sessionId !== workflow.reviewSessionId) return;
      stop(workspace, detail);
      return;
    }
    if (isBuilder && reasonNeedsYou(workflow.reason)) {
      workflow.reason!.seen = true;
      save();
    }
  }

  function isLoopChat(workspace: Workspace, sessionId: string): boolean {
    const { workflow } = workspace;
    if (!workflow || workflow.stage === 'idle') return false;
    if (sessionId === workflow.reviewSessionId) return true;
    return (
      BUILDER_STAGES.has(workflow.stage) && sessionId === builderOf(workspace)
    );
  }

  function turnFinished(session: ChatSession, outcome: TurnOutcome) {
    const workspace = owner(session.id);
    if (!workspace) return;
    const task = checkingTask(workspace);
    if (task) workspace.workflow ??= idleWorkflow();
    const { workflow } = workspace;
    if (!workflow) return;
    if (workspace.unattended && outcome.limitResetsAt && !outcome.stopped)
      return scheduleResume(workspace, session.id, outcome.limitResetsAt);
    const isPaused = pauseOf(workspace)?.stopped.includes(session.id);
    if (task && workflow.stage === 'idle' && !isPaused)
      return ctx.background(
        taskTurnEnded(workspace, task, session.id, outcome),
      );
    const isReviewer = session.id === workflow.reviewSessionId;
    const isTeamChat = teamOf(workspace) !== null && !isReviewer;
    if (isTeamChat && !isLoopChat(workspace, session.id))
      noteUnchecked(workspace, session.id, outcome);
    if (isPaused) {
      if (!isReviewer) workflow.unchecked = true;
      return;
    }
    const isBuilder = session.id === builderOf(workspace);
    if (workflow.stage === 'reviewing' && isReviewer)
      ctx.background(reviewEnded(workspace, outcome));
    else if (workflow.stage === 'fixing' && isBuilder)
      ctx.background(fixEnded(workspace, outcome));
    else if (workflow.stage === 'continuing' && isBuilder)
      ctx.background(goalTurnEnded(workspace, session, outcome));
    else if (workflow.stage === 'opening-pr' && isBuilder)
      prOpenEnded(workspace, outcome);
    else if (workflow.stage === 'idle' && (isBuilder || isTeamChat))
      ctx.background(startIfReady(workspace, session, outcome));
  }

  return {
    turnFinished,
    isLoopTurn(sessionId) {
      const workspace = owner(sessionId);
      return workspace !== null && isLoopChat(workspace, sessionId);
    },
    userSent: (sessionId) => messaged(sessionId, YOU_SENT),
    agentSent(sessionId) {
      const workspace = owner(sessionId);
      if (workspace && teamOf(workspace)) messaged(sessionId, AGENT_SENT);
    },
    async checksTasks(workspaceId) {
      const workspace = ctx.workspace(workspaceId);
      if (workspace.archivedAt || !teamOf(workspace)) return false;
      return stepsOf(workspace, await host.config(workspace)) !== null;
    },
    checkTask(workspaceId) {
      ctx.background(checkTask(ctx.workspace(workspaceId)));
    },
    stopLoop(workspaceId) {
      const workspace = ctx.workspace(workspaceId);
      const { workflow } = workspace;
      const hasTeam = teamOf(workspace) !== null;
      if (!workflow) return;
      if (hasTeam) workflow.armed = false;
      const isStoppable =
        workflow.stage === 'checking' || hasTeam || pauseOf(workspace) !== null;
      if (workflow.stage !== 'idle' && isStoppable)
        stop(workspace, WORKSPACE_STOPPED);
    },
    wasInterrupted: (workspaceId) =>
      ctx.workspace(workspaceId).workflow?.reason?.code === 'interrupted',
    chatClosed(sessionId) {
      const workspace = owner(sessionId);
      if (!workspace) return;
      const { stage, reviewSessionId } = (workspace.workflow ??=
        idleWorkflow());
      if (stage === 'reviewing' && sessionId === reviewSessionId)
        return giveUp(workspace, REVIEW_CHAT_CLOSED);
      const isBuilding =
        BUILDER_STAGES.has(stage) && sessionId === builderOf(workspace);
      if (isBuilding || checkingTask(workspace)?.sessionId === sessionId)
        giveUp(workspace, BUILDER_CHAT_CLOSED);
    },
    setPaused(workspaceId, paused) {
      const workspace = ctx.workspace(workspaceId);
      workspace.workflow ??= idleWorkflow();
      workspace.workflow.paused = paused;
      if (paused && workspace.workflow.stage !== 'idle')
        return stop(workspace, YOU_PAUSED);
      save();
      if (!paused) ctx.background(checkTask(workspace));
    },
    async run(workspaceId) {
      const workspace = ctx.workspace(workspaceId);
      const config = await host.config(workspace);
      const blocked = prepareToRun(workspace, config);
      if (blocked) return { ok: false, message: blocked };
      ctx.background(begin(workspace, config));
      return { ok: true, value: undefined };
    },
    async sendFailedChecks(workspaceId) {
      const workspace = ctx.workspace(workspaceId);
      const config = await host.config(workspace);
      if (anyChatRuns(workspace)) return { ok: false, message: AGENT_WORKS };
      const failures = await failedChecks(workspace);
      if (!failures.length) return { ok: false, message: 'No check failed' };
      const blocked = prepareToRun(workspace, config);
      if (blocked) return { ok: false, message: blocked };
      const opens = prToOpen(workspace);
      Object.assign(workspace.workflow!, NEW_LOOP, { opens });
      const { attempts } = checksAt(workspace, config, []);
      ctx.background(fixChecks(workspace, failures, Math.max(1, attempts)));
      return { ok: true, value: undefined };
    },
    async createPr(workspaceId, sessionId) {
      const workspace = ctx.workspace(workspaceId);
      const config = await host.config(workspace);
      if (!checksAt(workspace, config, ['before-pr']).checks.length)
        return null;
      const busy = whyBusy(workspace);
      if (busy) return { ok: false, message: busy };
      const workflow = (workspace.workflow ??= idleWorkflow());
      const isReviewer = sessionId === workflow.reviewSessionId;
      if (hasChat(workspace, sessionId) && !isReviewer)
        workflow.builderSessionId = sessionId;
      ctx.background(checkBeforePr(workspace, config, 'ready'));
      return { ok: true, value: undefined };
    },
    async checkBeforeMerge(workspaceId, pr) {
      const workspace = ctx.workspace(workspaceId);
      const config = await host.config(workspace);
      const { checks } = checksAt(workspace, config, ['before-merge']);
      if (!checks.length || workspace.archivedAt) return null;
      const problem =
        whyBusy(workspace, 'stopped-at-limit') ??
        (await host.whyOtherCode(workspace, pr)) ??
        whyBusy(workspace, 'stopped-at-limit');
      if (problem) return problem;
      const workflow = (workspace.workflow ??= idleWorkflow());
      workflow.stage = 'checking';
      save();
      mergeChecks.add(workspaceId);
      const result = await host.checks.run(workspace, checks);
      mergeChecks.delete(workspaceId);
      if (result.kind !== 'cancelled') workflow.stage = 'idle';
      save();
      ctx.background(checkTask(workspace));
      return whyNotMerged(result);
    },
    interruptAll() {
      for (const workspace of ctx.store.state.workspaces) {
        for (const run of workspace.checkRuns ?? [])
          if (run.state === 'running') run.state = 'cancelled';
        const workflow = workspace.workflow;
        if (!workflow || workflow.stage === 'idle') continue;
        if (pauseOf(workspace)) continue;
        workflow.stage = 'idle';
        workflow.opens = undefined;
        workflow.unchecked = teamOf(workspace) !== null;
        workflow.reason = { code: 'interrupted' };
        ctx.runtime(workspace.id).unread = true;
      }
    },
    holdChecks(workspaceId) {
      const { workflow } = ctx.workspace(workspaceId);
      if (workflow?.stage !== 'checking') return;
      if (mergeChecks.has(workspaceId)) workflow.stage = 'idle';
      latestChecks.delete(workspaceId);
      host.checks.cancel(workspaceId);
    },
    continueChecks(workspaceId) {
      const workspace = ctx.workspace(workspaceId);
      if (workspace.workflow?.stage !== 'checking')
        return ctx.background(checkTask(workspace));
      ctx.background(
        host.config(workspace).then((config) => handOff(workspace, config)),
      );
    },
    markSeen(workspaceIds) {
      const seen = ctx.store.state.workspaces.filter(
        (workspace) =>
          workspaceIds.includes(workspace.id) &&
          reasonNeedsYou(workspace.workflow?.reason),
      );
      for (const workspace of seen) workspace.workflow!.reason!.seen = true;
      if (seen.length) save();
    },
  };
}
