import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { planFileName } from '../shared/message';
import { missionTeam } from '../shared/missions';
import { prNumberQuery } from '../shared/pr-links';
import { workspaceLabel } from '../shared/workspaces';
import {
  chatClaudeAccount,
  conversationText,
  finishedTextPlan,
  hasWorktree,
  PLAN_TOOL,
  planLanes,
  planLimitsKey,
  QUESTION_TOOL,
  replyToQuestions,
  type AskChat,
  type ChatItem,
  type FileChange,
  type ChatMatch,
  type ChatSession,
  type MissionPause,
  type Checkpoint,
  type PermissionResponse,
  type PermissionStatus,
  type PlanLane,
  type PlanLimit,
  type TurnUsage,
  type Repo,
  type Result,
  type SendOptions,
  supportedEffort,
  type Workspace,
} from '../shared/model';
import { claudeAccountEnv } from './claude-accounts';
import {
  allowResponse,
  controlResponse,
  denyResponse,
  parseControlCancel,
  parseControlRequest,
  parseJsonLine,
  permissionItem,
  type ControlRequest,
  type TurnParser,
} from './agent-events';
import { spawnAgent, type AgentProcess } from './agent-process';
import type { AgentGrant } from './agent-server';
import {
  AGENTS,
  backgroundTaskCount,
  claudeUserMessage,
  isUserMessageAck,
  type TurnRequest,
} from './agents';
import {
  askScratchPath,
  automationScratchPath,
  prepareAskWorktree,
} from './ask-worktrees';
import { isSigningFailure, SIGNING_NUDGE } from './commit-signing';
import { errorMessage, NotFoundError, type Context } from './context';
import {
  branchExists,
  CONTEXT_DIR,
  createCheckpoint,
  gitDirs,
  hasUpstream,
  renameBranch,
  restoreCheckpoint,
} from './git';
import { rangeFiles } from './git-review';
import { PAUSED_MESSAGE } from './mission-pause';
import { findPrUrls, GOAL_DONE_RULE } from './pull-requests';
import type { Attention } from './voice-commands';
import { withPrompt } from './repo-config';
import { attachmentsDir } from './store';
import { addTurnCost } from './turn-cost';
import {
  NO_TEAM,
  roleOf,
  teamInstructions,
  type TeamInstructions,
} from './team-prompts';
import { isUntitledName } from './workspace-setup';
import { writeLock } from './write-lock';
import {
  isUntitled,
  refreshStats,
  renameBranchPrompt,
  scriptEnv,
  suggestName,
  suggestTitle,
  switchAgent,
  workspaceConfig,
} from './workspaces';

const PLANS_DIR = path.join('.context', 'plans');
const TITLE_MAX_CHARS = 32;
const SAVE_EVERY_ITEMS = 20;
const STDERR_TAIL_CHARS = 2_000;
const REPLAY_ITEM_CHARS = 2_000;
const REPLAY_TOTAL_CHARS = 24_000;
const SLASH_COMMAND_PREFIX = '/';
const DENIED_MESSAGE = 'The user denied this request.';
const NOT_WAITING_MESSAGE = 'This request is no longer waiting for an answer';
const NOT_QUEUED_MESSAGE = 'This message is no longer queued';
const NO_PLAN_WAITING_MESSAGE = 'No plan is waiting for an answer';
const AGENT_FINISHED_TITLE = 'Agent finished';
const AGENT_FAILED_TITLE = 'Agent failed';
const AGENT_NEEDS_INPUT_TITLE = 'Agent needs your input';
const NO_RESULT_ERROR = 'The agent ended without a result';
const HANDOFF_MESSAGE =
  'The user handed this plan off to a new chat tab, where another agent will implement it. Do not implement it here. End your turn.';
const ASK_PLAN_MESSAGE =
  'This is a read-only Ask chat, so the plan cannot be carried out here. The user sees your plan in the chat and can start workspaces from it. Finish your reply.';
const LANES_ELSEWHERE_NOTE =
  '## Lanes in other workspaces\nThese lanes are built at the same time in other linked workspaces. Do not build them here: ';
const KOREV_CLI_LINE =
  'You can coordinate other agents with the korev command (also at $KOREV_CLI): start workers in linked workspaces, message them and get their results back. Run `korev help` to see how. After you start workers, end your turn. Their messages reach you only between two commands or when your turn ends, so do not wait for them in a command, and run long commands in the background if you can.';
const WORKING_EVENTS = new Set(['assistant', 'stream_event', 'user']);
const STATUSES_KEPT_BY_TURNS = new Set([
  'creating',
  'archiving',
  'failed',
  'setting-up',
]);

function turnEndAttention(
  failure: string | null,
  planReady: boolean,
): Attention {
  if (failure) return { kind: 'failed' };
  return { kind: planReady ? 'plan' : 'finished' };
}

export function replayPrompt(history: ChatItem[], text: string): string {
  const conversation = conversationText(history, REPLAY_ITEM_CHARS);
  if (!conversation) return text;
  const transcript = conversation.slice(-REPLAY_TOTAL_CHARS);
  const context = `<previous-conversation>\nHere is the conversation so far, for context:\n\n${transcript}\n</previous-conversation>`;
  return text.startsWith(SLASH_COMMAND_PREFIX)
    ? `${text}\n\n${context}`
    : `${context}\n\n${text}`;
}

export interface LinkedWorkspace {
  repo: Repo;
  workspace: Workspace;
}

function linkedLines(linked: LinkedWorkspace[]): string[] {
  if (!linked.length) return [];
  return [
    `This workspace is linked with other workspaces that work on the same task:`,
    ...linked.map(
      ({ repo, workspace }) =>
        `- ${workspace.name} in ${repo.name}: ${workspace.path} (branch ${workspace.branch})`,
    ),
    `You can read their files to keep every side consistent. Do not edit them: each has its own agent. Use their .context directories to leave notes for the other agents.`,
  ];
}

function withLanesElsewhere(
  request: ControlRequest,
  lanes: PlanLane[] = [],
): ControlRequest {
  if (request.tool !== PLAN_TOOL || !lanes.length) return request;
  const plan = String(request.input.plan ?? '');
  const withNote = `${plan}\n\n${lanesElsewhereNote(plan, lanes)}`;
  return { ...request, input: { ...request.input, plan: withNote } };
}

export function coordinatesLanes(plan: string, lanes: PlanLane[]): boolean {
  return lanes.length >= planLanes(plan, 1).length;
}

export function lanesElsewhereNote(plan: string, lanes: PlanLane[]): string {
  const names = lanes.map((lane) => lane.name).join(', ');
  return coordinatesLanes(plan, lanes)
    ? coordinatorNote(names)
    : `${LANES_ELSEWHERE_NOTE}${names}.`;
}

function coordinatorNote(names: string): string {
  return `## You coordinate the lanes
Every lane of this plan is built in its own linked workspace: ${names}. Do not build any lane here. Your system prompt lists the lane workspaces once they are set up: read them to answer the user's questions about the lanes. When the user wants to run the lanes together, merge the branches of the lanes in this repository into this workspace's branch and run the result here. Do not push this branch or open a pull request from it. Now tell the user which workspace builds which lane, then end your turn.`;
}

async function savePlan(workspacePath: string, plan: string) {
  const dir = path.join(workspacePath, PLANS_DIR);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, planFileName(plan)), plan);
}

const UNATTENDED_LINE = `This workspace runs unattended: nobody watches it or answers questions. When a choice comes up, make the one a careful engineer would make, keep going, and note it in .context/decisions.md. Do not open a pull request yourself: Korev asks for one after its checks and agent review pass, and its description must list those choices.`;

