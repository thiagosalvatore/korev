import {
  MAX_CHECK_ROUNDS,
  MAX_GOAL_TURNS,
  MAX_REVIEW_ROUNDS,
  runIsActive,
  setKeepsPrReady,
  type ChatSession,
  type RepoConfig,
  type Result,
  type WorkflowChat,
  type WorkflowReasonCode,
  type WorkflowStage,
  type WorkflowState,
  type Workspace,
} from '../shared/model';
import {
  loadingPrUrls,
  reasonNeedsYou,
  workflowChatToOpen,
  workflowReasonLabel,
} from '../shared/workspaces';
import type { TurnOutcome } from './chats';
import type { Context } from './context';
import {
  blockingFindingCount,
  createDraftPrPrompt,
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
const YOU_PAUSED = 'you paused it';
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

export interface CheckResult {
  passed: boolean;
  output: string;
}

export interface WorkflowHost {
  config(workspace: Workspace): Promise<RepoConfig>;
  isRunning(sessionId: string): boolean;
  hasQueued(sessionId: string): Promise<boolean>;
  addReviewChat(workspace: Workspace): ChatSession;
  send(sessionId: string, text: string): Promise<Result>;
  alert(
    workspace: Workspace,
    sessionId: string,
    body: string,
    attention: Attention,
  ): void;
  runCheck(workspace: Workspace, command: string): Promise<CheckResult>;
}

export interface Workflow {
  turnFinished(session: ChatSession, outcome: TurnOutcome): void;
  isLoopTurn(sessionId: string): boolean;
  userSent(sessionId: string): void;
  setPaused(workspaceId: string, paused: boolean): void;
  run(workspaceId: string): Promise<Result>;
  interruptAll(): void;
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

function loopOn(workspace: Workspace, config: RepoConfig): boolean {
  return config.agentReview || Boolean(workspace.unattended);
}

function firstLine(text: string): string {
  return text.trim().split('\n')[0] ?? '';
}

export function createWorkflow(ctx: Context, host: WorkflowHost): Workflow {
  const checkRuns = new Map<string, number>();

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

  function inActiveRun(workspace: Workspace): boolean {
    return ctx.store.state.runs.some(
      (run) =>
        runIsActive(run) &&
        (run.coordinatorWorkspaceId === workspace.id ||
          run.tasks.some((task) => task.workspaceId === workspace.id)),
    );
  }

  function isWatching(workspace: Workspace) {
    return (
      ctx.deps.isWindowFocused() &&
      ctx.focusedWorkspaceIds.includes(workspace.id)
    );
  }

  function reviewModelLabel(): string {
    const setting = ctx.store.state.settings.reviewModel;
    if (!setting) return ctx.store.state.settings.defaultAgent;
    return `${setting.model} (${setting.claudeAccount ?? DEFAULT_ACCOUNT})`;
  }

  function finish(
    workspace: Workspace,
    code: WorkflowReasonCode,
    detail?: string,
    chat?: WorkflowChat,
  ) {
    const workflow = workspace.workflow!;
    const from = workflow.stage;
    workflow.stage = 'idle';
    workflow.armed = false;
    workflow.reason = { code, detail, chat };
    if (!isWatching(workspace)) ctx.runtime(workspace.id).unread = true;
    log(workspace, from, code);
    save();
    const opens = workflowChatToOpen(workflow) ?? builderOf(workspace);
    if (!opens) return;
    host.alert(
      workspace,
      opens,
      workflowReasonLabel(workflow.reason),
      SUCCESS_REASONS.has(code) ? { kind: 'finished' } : { kind: 'failed' },
    );
  }

  function stop(workspace: Workspace, detail: string) {
    const workflow = workspace.workflow!;
    const from = workflow.stage;
    workflow.stage = 'idle';
    workflow.armed = false;
    workflow.reason = { code: 'stopped', detail };
    log(workspace, from, `stopped: ${detail}`);
    save();
  }

  function whyNotAllowed(
    workspace: Workspace,
    config: RepoConfig,
  ): string | null {
    const workflow = workspace.workflow!;
    if (workspace.archivedAt) return 'workspace archived';
    if (workflow.round > 0 && !hasChat(workspace, workflow.reviewSessionId))
      return 'review chat closed';
    if (hasOpenPr(workspace)) return 'PR opened';
    if (!loopOn(workspace, config)) return 'setting turned off';
    return null;
  }

  function unchanged(workspace: Workspace, stage: string, round: number) {
    const workflow = workspace.workflow;
    return workflow?.stage === stage && workflow.round === round;
  }

  async function startLoop(workspace: Workspace, config: RepoConfig) {
    const workflow = workspace.workflow!;
    const from = workflow.stage;
    const review = hasChat(workspace, workflow.reviewSessionId)
      ? workflow.reviewSessionId!
      : host.addReviewChat(workspace).id;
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
      `${reviewModelLabel()}: ${firstLine(sent.message)}`,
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
    if (!outcome.files.length && !goal) return;
    if (session.planMode && !workspace.unattended) return;
    if (outcome.prUrls.length || hasOpenPr(workspace)) return;
    if (workspace.coordinatesLanes || inActiveRun(workspace)) return;
    const config = await host.config(workspace);
    if (!loopOn(workspace, config)) return;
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

  async function begin(workspace: Workspace, config: RepoConfig) {
    Object.assign(workspace.workflow!, { round: 0, checkFixes: 0 });
    await handOff(workspace, config);
  }

  async function handOff(workspace: Workspace, config: RepoConfig) {
    const command = config.check.trim();
    if (command) return runCheck(workspace, config, command);
    return review(workspace, config);
  }

  async function review(workspace: Workspace, config: RepoConfig) {
    if (workspace.workflow!.round === 0) return startLoop(workspace, config);
    return recheck(workspace);
  }

  async function runCheck(
    workspace: Workspace,
    config: RepoConfig,
    command: string,
  ) {
    const workflow = workspace.workflow!;
    const { round } = workflow;
    const fixes = workflow.checkFixes ?? 0;
    const from = workflow.stage;
    const run = (checkRuns.get(workspace.id) ?? 0) + 1;
    checkRuns.set(workspace.id, run);
    workflow.stage = 'checking';
    log(workspace, from, 'check started');
    save();
    const result = await host.runCheck(workspace, command);
    if (checkRuns.get(workspace.id) !== run) return;
    if (!unchanged(workspace, 'checking', round)) return;
    if (result.passed) {
      workflow.checkFixes = 0;
      return review(workspace, config);
    }
    if (fixes >= MAX_CHECK_ROUNDS)
      return finish(workspace, 'check-failed', command);
    const builder = builderOf(workspace)!;
    if (host.isRunning(builder))
      return finish(workspace, 'send-failed', BUILDER_BUSY, 'builder');
    workflow.stage = 'fixing';
    workflow.checkFixes = fixes + 1;
    log(workspace, 'checking', 'check failed');
    save();
    const sent = await host.send(
      builder,
      fixCheckPrompt(command, result.output),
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
    if (blocked) return stop(workspace, blocked);
    const builder = builderOf(workspace)!;
    if (host.isRunning(builder))
      return finish(workspace, 'send-failed', BUILDER_BUSY, 'builder');
    workspace.workflow!.stage = 'fixing';
    log(workspace, 'reviewing', `${count} blocking`);
    save();
    const sent = await host.send(builder, fixFindingsPrompt(outcome.reply));
    if (sent.ok || !unchanged(workspace, 'fixing', round)) return;
    finish(workspace, 'send-failed', firstLine(sent.message), 'builder');
  }

  async function passed(workspace: Workspace) {
    if (!workspace.unattended) return finish(workspace, 'clean');
    const builder = builderOf(workspace)!;
    if (host.isRunning(builder))
      return finish(workspace, 'send-failed', BUILDER_BUSY, 'builder');
    const workflow = workspace.workflow!;
    const { round } = workflow;
    workflow.stage = 'opening-pr';
    log(workspace, 'reviewing', 'clean');
    save();
    const config = await host.config(workspace);
    const prompt = withPrompt(
      createDraftPrPrompt(workspace.baseBranch),
      config.prompts.create_pr,
    );
    const sent = await host.send(builder, prompt);
    if (sent.ok || !unchanged(workspace, 'opening-pr', round)) return;
    finish(workspace, 'send-failed', firstLine(sent.message), 'builder');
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
    if (blocked) return stop(workspace, blocked);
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
    if (stage === 'idle' && !workflow.armed) return;
    if (host.isRunning(sessionId)) return;
    const sent = await host.send(sessionId, RESUME_PROMPT);
    if (sent.ok) return;
    const chat = sessionId === workflow.reviewSessionId ? 'review' : 'builder';
    finish(workspace, 'send-failed', firstLine(sent.message), chat);
  }

  function turnFinished(session: ChatSession, outcome: TurnOutcome) {
    const workspace = owner(session.id);
    const workflow = workspace?.workflow;
    if (!workspace || !workflow) return;
    if (workspace.unattended && outcome.limitResetsAt && !outcome.stopped)
      return scheduleResume(workspace, session.id, outcome.limitResetsAt);
    const isBuilder = session.id === builderOf(workspace);
    if (
      workflow.stage === 'reviewing' &&
      session.id === workflow.reviewSessionId
    )
      ctx.background(reviewEnded(workspace, outcome));
    else if (workflow.stage === 'fixing' && isBuilder)
      ctx.background(fixEnded(workspace, outcome));
    else if (workflow.stage === 'continuing' && isBuilder)
      ctx.background(goalTurnEnded(workspace, session, outcome));
    else if (workflow.stage === 'opening-pr' && isBuilder)
      prOpenEnded(workspace, outcome);
    else if (workflow.stage === 'idle' && isBuilder)
      ctx.background(startIfReady(workspace, session, outcome));
  }

  return {
    turnFinished,
    isLoopTurn(sessionId) {
      const workspace = owner(sessionId);
      const workflow = workspace?.workflow;
      if (!workspace || !workflow || workflow.stage === 'idle') return false;
      if (sessionId === workflow.reviewSessionId) return true;
      return (
        BUILDER_STAGES.has(workflow.stage) && sessionId === builderOf(workspace)
      );
    },
    userSent(sessionId) {
      const workspace = owner(sessionId);
      const workflow = workspace?.workflow;
      if (!workspace || !workflow) return;
      const isBuilder = sessionId === builderOf(workspace);
      if (workflow.stage !== 'idle') {
        if (isBuilder || sessionId === workflow.reviewSessionId)
          stop(workspace, YOU_SENT);
        return;
      }
      if (isBuilder && reasonNeedsYou(workflow.reason)) {
        workflow.reason!.seen = true;
        save();
      }
    },
    setPaused(workspaceId, paused) {
      const workspace = ctx.workspace(workspaceId);
      workspace.workflow ??= idleWorkflow();
      workspace.workflow.paused = paused;
      if (paused && workspace.workflow.stage !== 'idle')
        return stop(workspace, YOU_PAUSED);
      save();
    },
    async run(workspaceId) {
      const workspace = ctx.workspace(workspaceId);
      workspace.workflow ??= idleWorkflow();
      const config = await host.config(workspace);
      if (!loopOn(workspace, config))
        return {
          ok: false,
          message: 'Agent review is off for this repository',
        };
      if (workspace.workflow.stage !== 'idle')
        return { ok: false, message: 'Agent review is already running' };
      if (hasOpenPr(workspace))
        return { ok: false, message: 'This workspace already has a PR' };
      workspace.workflow.builderSessionId = builderOf(workspace);
      ctx.background(begin(workspace, config));
      return { ok: true, value: undefined };
    },
    interruptAll() {
      for (const workspace of ctx.store.state.workspaces) {
        const workflow = workspace.workflow;
        if (!workflow || workflow.stage === 'idle') continue;
        workflow.stage = 'idle';
        workflow.reason = { code: 'interrupted' };
        ctx.runtime(workspace.id).unread = true;
      }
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
