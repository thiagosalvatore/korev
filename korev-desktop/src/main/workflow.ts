import {
  MAX_REVIEW_ROUNDS,
  runIsActive,
  type ChatSession,
  type RepoConfig,
  type Result,
  type WorkflowChat,
  type WorkflowReasonCode,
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
  fixFindingsPrompt,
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
const DEFAULT_ACCOUNT = 'default account';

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
  };
}

function firstLine(text: string): string {
  return text.trim().split('\n')[0] ?? '';
}

export function createWorkflow(ctx: Context, host: WorkflowHost): Workflow {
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
      code === 'clean' ? { kind: 'finished' } : { kind: 'failed' },
    );
  }

  function stop(workspace: Workspace, detail: string) {
    const workflow = workspace.workflow!;
    const from = workflow.stage;
    workflow.stage = 'idle';
    workflow.reason = { code: 'stopped', detail };
    log(workspace, from, `stopped: ${detail}`);
    save();
  }

  async function whyNotAllowed(workspace: Workspace): Promise<string | null> {
    if (workspace.archivedAt) return 'workspace archived';
    if (!hasChat(workspace, workspace.workflow!.reviewSessionId))
      return 'review chat closed';
    if (hasOpenPr(workspace)) return 'PR opened';
    if (!(await host.config(workspace)).agentReview)
      return 'setting turned off';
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
    if (outcome.files === undefined) {
      workflow.reason = { code: 'skipped-no-checkpoint' };
      save();
      return;
    }
    if (!outcome.files.length || session.planMode) return;
    if (outcome.prUrls.length || hasOpenPr(workspace)) return;
    if (workspace.coordinatesLanes || inActiveRun(workspace)) return;
    const config = await host.config(workspace);
    if (!config.agentReview) return;
    if (await host.hasQueued(session.id)) return;
    if (workflow.stage !== 'idle' || host.isRunning(session.id)) return;
    workflow.armed = false;
    await startLoop(workspace, config);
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
    if (count === 0) return finish(workspace, 'clean');
    if (round >= MAX_REVIEW_ROUNDS)
      return finish(workspace, 'findings-left', String(count));
    const blocked = await whyNotAllowed(workspace);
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

  async function fixEnded(workspace: Workspace, outcome: TurnOutcome) {
    const { round } = workspace.workflow!;
    if (outcome.stopped || outcome.error)
      return finish(workspace, 'fix-unfinished');
    const blocked = await whyNotAllowed(workspace);
    if (!unchanged(workspace, 'fixing', round)) return;
    if (blocked) return stop(workspace, blocked);
    const workflow = workspace.workflow!;
    workflow.stage = 'reviewing';
    workflow.round = round + 1;
    log(workspace, 'fixing', 'fix finished');
    save();
    const sent = await host.send(
      workflow.reviewSessionId!,
      withBlockingCount(LOOP_RECHECK_PROMPT),
    );
    if (sent.ok || !unchanged(workspace, 'reviewing', round + 1)) return;
    finish(workspace, 'send-failed', firstLine(sent.message), 'review');
  }

  function turnFinished(session: ChatSession, outcome: TurnOutcome) {
    const workspace = owner(session.id);
    const workflow = workspace?.workflow;
    if (!workspace || !workflow) return;
    const isBuilder = session.id === builderOf(workspace);
    if (
      workflow.stage === 'reviewing' &&
      session.id === workflow.reviewSessionId
    )
      ctx.background(reviewEnded(workspace, outcome));
    else if (workflow.stage === 'fixing' && isBuilder)
      ctx.background(fixEnded(workspace, outcome));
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
      return workflow.stage === 'fixing' && sessionId === builderOf(workspace);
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
      if (!config.agentReview)
        return {
          ok: false,
          message: 'Agent review is off for this repository',
        };
      if (workspace.workflow.stage !== 'idle')
        return { ok: false, message: 'Agent review is already running' };
      if (hasOpenPr(workspace))
        return { ok: false, message: 'This workspace already has a PR' };
      workspace.workflow.builderSessionId = builderOf(workspace);
      await startLoop(workspace, config);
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