const GOAL_LINE = `Korev runs this workspace in goal mode: after each of your turns it asks you to continue, until the goal is done. Keep the plan and what is done in .context/progress.md, so each turn can pick up from it. ${GOAL_DONE_RULE}`;

const LANES_LINE = `If a plan has parts that can be built at the same time without each other's code, end the plan with a "## Lanes" section: one "### <short-name>" heading per part, followed by what it covers and its PRs. Keep dependent work in the same lane. Write two or more lanes, or no Lanes section. The user can then start each lane in its own linked workspace. If the lanes need results from work that must run first, such as queries or research, leave the Lanes section out: plan and do that work first. When it is done, ask the user to turn on plan mode for the lanes. Then write a plan with the Lanes section and put the results the lanes need in it, because each lane gets the whole plan.`;

const stackedLine = (base: string, fallback: string) =>
  `${base} is the branch of an earlier task. If origin does not have it yet, compare with the local branch, and push ${base} before you open a pull request. If its pull request is already merged, use origin/${fallback} instead.`;

export function systemPrompt(
  repo: Repo,
  workspace: Workspace,
  linked: LinkedWorkspace[] = [],
  general?: string,
  korevCli = false,
  team: TeamInstructions = NO_TEAM,
): string {
  const base = [
    `You are working inside Korev, a Mac app that lets the user run many coding agents in parallel.`,
    `Your work should take place in the ${workspace.path} directory (unless otherwise directed), which has been set up for you to work in.`,
    `It is a git worktree of ${repo.name} on branch ${workspace.branch}. The target branch for this workspace is origin/${workspace.baseBranch}. Use this for actions like diffing (\`git diff origin/${workspace.baseBranch}...\`) or creating PRs (\`gh pr create --base ${workspace.baseBranch}\`).`,
    `The workspace has a .context directory (gitignored) where you can save files to collaborate with other agents. Save the documents, screenshots and other files you generate there too: the user sees them as artifacts.`,
    `Do not rename the current branch unless the user explicitly tells you to do so.`,
    `If the work needs more than one PR, create the extra branches in this worktree (for example as a stack). Do not create new git worktrees.`,
    ...(team.splitsWithTasks ? [] : [LANES_LINE]),
    `If you start a dev server, use port $KOREV_PORT (ports $KOREV_PORT to $KOREV_PORT+9 are reserved for this workspace).`,
    ...(workspace.buildsOn?.includes(workspace.baseBranch)
      ? [stackedLine(workspace.baseBranch, repo.defaultBranch)]
      : []),
    ...linkedLines(linked),
    ...(korevCli ? [KOREV_CLI_LINE] : []),
    ...(workspace.unattended ? [UNATTENDED_LINE] : []),
    ...(workspace.unattended && workspace.goal ? [GOAL_LINE] : []),
    ...team.lines,
  ].join('\n');
  return withPrompt(base, general);
}

type ResultItem = Extract<ChatItem, { kind: 'result' }>;

function mergeLimits(current: PlanLimit[], next: PlanLimit[]): PlanLimit[] {
  const byLabel = new Map(
    [...current, ...next].map((limit) => [limit.label, limit]),
  );
  return [...byLabel.values()];
}

const ASK_INTRO = `You are answering questions inside Korev, a Mac app that lets the user run many coding agents in parallel.`;

const NO_REPO_ASK_PROMPT = [
  ASK_INTRO,
  `The user did not pick a repository. Answer the question directly. Do not edit files, create branches or commit.`,
].join('\n');

const KOREV_CHAT_PROMPT = [
  `You are Korev, a Mac app that lets the user run many coding agents in parallel. The user talks to you to act on their other chats.`,
  `Act through the korev command. Run \`korev help\` to see what it can do. Do not edit files, create branches or commit.`,
  `When a request applies to several chats, find them with \`korev chats list\`, act on each one, then say which chats you acted on and which you skipped.`,
].join('\n');

const AUTOMATION_PROMPT = [
  `You are running an automation inside Korev, a Mac app that lets the user run many coding agents in parallel.`,
  `Your working directory is a scratch directory, not a repository. Do not create branches or commit. Korev opens workspaces for code changes when your reply asks for them.`,
].join('\n');

export function askSystemPrompt(repos: Repo[], checkouts: string[]): string {
  return [
    ASK_INTRO,
    `The user is asking about these repositories. Each one is checked out read-only at its latest default branch:`,
    ...repos.map(
      (repo, index) =>
        `- ${repo.name}: ${checkouts[index]} (origin/${repo.defaultBranch})`,
    ),
    `Read the code to answer. Do not edit files, create branches or commit. When the user asks for a plan, write the whole plan in your reply.`,
    `Korev shows the lines that you name next to your answer. Name the ones that prove it, ${repos.length > 1 ? 'with the repository first: `web/src/app.ts:12`' : 'like this: `src/app.ts:12`'} or \`:12-18\` for a range.`,
    `You may run commands that act outside these checkouts, like posting a pull request review with gh. The user approves each one.`,
  ].join('\n');
}

function titleFrom(text: string): string {
  const line = text.trim().split('\n')[0];
  return line.length > TITLE_MAX_CHARS
    ? `${line.slice(0, TITLE_MAX_CHARS - 1).trimEnd()}…`
    : line;
}

interface TurnTarget {
  cwd: string;
  env: NodeJS.ProcessEnv;
  systemPrompt: string;
  readOnly: boolean;
  addDirs: string[];
  korevCli: boolean;
  lockedDirs?: string[];
}

type Owner =
  | { kind: 'workspace'; workspace: Workspace }
  | { kind: 'ask'; ask: AskChat };

type UserItem = Extract<ChatItem, { kind: 'user' }>;

function isQueued(item: ChatItem): item is UserItem {
  return item.kind === 'user' && Boolean(item.queued);
}

function isMainAgentWorking(event: Record<string, unknown>): boolean {
  return WORKING_EVENTS.has(String(event.type)) && !event.parent_tool_use_id;
}

interface ActiveTurn {
  id: string;
  owner: Owner;
  process: AgentProcess | null;
  stopRequested: boolean;
  stopping: AbortController;
  written: number;
  acknowledged: number;
  backgroundTasks: number;
  onlyWaitsInBackground: boolean;
  unread: Set<string>;
  permissions: Map<string, ControlRequest>;
  start: Checkpoint | null;
  startedAt: string;
  resumedId: string | null;
  isFinishing: boolean;
  ended: Promise<void>;
}

export interface TurnOutcome {
  reply: string;
  stopped: boolean;
  error: string | null;
  files: FileChange[] | undefined;
  prUrls: string[];
  limitResetsAt?: number | null;
}

type PausedTurns = Pick<MissionPause, 'stopped' | 'waiting'>;

export interface LoopHooks {
  isLoopTurn(sessionId: string): boolean;
  userSent(sessionId: string): void;
  holdsTurn(workspaceId: string): boolean;
}

const NO_LOOP: LoopHooks = {
  isLoopTurn: () => false,
  userSent: () => undefined,
  holdsTurn: () => false,
};

export interface TurnPrLinks {
  sessionId: string;
  startedAt: string;
  urls: string[];
}

function turnPrUrls(items: ChatItem[], turn: ActiveTurn): string[] {
  return [
    ...new Set(
      items.flatMap((item) =>
        item.kind === 'tool' && item.output && item.id.startsWith(`${turn.id}:`)
          ? findPrUrls(item.output)
          : [],
      ),
    ),
  ];
}

function turnResult(items: ChatItem[], turn: ActiveTurn): ResultItem | null {
  const result = items.findLast(
    (item) => item.kind === 'result' && item.id.startsWith(`${turn.id}:`),
  );
  return result?.kind === 'result' ? result : null;
}

function turnReply(items: ChatItem[], turn: ActiveTurn): string {
  return items
    .flatMap((item) =>
      item.kind === 'assistant' && item.id.startsWith(`${turn.id}:`)
        ? [item.text]
        : [],
    )
    .join('\n\n');
}

function scopedToTurn(item: ChatItem, turnId: string): ChatItem {
  const scoped = { ...item, id: `${turnId}:${item.id}` };
  if (scoped.kind === 'tool' && scoped.parentToolId)
    scoped.parentToolId = `${turnId}:${scoped.parentToolId}`;
  return scoped;
}

export interface Chats {
  transcript(sessionId: string): Promise<ChatItem[]>;
  isRunning(sessionId: string): boolean;
  waitingSessions(): string[];
  backgroundSessions(): string[];
  pauseTurn(sessionId: string): keyof PausedTurns | null;
  turnEnded(sessionId: string): Promise<void>;
  continueHeld(sessionId: string, text: string | null): Promise<void>;
  send(sessionId: string, options: SendOptions): Promise<Result>;
  seed(sessionId: string, history: ChatItem[]): Promise<void>;
  stop(sessionId: string): void;
  sendQueuedNow(sessionId: string, itemId: string): Promise<Result>;
  removeQueued(sessionId: string, itemId: string): Promise<Result>;
  stopWorkspace(workspace: Workspace): void;
  refreshWorkspaceStatus(workspace: Workspace): void;
  respondPermission(
    sessionId: string,
    itemId: string,
    response: PermissionResponse,
  ): Result;
  handoffPlan(sessionId: string): Result<string>;
  revert(sessionId: string, itemId: string): Promise<Result<string>>;
  forget(sessionId: string): Promise<void>;
  shutdown(): Promise<void>;
  search(query: string): Promise<ChatMatch[]>;
  alert(
    workspace: Workspace,
    sessionId: string,
    body: string,
    attention: Attention,
  ): void;
}

const CHAT_MATCH_LIMIT = 20;
// The row cuts the snippet off at its end, so keep the match near its start.
const SNIPPET_CHARS_BEFORE = 20;
const SNIPPET_CHARS_AFTER = 80;

// Agents mostly link a PR by its URL, so `#292` also finds `.../pull/292`.
function searchPattern(query: string): RegExp {
  const pr = prNumberQuery(query);
  if (pr) return new RegExp(`(?:#|/pull/)${pr}(?!\\d)`);
  return new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
}

function matchSnippet(text: string, pattern: RegExp): string | null {
  const match = pattern.exec(text);
  if (!match) return null;
  const start = Math.max(0, match.index - SNIPPET_CHARS_BEFORE);
  const end = match.index + match[0].length + SNIPPET_CHARS_AFTER;
  const snippet = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${snippet}${end < text.length ? '…' : ''}`;
}

function isFailedSigning(item: ChatItem): boolean {
  return (
    item.kind === 'tool' &&
    item.failed &&
    item.output !== null &&
    isSigningFailure(item.output)
  );
}

export function createChats(
  ctx: Context,
  onWorkspaceTurnFinished: (workspaceId: string, links: TurnPrLinks) => void,
  onSessionTurnFinished: (session: ChatSession, outcome: TurnOutcome) => void,
  onAttention: (workspace: Workspace, attention: Attention) => void,
  loop: LoopHooks = NO_LOOP,
): Chats {
  const transcripts = new Map<string, ChatItem[]>();
  // Conversation text of transcripts not loaded in `transcripts`, so search
  // reads each file once without keeping every tool output in memory.
  const searchTexts = new Map<string, string>();
  const turns = new Map<string, ActiveTurn>();
  const running = new Set<Promise<void>>();
  let closing = false;
  const nudgedAboutSigning = new Set<string>();

  function locate(sessionId: string): { owner: Owner; session: ChatSession } {
    for (const workspace of ctx.store.state.workspaces) {
      const session = workspace.sessions.find(
        (entry) => entry.id === sessionId,
      );
      if (session) return { owner: { kind: 'workspace', workspace }, session };
    }
    const ask = ctx.store.state.askChats.find(
      (entry) => entry.session.id === sessionId,
    );
    if (ask) return { owner: { kind: 'ask', ask }, session: ask.session };
    throw new NotFoundError('Session', sessionId);
  }

  async function transcript(sessionId: string): Promise<ChatItem[]> {
    const cached = transcripts.get(sessionId);
    if (cached) return cached;
    const items = await ctx.store.loadTranscript(sessionId);
    const loadedMeanwhile = transcripts.get(sessionId);
    if (loadedMeanwhile) return loadedMeanwhile;
    transcripts.set(sessionId, items);
    return items;
  }

  function upsert(sessionId: string, items: ChatItem[], item: ChatItem) {
    const index = items.findIndex((entry) => entry.id === item.id);
    if (index === -1) items.push(item);
    else items[index] = item;
    ctx.deps.emit('chat', { sessionId, item });
  }

  function persist(sessionId: string, items: ChatItem[]) {
    ctx.background(
      ctx.store.saveTranscript(sessionId, items).catch(() => undefined),
    );
  }

  function refreshStatus(owner: Owner) {
    if (owner.kind !== 'workspace') return;
    const { workspace } = owner;
    const runtime = ctx.runtime(workspace.id);
    if (STATUSES_KEPT_BY_TURNS.has(runtime.status)) return;
    const sessions = workspace.sessions.map((entry) => entry.id);
    const waiting = sessions.some(
      (id) => (turns.get(id)?.permissions.size ?? 0) > 0,
    );
    const working = sessions.some((id) => ctx.runningSessions.has(id));
    if (waiting) ctx.setStatus(workspace.id, 'waiting');
    else if (working) ctx.setStatus(workspace.id, 'working');
    else ctx.setStatus(workspace.id, 'idle');
  }

  function isWatching(workspace: Workspace) {
    return (
      ctx.deps.isWindowFocused() &&
      ctx.focusedWorkspaceIds.includes(workspace.id)
    );
  }

  function alertUser(
    owner: Owner,
    sessionId: string,
    title: string,
    body: string,
    attention: Attention,
  ) {
    if (owner.kind !== 'workspace') return;
    const { workspace } = owner;
    onAttention(workspace, attention);
    const { settings } = ctx.store.state;
    if (!isWatching(workspace) && settings.notificationSound)
      ctx.deps.playSound(settings.notificationSoundFile);
    if (!ctx.deps.isWindowFocused())
      ctx.deps.notify({ title, body, workspaceId: workspace.id, sessionId });
  }

  function expirePermission(
    sessionId: string,
    items: ChatItem[],
    turn: ActiveTurn,
    itemId: string,
  ) {
    turn.permissions.delete(itemId);
    const item = items.find((entry) => entry.id === itemId);
    if (item?.kind === 'permission' && item.status === 'pending') {
      upsert(sessionId, items, { ...item, status: 'expired' });
    }
  }

  function expirePermissions(
    sessionId: string,
    items: ChatItem[],
    turn: ActiveTurn,
  ) {
    for (const itemId of turn.permissions.keys())
      expirePermission(sessionId, items, turn, itemId);
  }

  function onControlCancel(
    session: ChatSession,
    items: ChatItem[],
    turn: ActiveTurn,
    requestId: string,
  ) {
    const withdrawn = [...turn.permissions].find(
      ([, request]) => request.requestId === requestId,
    );
    if (!withdrawn) return;
    expirePermission(session.id, items, turn, withdrawn[0]);
    refreshStatus(turn.owner);
    ctx.emitState();
  }

  function keepPlan(workspace: Workspace, plan: string) {
    ctx.background(savePlan(workspace.path, plan).catch(() => undefined));
  }

  function finishWorkspaceTurn(
    workspace: Workspace,
    session: ChatSession,
    items: ChatItem[],
    turn: ActiveTurn,
  ) {
    const loopTurn = loop.isLoopTurn(session.id);
    const runtime = ctx.runtime(workspace.id);
    if (!isWatching(workspace) && !loopTurn) runtime.unread = true;
    runtime.lastTurn = {
      sessionId: session.id,
      error: turn.stopRequested ? null : turnError(items, turn),
    };
    ctx.background(refreshStats(ctx, workspace));
    const textPlan = finishedTextPlan(session, items, false);
    if (textPlan) keepPlan(workspace, textPlan.plan);
    onWorkspaceTurnFinished(workspace.id, {
      sessionId: session.id,
      startedAt: turn.startedAt,
      urls: turnPrUrls(items, turn),
    });
    if (loopTurn) return;
    const last = items.findLast((item) => item.kind === 'result');
    const failure = last?.kind === 'result' && !last.ok ? last.text : null;
    alertUser(
      { kind: 'workspace', workspace },
      session.id,
      failure ? AGENT_FAILED_TITLE : AGENT_FINISHED_TITLE,
      failure
        ? `${workspaceLabel(workspace)}: ${failure}`
        : workspaceLabel(workspace),
      turnEndAttention(failure, textPlan !== null),
    );
  }

  function touch(owner: Owner) {
    if (owner.kind !== 'ask') return;
    owner.ask.lastMessageAt = ctx.deps.now().toISOString();
  }

  function turnError(items: ChatItem[], turn: ActiveTurn): string | null {
    const result = turnResult(items, turn);
    if (result) return result.ok ? null : result.text;
    const notice = items.findLast(
      (item) => item.kind === 'notice' && item.id === `${turn.id}:notice`,
    );
    return notice?.kind === 'notice' ? notice.text : NO_RESULT_ERROR;
  }

  function finishTurn(
    owner: Owner,
    session: ChatSession,
    items: ChatItem[],
    turn: ActiveTurn,
    files: FileChange[] | undefined,
    usage: TurnUsage | null,
  ) {
    ctx.runningSessions.delete(session.id);
    persist(session.id, items);
    refreshStatus(owner);
    touch(owner);
    if (owner.kind === 'workspace')
      addTurnCost(owner.workspace, items, {
        session,
        result: turnResult(items, turn),
        resumedId: turn.resumedId,
      });
    if (owner.kind === 'workspace')
      finishWorkspaceTurn(owner.workspace, session, items, turn);
    onSessionTurnFinished(session, {
      reply: turnReply(items, turn),
      stopped: turn.stopRequested,
      error: turn.stopRequested ? null : turnError(items, turn),
      files,
      prUrls: turnPrUrls(items, turn),
      limitResetsAt: usage?.limitedUntil,
    });
    ctx.store.save();
    ctx.emitState();
  }

  function askWorktreeInUse(repoId: string, ask: AskChat) {
    return ctx.store.state.askChats.some(
      (other) =>
        other !== ask &&
        other.repoIds.includes(repoId) &&
        turns.has(other.session.id),
    );
  }

  async function readableDirs(): Promise<string[]> {
    const dirs = [
      attachmentsDir(ctx.deps.userDataPath),
      ctx.store.explainersDir,
    ];
    await Promise.all(dirs.map((dir) => mkdir(dir, { recursive: true })));
    return dirs;
  }

  async function noRepoAskTarget(root: string): Promise<TurnTarget> {
    const cwd = askScratchPath(root);
    await mkdir(cwd, { recursive: true });
    return {
      cwd,
      env: ctx.deps.env,
      systemPrompt: NO_REPO_ASK_PROMPT,
      readOnly: true,
      addDirs: await readableDirs(),
      korevCli: false,
    };
  }

  async function korevChatTarget(root: string): Promise<TurnTarget> {
    return {
      ...(await noRepoAskTarget(root)),
      systemPrompt: KOREV_CHAT_PROMPT,
      korevCli: true,
    };
  }

  async function automationTarget(
    root: string,
    automationId: string,
  ): Promise<TurnTarget> {
    const cwd = automationScratchPath(root, automationId);
    await mkdir(cwd, { recursive: true });
    return {
      cwd,
      env: ctx.deps.env,
      systemPrompt: AUTOMATION_PROMPT,
      readOnly: false,
      addDirs: await readableDirs(),
      korevCli: false,
    };
  }

  async function askTarget(ask: AskChat): Promise<TurnTarget> {
    const root = ctx.store.state.settings.workspacesRoot;
    if (ask.automationRun)
      return automationTarget(root, ask.automationRun.automationId);
    if (ask.korev) return korevChatTarget(root);
    if (!ask.repoIds.length) return noRepoAskTarget(root);
    const repos = ask.repoIds.map((repoId) => ctx.repo(repoId));
    const checkouts = await Promise.all(
      repos.map((repo) =>
        prepareAskWorktree(ctx.git, root, repo, askWorktreeInUse(repo.id, ask)),
      ),
    );
    const heads = await Promise.all(
      checkouts.map((dir) => ctx.git.run(dir, ['rev-parse', 'HEAD'])),
    );
    ask.commits = Object.fromEntries(
      repos.map(({ id }, index) => [id, heads[index].trim()]),
    );
    ctx.store.save();
    return {
      cwd: checkouts[0],
      env: ctx.deps.env,
      systemPrompt: askSystemPrompt(repos, checkouts),
      readOnly: true,
      addDirs: [...checkouts.slice(1), ...(await readableDirs())],
      korevCli: false,
    };
  }

  function linkedWorkspaces(workspace: Workspace): LinkedWorkspace[] {
    if (!workspace.groupId) return [];
    return ctx.store.state.workspaces
      .filter(
        (other) =>
          other !== workspace &&
          other.groupId === workspace.groupId &&
          !other.archivedAt &&
          hasWorktree(ctx.runtime(other.id)),
      )
      .map((other) => ({ repo: ctx.repo(other.repoId), workspace: other }));
  }

  function startedAcrossRepos(
    { repoId }: Workspace,
    linked: LinkedWorkspace[],
  ): boolean {
    const workers = new Set(
      ctx.store.state.runs.flatMap((run) =>
        run.tasks.map((task) => task.workspaceId),
      ),
    );
    return linked.some(
      ({ workspace }) =>
        workspace.repoId !== repoId && !workers.has(workspace.id),
    );
  }

  async function turnTarget(
    owner: Owner,
    session: ChatSession,
    signal: AbortSignal,
  ): Promise<TurnTarget> {
    if (owner.kind === 'ask') return askTarget(owner.ask);
    const { workspace } = owner;
    const repo = ctx.repo(workspace.repoId);
    const linked = linkedWorkspaces(workspace);
    const config = await workspaceConfig(ctx, workspace);
    const linkedPaths = linked.map((entry) => entry.workspace.path);
    const team = missionTeam(ctx.store.state, workspace.id);
    const korevCli = ctx.store.state.settings.orchestration || team !== null;
    const gitDirsPerCheckout = await Promise.all(
      [workspace.path, ...linkedPaths].map((dir) => gitDirs(ctx.git, dir)),
    );
    const role = roleOf(team, session);
    const readOnly = role?.canEdit === false;
    return {
      cwd: workspace.path,
      env: await scriptEnv(ctx, repo, workspace, signal),
      systemPrompt: systemPrompt(
        repo,
        workspace,
        linked,
        config.prompts.general,
        korevCli,
        teamInstructions(
          team,
          workspace,
          session,
          startedAcrossRepos(workspace, linked),
        ),
      ),
      readOnly,
      lockedDirs: readOnly
        ? [
            repo.path,
            workspace.path,
            ...linkedPaths,
            ...gitDirsPerCheckout.flat(),
          ]
        : undefined,
      korevCli,
      addDirs: [
        ...linkedPaths,
        ...gitDirsPerCheckout.flat(),
        ...(await readableDirs()),
      ],
    };
  }

  function answerControl(
    turn: ActiveTurn,
    request: ControlRequest,
    body: Record<string, unknown>,
  ) {
    turn.process?.write(controlResponse(request.requestId, body));
  }

  function onControlRequest(
    session: ChatSession,
    items: ChatItem[],
    turn: ActiveTurn,
    request: ControlRequest,
    cwd: string,
  ) {
    if (turn.owner.kind === 'ask' && request.tool === PLAN_TOOL) {
      answerControl(turn, request, denyResponse(ASK_PLAN_MESSAGE));
      return;
    }
    if (turn.owner.kind === 'workspace' && request.tool === PLAN_TOOL)
      keepPlan(turn.owner.workspace, String(request.input.plan ?? ''));
    const { toolApprovals, askFollowsToolApprovals } = ctx.store.state.settings;
    if (
      !request.needsUser &&
      !toolApprovals &&
      (turn.owner.kind !== 'ask' || askFollowsToolApprovals)
    ) {
      answerControl(turn, request, allowResponse(request));
      return;
    }
    const itemId = `${turn.id}:permission:${request.requestId}`;
    turn.permissions.set(itemId, request);
    const item = permissionItem(itemId, request, cwd);
    upsert(session.id, items, item);
    refreshStatus(turn.owner);
    ctx.emitState();
    const name =
      turn.owner.kind === 'workspace'
        ? workspaceLabel(turn.owner.workspace)
        : 'Ask';
    alertUser(turn.owner, session.id, AGENT_NEEDS_INPUT_TITLE, name, {
      kind: 'permission',
      item,
    });
  }

  function nudgeAboutSigning(
    session: ChatSession,
    items: ChatItem[],
    turn: ActiveTurn,
  ) {
    if (ctx.store.state.settings.signAgentCommits) return;
    if (nudgedAboutSigning.has(session.id)) return;
    nudgedAboutSigning.add(session.id);
    upsert(session.id, items, {
      id: `${turn.id}:signing`,
      kind: 'notice',
      text: SIGNING_NUDGE,
    });
  }

  function handleLine(
    session: ChatSession,
    items: ChatItem[],
    turn: ActiveTurn,
    parser: TurnParser,
    cwd: string,
    line: string,
  ): number {
    const event = parseJsonLine(line);
    if (!event) return 0;
    const request = parseControlRequest(event);
    if (request) {
      onControlRequest(session, items, turn, request, cwd);
      return 1;
    }
    const withdrawnId = parseControlCancel(event);
    if (withdrawnId !== null) {
      onControlCancel(session, items, turn, withdrawnId);
      return 1;
    }
    if (isUserMessageAck(event)) {
      turn.acknowledged += 1;
      markRead(session.id, items, turn, [String(event.uuid)]);
    }
    turn.backgroundTasks = backgroundTaskCount(event) ?? turn.backgroundTasks;
    if (isMainAgentWorking(event)) setOnlyWaitsInBackground(turn, false);
    const updates = parser.feed(event);
    for (const item of updates) {
      const scoped = scopedToTurn(item, turn.id);
      if (scoped.kind === 'result' || scoped.kind === 'assistant')
        scoped.at = ctx.deps.now().toISOString();
      upsert(session.id, items, scoped);
    }
    if (updates.some(isFailedSigning)) nudgeAboutSigning(session, items, turn);
    const allConsumed =
      turn.acknowledged >= turn.written || turn.acknowledged === 0;
    if (event.type !== 'result' || !allConsumed) return updates.length;
    markRead(session.id, items, turn, [...turn.unread]);
    if (turn.backgroundTasks === 0) {
      turn.isFinishing = true;
      turn.process?.closeInput();
    } else {
      setOnlyWaitsInBackground(turn, true);
      steerQueued(session.id, items, turn);
    }
    return updates.length;
  }

  async function runTurn(
    session: ChatSession,
    options: SendOptions,
    items: ChatItem[],
    turn: ActiveTurn,
  ) {
    const agent = AGENTS[session.agent];
    const prompt = session.agentSessionId
      ? options.text
      : replayPrompt(items.slice(0, -1), options.text);
    let sinceSave = 0;
    let parser: TurnParser | null = null;
    let grant: AgentGrant | null = null;
    const { settings } = ctx.store.state;
    const claudeAccount = chatClaudeAccount(session, settings);
    const limitsKey = planLimitsKey(session, settings);
    const notice = (text: string) =>
      upsert(session.id, items, {
        id: `${turn.id}:notice`,
        kind: 'notice',
        text,
      });
    try {
      const target = await turnTarget(
        turn.owner,
        session,
        turn.stopping.signal,
      );
      const unattended =
        turn.owner.kind === 'workspace' &&
        Boolean(turn.owner.workspace.unattended);
      const turnParser = agent.parser(target.cwd);
      parser = turnParser;
      const wrapper =
        target.lockedDirs && !agent.hasOwnReadOnlySandbox
          ? await writeLock(
              target.lockedDirs,
              path.join(target.cwd, CONTEXT_DIR),
            )
          : undefined;
      const request: TurnRequest = {
        model: options.model,
        planMode: options.planMode && !target.readOnly && !unattended,
        readOnly: target.readOnly,
        writeLocked: wrapper !== undefined,
        noShell: Boolean(session.explainer),
        noQuestions: unattended,
        effort: options.effort,
        fast: options.fast,
        toolApprovals: ctx.store.state.settings.toolApprovals,
        codexAutoReview: ctx.store.state.settings.codexAutoReview,
        korevCli: target.korevCli,
        resumeId: session.agentSessionId,
        fork: session.forkOnNextTurn,
        newSessionId: ctx.deps.newId(),
        systemPrompt: target.systemPrompt,
        addDirs: target.addDirs,
      };
      grant = target.korevCli
        ? ctx.agentAccess.grant(session.id, target.env.PATH)
        : null;
      const env = await claudeAccountEnv(
        ctx.claudeTokens,
        target.env,
        claudeAccount,
      );
      const process = spawnAgent(agent.binary, agent.args(request), {
        cwd: target.cwd,
        wrapper,
        env: { ...env, ...grant?.env, KOREV_SESSION_ID: session.id },
        onLine: (line) => {
          sinceSave += handleLine(
            session,
            items,
            turn,
            turnParser,
            target.cwd,
            line,
          );
          if (sinceSave < SAVE_EVERY_ITEMS) return;
          sinceSave = 0;
          persist(session.id, items);
        },
      });
      turn.process = process;
      if (turn.stopRequested) process.stop();
      process.write(agent.prompt(request, prompt));
      if (agent.input === 'stream-json') turn.written = 1;
      else process.closeInput();
      const exit = await process.done;
      turn.isFinishing = true;
      if (exit.stopped) notice('Stopped');
      else if (exit.exitCode !== 0 && !turnResult(items, turn)) {
        notice(
          exit.stderr.trim().slice(-STDERR_TAIL_CHARS) ||
            `${agent.binary} exited with code ${exit.exitCode}`,
        );
      }
    } catch (error) {
      notice(turn.stopRequested ? 'Stopped' : errorMessage(error));
    } finally {
      grant?.revoke();
      const startedSession = parser?.sessionId() ?? null;
      if (startedSession) {
        session.agentSessionId = startedSession;
        session.forkOnNextTurn = false;
      }
      expirePermissions(session.id, items, turn);
      const usage = parser
        ? await recordUsage(session, items, turn, parser, limitsKey)
        : null;
      const files = await recordTurnChanges(session.id, items, turn);
      turns.delete(session.id);
      finishTurn(turn.owner, session, items, turn, files, usage);
      track(sendQueued(session.id, options));
    }
  }

  function isArchived(sessionId: string) {
    const { owner } = locate(sessionId);
    const holder = owner.kind === 'workspace' ? owner.workspace : owner.ask;
    return Boolean(holder.archivedAt);
  }

  function isHeld(sessionId: string) {
    const { owner } = locate(sessionId);
    return owner.kind === 'workspace' && loop.holdsTurn(owner.workspace.id);
  }

  function canStartTurn(sessionId: string) {
    return (
      !closing &&
      !turns.has(sessionId) &&
      !isArchived(sessionId) &&
      !isHeld(sessionId)
    );
  }

  function track(task: Promise<void>) {
    running.add(task);
    void task.finally(() => running.delete(task));
  }

  async function sendQueued(sessionId: string, options: SendOptions) {
    const items = await transcript(sessionId);
    const queued = items.filter(isQueued);
    if (!queued.length || !canStartTurn(sessionId)) return;
    const { owner } = locate(sessionId);
    const start =
      owner.kind === 'workspace'
        ? await createCheckpoint(ctx.git, owner.workspace.path).catch(
            () => null,
          )
        : null;
    if (!canStartTurn(sessionId)) return;
    for (const item of queued)
      upsert(sessionId, items, { ...item, queued: false });
    const text = queued.map((item) => item.text).join('\n\n');
    startTurn(sessionId, items, { ...options, text }, start);
  }

  async function recordUsage(
    session: ChatSession,
    items: ChatItem[],
    turn: ActiveTurn,
    parser: TurnParser,
    limitsKey: string,
  ) {
    const usage = await AGENTS[session.agent]
      .usage(parser, ctx.deps.env)
      .catch(() => null);
    if (!usage) return null;
    const result = turnResult(items, turn);
    if (result && usage.context)
      upsert(session.id, items, { ...result, context: usage.context });
    ctx.planLimits[limitsKey] = mergeLimits(
      ctx.planLimits[limitsKey] ?? [],
      usage.limits,
    );
    return usage;
  }

  async function recordTurnChanges(
    sessionId: string,
    items: ChatItem[],
    turn: ActiveTurn,
  ): Promise<FileChange[] | undefined> {
    if (turn.owner.kind !== 'workspace' || !turn.start) return undefined;
    const { workspace } = turn.owner;
    const result = turnResult(items, turn);
    if (!result) return undefined;
    try {
      const end = await createCheckpoint(ctx.git, workspace.path);
      if (!end) return undefined;
      const range = { from: turn.start.snapshot, to: end.snapshot };
      const files = await rangeFiles(ctx.git, workspace.path, range);
      if (files.length)
        upsert(sessionId, items, { ...result, turn: { range, files } });
      return files;
    } catch {
      return undefined;
    }
  }

  function startTurn(
    sessionId: string,
    items: ChatItem[],
    options: SendOptions,
    start: Checkpoint | null,
  ) {
    const { owner, session } = locate(sessionId);
    const turn: ActiveTurn = {
      id: ctx.deps.newId().slice(0, 8),
      owner,
      process: null,
      stopRequested: false,
      stopping: new AbortController(),
      written: 0,
      acknowledged: 0,
      backgroundTasks: 0,
      onlyWaitsInBackground: false,
      unread: new Set(),
      permissions: new Map(),
      start,
      startedAt: ctx.deps.now().toISOString(),
      resumedId: session.agentSessionId,
      isFinishing: false,
      ended: Promise.resolve(),
    };
    turns.set(sessionId, turn);
    ctx.runningSessions.add(sessionId);
    refreshStatus(owner);
    ctx.store.save();
    ctx.emitState();
    turn.ended = runTurn(session, options, items, turn);
    track(turn.ended);
  }

  function steer(
    sessionId: string,
    items: ChatItem[],
    turn: ActiveTurn,
    message: Pick<SendOptions, 'text' | 'fromKorev'>,
  ): boolean {
    const { session } = locate(sessionId);
    const process = turn.process;
    if (AGENTS[session.agent].input !== 'stream-json' || !process?.inputOpen())
      return false;
    const item = userItem(message.text, message.fromKorev);
    process.write(claudeUserMessage(message.text, item.id));
    turn.written += 1;
    setOnlyWaitsInBackground(turn, false);
    turn.unread.add(item.id);
    upsert(sessionId, items, { ...item, unread: true });
    return true;
  }

  function setOnlyWaitsInBackground(turn: ActiveTurn, onlyWaits: boolean) {
    if (turn.onlyWaitsInBackground === onlyWaits) return;
    turn.onlyWaitsInBackground = onlyWaits;
    ctx.emitState();
  }

  function markRead(
    sessionId: string,
    items: ChatItem[],
    turn: ActiveTurn,
    itemIds: string[],
  ) {
    for (const id of itemIds) {
      const item = items.find((entry) => entry.id === id);
      if (turn.unread.delete(id) && item?.kind === 'user')
        upsert(sessionId, items, { ...item, unread: false });
    }
  }

  function steerQueued(sessionId: string, items: ChatItem[], turn: ActiveTurn) {
    if (turn.stopRequested || isHeld(sessionId)) return;
    for (const item of items.filter(isQueued))
      if (steer(sessionId, items, turn, item))
        removeItem(sessionId, items, item);
  }

  function queuesUserMessage(options: SendOptions, turn: ActiveTurn) {
    return (
      !options.fromKorev &&
      !turn.onlyWaitsInBackground &&
      ctx.store.state.settings.queueWhileRunning
    );
  }

  function findQueued(items: ChatItem[], itemId: string) {
    return items.filter(isQueued).find((item) => item.id === itemId) ?? null;
  }

  function removeItem(sessionId: string, items: ChatItem[], item: ChatItem) {
    items.splice(items.indexOf(item), 1);
    persist(sessionId, items);
    ctx.deps.emit('chat', { sessionId, item, removed: true });
  }

  function sessionOptions(session: ChatSession): SendOptions {
    const { agent, model, effort, fast, planMode } = session;
    return { text: '', agent, model, effort, fast, planMode };
  }

  async function sendQueuedNow(
    sessionId: string,
    itemId: string,
  ): Promise<Result> {
    const items = await transcript(sessionId);
    const queued = findQueued(items, itemId);
    if (!queued) return { ok: false, message: NOT_QUEUED_MESSAGE };
    if (isHeld(sessionId)) return { ok: false, message: PAUSED_MESSAGE };
    const turn = turns.get(sessionId);
    if (!turn)
      track(sendQueued(sessionId, sessionOptions(locate(sessionId).session)));
    else if (steer(sessionId, items, turn, queued))
      removeItem(sessionId, items, queued);
    else stop(sessionId);
    return { ok: true, value: undefined };
  }

  async function removeQueued(
    sessionId: string,
    itemId: string,
  ): Promise<Result> {
    const items = await transcript(sessionId);
    const queued = findQueued(items, itemId);
    if (!queued) return { ok: false, message: NOT_QUEUED_MESSAGE };
    removeItem(sessionId, items, queued);
    return { ok: true, value: undefined };
  }

  function sendPlanFeedback(
    sessionId: string,
    items: ChatItem[],
    planId: string,
    text: string,
  ): Result {
    return answerWithMessage(sessionId, items, planId, text, {
      allow: false,
      message: text,
    });
  }

  function replyToQuestion(
    sessionId: string,
    items: ChatItem[],
    questionId: string,
    options: SendOptions,
  ): Result {
    const item = items.find((entry) => entry.id === questionId);
    const questions = item?.kind === 'permission' ? item.questions : null;
    const response = questions
      ? replyToQuestions(questions, options.answers ?? {}, options.text)
      : null;
    if (!response) return { ok: false, message: NOT_WAITING_MESSAGE };
    return answerWithMessage(
      sessionId,
      items,
      questionId,
      options.text,
      response,
    );
  }

  function answerWaitingRequest(
    sessionId: string,
    items: ChatItem[],
    options: SendOptions,
  ): Result | null {
    const planId = waitingRequestId(sessionId, PLAN_TOOL);
    if (planId) return sendPlanFeedback(sessionId, items, planId, options.text);
    const questionId = waitingRequestId(sessionId, QUESTION_TOOL);
    return questionId
      ? replyToQuestion(sessionId, items, questionId, options)
      : null;
  }

  function answerWithMessage(
    sessionId: string,
    items: ChatItem[],
    itemId: string,
    text: string,
    response: PermissionResponse,
  ): Result {
    const answered = respondPermission(sessionId, itemId, response);
    if (answered.ok && text.trim()) upsert(sessionId, items, userItem(text));
    return answered;
  }

  function queue(sessionId: string, items: ChatItem[], options: SendOptions) {
    upsert(sessionId, items, {
      ...userItem(options.text, options.fromKorev),
      queued: true,
    });
  }

  function userItem(text: string, fromKorev = false): UserItem {
    return {
      id: ctx.deps.newId(),
      kind: 'user',
      text,
      at: ctx.deps.now().toISOString(),
      checkpoint: null,
      ...(fromKorev && { fromKorev }),
    };
  }

  function withSupportedEffort(
    options: SendOptions,
    session: ChatSession,
  ): SendOptions {
    const account = chatClaudeAccount(
      { agent: options.agent, claudeAccount: session.claudeAccount },
      ctx.store.state.settings,
    );
    const models = ctx.agentModels(options.agent, account);
    if (!models.length) return options;
    return {
      ...options,
      effort: supportedEffort(
        options.agent,
        models,
        options.model,
        options.effort,
      ),
    };
  }

  async function send(
    sessionId: string,
    requested: SendOptions,
  ): Promise<Result> {
    const { owner, session } = locate(sessionId);
    if (requested.claudeAccount !== undefined)
      session.claudeAccount = requested.claudeAccount;
    const options = withSupportedEffort(requested, session);
    const workspace = owner.kind === 'workspace' ? owner.workspace : null;
    if (workspace?.archivedAt)
      return { ok: false, message: 'Workspace is archived' };
    const items = await transcript(sessionId);
    const active = turns.get(sessionId);
    if (active) {
      const answered = options.fromKorev
        ? null
        : answerWaitingRequest(sessionId, items, options);
      if (answered) return answered;
      if (!options.fromKorev) loop.userSent(sessionId);
      if (
        active.stopRequested ||
        queuesUserMessage(options, active) ||
        !steer(sessionId, items, active, options)
      )
        queue(sessionId, items, options);
      return { ok: true, value: undefined };
    }
    if (!options.fromKorev) loop.userSent(sessionId);
    const firstMessage = !items.some((item) => item.kind === 'user');
    const message = userItem(options.text, options.fromKorev);
    upsert(sessionId, items, message);
    const checkpoint = workspace
      ? await createCheckpoint(ctx.git, workspace.path).catch(() => null)
      : null;
    if (checkpoint) upsert(sessionId, items, { ...message, checkpoint });
    touch(owner);
    if (workspace) workspace.awaitsLane = false;
    const untitled = isUntitled(session);
    if (untitled) session.title = titleFrom(options.text);
    switchAgent(session, options.agent);
    session.model = options.model;
    session.effort = options.effort;
    session.fast = options.fast;
    const waits = isHeld(sessionId) || turns.has(sessionId);
    const keepsPlanMode = waits && options.fromKorev && !firstMessage;
    if (!keepsPlanMode) session.planMode = options.planMode;
    if (waits) {
      upsert(sessionId, items, { ...message, queued: true });
      persist(sessionId, items);
      ctx.store.save();
      ctx.emitState();
    } else startTurn(sessionId, items, options, checkpoint);
    if (workspace && firstMessage && session === workspace.sessions[0]) {
      ctx.background(autoRenameBranch(workspace, session, options.text));
    }
    if (firstMessage && untitled && namesWithHaiku(owner)) {
      void autoTitle(session, options.text);
    }
    return { ok: true, value: undefined };
  }

  function namesWithHaiku(owner: Owner) {
    return owner.kind === 'ask' || ctx.store.state.settings.autoRenameBranches;
  }

  function isPlaceholderBranch(workspace: Workspace) {
    return (
      isUntitledName(workspace.name) &&
      workspace.branch.split('/').at(-1) === workspace.name
    );
  }

  async function autoRenameBranch(
    workspace: Workspace,
    session: ChatSession,
    text: string,
  ) {
    if (
      !ctx.store.state.settings.autoRenameBranches ||
      !isPlaceholderBranch(workspace)
    )
      return;
    try {
      const repo = ctx.repo(workspace.repoId);
      const suggestion = await suggestName(
        ctx,
        text,
        await renameBranchPrompt(ctx, repo),
        chatClaudeAccount(session, ctx.store.state.settings),
      );
      if (!suggestion || !isPlaceholderBranch(workspace)) return;
      if (await hasUpstream(ctx.git, workspace.path)) return;
      const prefix = workspace.branch.split('/').slice(0, -1).join('/');
      const next = prefix ? `${prefix}/${suggestion}` : suggestion;
      if (await branchExists(ctx.git, repo.path, next)) return;
      await renameBranch(ctx.git, workspace.path, workspace.branch, next);
      workspace.branch = next;
      ctx.store.save();
      ctx.emitState();
    } catch {
      return;
    }
  }

  async function autoTitle(session: ChatSession, text: string) {
    const placeholder = session.title;
    const suggestion = await suggestTitle(
      ctx,
      text,
      chatClaudeAccount(session, ctx.store.state.settings),
    );
    if (!suggestion || session.title !== placeholder) return;
    session.title = titleFrom(suggestion);
    ctx.store.save();
    ctx.emitState();
  }

  function stop(sessionId: string) {
    const turn = turns.get(sessionId);
    if (!turn) return;
    turn.stopRequested = true;
    turn.stopping.abort();
    turn.process?.stop();
  }

  function pauseTurn(sessionId: string): keyof PausedTurns | null {
    const turn = turns.get(sessionId);
    if (!turn || turn.isFinishing || turn.stopRequested) return null;
    if (turn.permissions.size) return 'waiting';
    queueUnanswered(sessionId);
    stop(sessionId);
    return 'stopped';
  }

  function queueUnanswered(sessionId: string) {
    const items = transcripts.get(sessionId) ?? [];
    const answered = items.findLastIndex((item) => item.kind !== 'user');
    for (const item of items.slice(answered + 1))
      if (item.kind === 'user')
        upsert(sessionId, items, { ...item, queued: true, unread: false });
  }

  async function continueHeld(sessionId: string, text: string | null) {
    const items = await transcript(sessionId);
    const options = sessionOptions(locate(sessionId).session);
    const [firstHeld] = items.filter(
      (item) => item.kind === 'user' && item.queued,
    );
    if (
      firstHeld?.kind === 'user' &&
      firstHeld.text.startsWith(SLASH_COMMAND_PREFIX)
    )
      await sendQueued(sessionId, options);
    if (text) queue(sessionId, items, { ...options, text, fromKorev: true });
    await sendQueued(sessionId, options);
  }

  function nextModeAfterPlan(): string {
    return ctx.store.state.settings.toolApprovals
      ? 'default'
      : 'bypassPermissions';
  }

  function pendingPermission(sessionId: string, itemId: string) {
    const turn = turns.get(sessionId);
    const request = turn?.permissions.get(itemId);
    const items = transcripts.get(sessionId);
    const item = items?.find((entry) => entry.id === itemId);
    if (!turn?.process || !request || !items || item?.kind !== 'permission')
      return null;
    return { turn, request, items, item };
  }

  function resolvePermission(
    sessionId: string,
    pending: NonNullable<ReturnType<typeof pendingPermission>>,
    body: Record<string, unknown>,
    status: PermissionStatus,
  ) {
    const { turn, request, items, item } = pending;
    answerControl(turn, request, body);
    turn.permissions.delete(item.id);
    upsert(sessionId, items, { ...item, status });
    refreshStatus(turn.owner);
    ctx.emitState();
  }

  function respondPermission(
    sessionId: string,
    itemId: string,
    response: PermissionResponse,
  ): Result {
    const pending = pendingPermission(sessionId, itemId);
    if (!pending) return { ok: false, message: NOT_WAITING_MESSAGE };
    if (isHeld(sessionId)) return { ok: false, message: PAUSED_MESSAGE };
    const { request } = pending;
    const body = response.allow
      ? allowResponse(
          withLanesElsewhere(request, response.lanes),
          response.answers,
          nextModeAfterPlan(),
        )
      : denyResponse(response.message?.trim() || DENIED_MESSAGE);
    if (response.allow && request.tool === PLAN_TOOL) {
      locate(sessionId).session.planMode = false;
      ctx.store.save();
    }
    resolvePermission(
      sessionId,
      pending,
      body,
      response.allow ? 'allowed' : 'denied',
    );
    return { ok: true, value: undefined };
  }

  function waitingRequestId(
    sessionId: string,
    tool: string,
  ): string | undefined {
    const permissions = turns.get(sessionId)?.permissions ?? new Map();
    return Array.from(permissions).find(
      ([, request]) => request.tool === tool,
    )?.[0];
  }

  function handoffPlan(sessionId: string): Result<string> {
    const itemId = waitingRequestId(sessionId, PLAN_TOOL);
    const pending = itemId ? pendingPermission(sessionId, itemId) : null;
    if (pending?.item.plan == null)
      return { ok: false, message: NO_PLAN_WAITING_MESSAGE };
    if (isHeld(sessionId)) return { ok: false, message: PAUSED_MESSAGE };
    resolvePermission(
      sessionId,
      pending,
      denyResponse(HANDOFF_MESSAGE),
      'handed-off',
    );
    return { ok: true, value: pending.item.plan };
  }

  async function restoreFiles(
    owner: Owner,
    checkpoint: Checkpoint | null,
  ): Promise<string | null> {
    if (owner.kind === 'ask') return null;
    if (!checkpoint) return 'No checkpoint for this message';
    try {
      await restoreCheckpoint(ctx.git, owner.workspace.path, checkpoint);
      return null;
    } catch (error) {
      return errorMessage(error);
    }
  }

  async function revert(
    sessionId: string,
    itemId: string,
  ): Promise<Result<string>> {
    const { owner, session } = locate(sessionId);
    if (turns.has(sessionId))
      return { ok: false, message: 'Stop the agent first' };
    const items = await transcript(sessionId);
    const target = items.find((item) => item.id === itemId);
    if (target?.kind !== 'user')
      return { ok: false, message: 'Message not found' };
    const problem = await restoreFiles(owner, target.checkpoint);
    if (problem) return { ok: false, message: problem };
    items.splice(items.indexOf(target));
    session.agentSessionId = null;
    persist(sessionId, items);
    ctx.store.save();
    ctx.emitState();
    if (owner.kind === 'workspace')
      ctx.background(refreshStats(ctx, owner.workspace));
    return { ok: true, value: target.text };
  }

  async function searchText(sessionId: string): Promise<string> {
    const live = transcripts.get(sessionId);
    if (live) return conversationText(live);
    const cached = searchTexts.get(sessionId);
    if (cached !== undefined) return cached;
    const text = conversationText(await ctx.store.loadTranscript(sessionId));
    searchTexts.set(sessionId, text);
    return text;
  }

  async function search(query: string): Promise<ChatMatch[]> {
    const needle = query.trim();
    if (!needle) return [];
    const pattern = searchPattern(needle);
    const { workspaces, askChats } = ctx.store.state;
    const threads = [
      ...workspaces.flatMap((workspace) =>
        workspace.sessions.map((session) => ({
          session,
          owner: { kind: 'workspace' as const, id: workspace.id },
        })),
      ),
      ...askChats.map((ask) => ({
        session: ask.session,
        owner: { kind: 'ask' as const, id: ask.id },
      })),
    ].sort((a, b) => b.session.createdAt.localeCompare(a.session.createdAt));
    const matches = await Promise.all(
      threads.map(async ({ session, owner }): Promise<ChatMatch | null> => {
        const text = `${session.title}\n\n${await searchText(session.id)}`;
        const snippet = matchSnippet(text, pattern);
        return snippet
          ? { sessionId: session.id, owner, title: session.title, snippet }
          : null;
      }),
    );
    return matches.filter((match) => match !== null).slice(0, CHAT_MATCH_LIMIT);
  }

  async function seed(sessionId: string, history: ChatItem[]) {
    const items = await transcript(sessionId);
    for (const item of history) upsert(sessionId, items, item);
    persist(sessionId, items);
  }

  return {
    transcript,
    isRunning: (sessionId) => turns.has(sessionId),
    waitingSessions: () =>
      [...turns].filter(([, turn]) => turn.permissions.size).map(([id]) => id),
    backgroundSessions: () =>
      [...turns]
        .filter(([, turn]) => turn.onlyWaitsInBackground)
        .map(([id]) => id),
    send,
    seed,
    stop,
    pauseTurn,
    turnEnded: async (sessionId) => turns.get(sessionId)?.ended,
    continueHeld,
    sendQueuedNow,
    removeQueued,
    stopWorkspace: (workspace) =>
      workspace.sessions.forEach((session) => stop(session.id)),
    refreshWorkspaceStatus: (workspace) =>
      refreshStatus({ kind: 'workspace', workspace }),
    respondPermission,
    handoffPlan,
    revert,
    async shutdown() {
      closing = true;
      for (const sessionId of turns.keys()) stop(sessionId);
      while (running.size) await Promise.allSettled(running);
    },
    search,
    alert: (workspace, sessionId, body, attention) =>
      alertUser(
        { kind: 'workspace', workspace },
        sessionId,
        AGENT_FINISHED_TITLE,
        `${workspaceLabel(workspace)}: ${body}`,
        attention,
      ),
    async forget(sessionId) {
      stop(sessionId);
      transcripts.delete(sessionId);
      searchTexts.delete(sessionId);
      await ctx.store.removeSession(sessionId);
    },
  };
}
