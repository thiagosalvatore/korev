import type { TeamSync } from './team-sync';
import type { ExplainerRef } from './explainer';
import type { RepoLayer, RepoSettingKey } from './repo-settings';
import type { AutoTeamChoices, Team, TeamCheckTime } from './teams';

export type AgentKind = 'claude' | 'codex' | 'opencode' | 'antigravity';

export const AGENT_KINDS: readonly AgentKind[] = [
  'claude',
  'codex',
  'opencode',
  'antigravity',
];

export const AGENT_LABELS: Record<AgentKind, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  opencode: 'opencode',
  antigravity: 'Antigravity',
};

export interface AgentFeatures {
  interactive: boolean;
  fast: boolean;
}

export const AGENT_FEATURES: Record<AgentKind, AgentFeatures> = {
  claude: { interactive: true, fast: true },
  codex: { interactive: false, fast: true },
  opencode: { interactive: false, fast: false },
  antigravity: { interactive: false, fast: false },
};

export const STOP_BEFORE_SWITCHING =
  'Stop the agent before switching to another one';

export interface AgentModel {
  id: string;
  label: string;
  efforts?: readonly string[];
}

export interface ModelChoice extends AgentModel {
  agent: AgentKind;
}

export const EFFORT_LEVELS: Record<AgentKind, readonly string[]> = {
  claude: ['low', 'medium', 'high', 'xhigh', 'max'],
  codex: ['low', 'medium', 'high', 'xhigh', 'max'],
  opencode: [],
  antigravity: [],
};

export const DEFAULT_EFFORT: Record<AgentKind, string> = {
  claude: 'high',
  codex: 'medium',
  opencode: '',
  antigravity: 'high',
};

export function effortLevels(
  agent: AgentKind,
  models: readonly AgentModel[],
  modelId: string,
): readonly string[] {
  const model = models.find((entry) => entry.id === modelId);
  return model?.efforts?.length ? model.efforts : EFFORT_LEVELS[agent];
}

export function supportedEffort(
  agent: AgentKind,
  models: readonly AgentModel[],
  modelId: string,
  effort: string,
): string {
  const levels = effortLevels(agent, models, modelId);
  if (!levels.length) return '';
  return levels.includes(effort) ? effort : DEFAULT_EFFORT[agent];
}

export const CLAUDE_MODELS: AgentModel[] = [
  { id: 'claude-opus-5-5', label: 'Opus 5.5' },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' },
  { id: 'claude-fable-5-2', label: 'Fable 5.2' },
  { id: 'claude-fable-5-1', label: 'Fable 5.1' },
  { id: 'claude-haiku-4-5', label: 'Haiku 4.5' },
];

export type ThemePreference = 'system' | 'light' | 'dark';

export type DarkTheme = 'korev' | 'graphite' | 'midnight' | 'warm';

export type LightTheme = 'korev' | 'neutral' | 'warm';

export type EditorId =
  | 'cursor'
  | 'vscode'
  | 'zed'
  | 'xcode'
  | 'terminal'
  | 'iterm'
  | 'ghostty'
  | 'warp'
  | 'finder';

export interface EditorApp {
  id: EditorId;
  label: string;
}

export interface AppRunScript {
  name: string;
  command: string;
}

export interface RepoScripts {
  setup: string;
  run: AppRunScript[];
  archive: string;
  runMode: 'concurrent' | 'nonconcurrent';
}

export const EMPTY_SCRIPTS: RepoScripts = {
  setup: '',
  run: [],
  archive: '',
  runMode: 'concurrent',
};

export const SINGLE_RUN_SCRIPT_NAME = 'run';

export function runScriptsFromText(run: unknown): AppRunScript[] {
  if (Array.isArray(run)) return run as AppRunScript[];
  return typeof run === 'string' && run.trim()
    ? [{ name: SINGLE_RUN_SCRIPT_NAME, command: run }]
    : [];
}

export type PromptKind =
  | 'general'
  | 'code_review'
  | 'create_pr'
  | 'fix_errors'
  | 'resolve_merge_conflicts'
  | 'rename_branch'
  | 'address_review';

export type RepoPrompts = Partial<Record<PromptKind, string>>;

export interface Skill {
  name: string;
  agents: AgentKind[];
}

export interface RunScript {
  id: string;
  command: string;
  cwd: string | null;
  isDefault: boolean;
}

export interface PreviewUrl {
  name: string;
  url: string;
}

export interface BranchPrefix {
  type: 'github' | 'none' | 'custom';
  value: string;
}

export interface RepoGitSettings {
  archiveOnMerge?: boolean;
  deleteBranchOnArchive?: boolean;
  branchPrefix?: BranchPrefix;
}

export const REPO_CHECK_TIMES = ['each-task', 'before-pr'] as const;
export type RepoCheckTime = (typeof REPO_CHECK_TIMES)[number];

export interface RepoCheck {
  name: string;
  run: string;
  when: RepoCheckTime;
}

export interface TriedCheck {
  state: 'passed' | 'failed' | 'not-finished';
  output: string;
}

export interface FoundCheck extends RepoCheck {
  file: string;
  inCi: boolean;
}

export interface FoundChecks {
  read: string[];
  checks: FoundCheck[];
  leftOut: string[];
}

export interface RepoConfig {
  setup: string;
  archive: string;
  runMode: RepoScripts['runMode'];
  runScripts: RunScript[];
  autoRunAfterSetup: boolean;
  previewUrls: PreviewUrl[];
  fileIncludeGlobs: string | null;
  environment: Record<string, string>;
  prompts: RepoPrompts;
  archiveOnMerge: boolean;
  deleteBranchOnArchive: boolean;
  branchPrefix: BranchPrefix;
  spotlightTesting: boolean;
  agentReview: boolean;
  check: string;
  checks: RepoCheck[];
  worktreePoolSize: number;
  sources: Record<RepoSettingKey, RepoLayer>;
}

export interface Repo {
  id: string;
  name: string;
  path: string;
  defaultBranch: string;
  scripts: RepoScripts;
  spotlightTesting?: boolean;
  agentReview?: boolean;
  check?: string;
  checks?: RepoCheck[];
  prompts?: RepoPrompts;
  fileIncludeGlobs?: string;
  worktreePoolSize?: number;
  environment?: Record<string, string>;
  previewUrls?: PreviewUrl[];
  autoRunAfterSetup?: boolean;
  git?: RepoGitSettings;
  baseWorktreePort?: number;
  folderId?: string | null;
}

export const DEFAULT_INCLUDE_GLOBS = '.env*';

export interface RepoFolder {
  id: string;
  name: string;
}

export interface WorkspaceFolder {
  id: string;
  repoId: string | null;
  name: string;
  forLanes?: boolean;
}

export type WorkspaceSource =
  | { kind: 'new'; baseBranch: string | null }
  | { kind: 'branch'; branch: string }
  | { kind: 'worktree'; path: string; branch: string; baseBranch: string }
  | PullRequestSource
  | { kind: 'issue'; number: number; title: string };

export interface PullRequestSource {
  kind: 'pr';
  number: number;
  branch: string;
  baseBranch: string;
}

export interface PullRequestSummary {
  number: number;
  title: string;
  headRefName: string;
  baseRefName: string;
  author: string;
  isDraft: boolean;
}

export type InboxReason = 'review-requested' | 'authored';

export interface InboxPullRequest {
  repoId: string;
  reason: InboxReason;
  number: number;
  title: string;
  url: string;
  author: string;
  isDraft: boolean;
  headRefName: string;
  baseRefName: string;
  createdAt: string;
  updatedAt: string;
  reviewDecision: PrStatus['reviewDecision'];
  mergeable: PrStatus['mergeable'];
  checks: Exclude<CheckState, 'skipped'> | null;
  unresolvedThreads: number;
  hasApproval: boolean;
  requestedAsCodeOwner: boolean;
  additions?: number;
  deletions?: number;
}

export interface PullRequestDetails {
  repoId: string;
  number: number;
  url: string;
  title: string;
  author: string;
  body: string;
  state: PrStatus['state'];
  isDraft: boolean;
  headRefOid: string;
  headRefName: string;
  baseRefName: string;
  patch: string;
  patchError: string | null;
  threads: PrThread[];
  isYours: boolean;
  yourReview: YourReview | null;
}

export interface YourReview {
  id: string;
  state: string;
  commitOid: string;
}

export const INBOX_GROUPS: {
  reason: InboxReason;
  title: string;
  empty: string;
}[] = [
  {
    reason: 'review-requested',
    title: 'Waiting for your review',
    empty: 'Nobody is waiting for your review.',
  },
  {
    reason: 'authored',
    title: 'Opened by you',
    empty: 'You have no open pull requests.',
  },
];

export interface InboxStatus {
  label: string;
  tone: 'neutral' | 'success' | 'warning' | 'danger';
}

const INBOX_STATUSES: (InboxStatus & {
  shows(pr: InboxPullRequest): boolean;
})[] = [
  {
    label: 'Conflicts',
    tone: 'danger',
    shows: (pr) => pr.mergeable === 'CONFLICTING',
  },
  {
    label: 'Checks failing',
    tone: 'danger',
    shows: (pr) => pr.checks === 'failure',
  },
  {
    label: 'Changes requested',
    tone: 'warning',
    shows: (pr) => pr.reviewDecision === 'CHANGES_REQUESTED',
  },
  {
    label: 'Checks running',
    tone: 'warning',
    shows: (pr) => pr.checks === 'pending',
  },
  { label: 'Draft', tone: 'neutral', shows: (pr) => pr.isDraft },
  {
    label: 'Approved',
    tone: 'success',
    shows: (pr) => pr.reviewDecision === 'APPROVED',
  },
];

export function inboxStatuses(pr: InboxPullRequest): InboxStatus[] {
  return INBOX_STATUSES.filter((status) => status.shows(pr)).map(
    ({ label, tone }) => ({ label, tone }),
  );
}

export const INBOX_STATUS_LABELS = INBOX_STATUSES.map(({ label }) => label);

const READY_STATUS: InboxStatus = { label: 'Ready', tone: 'success' };

export function primaryStatus(pr: InboxPullRequest): InboxStatus {
  return (
    inboxStatuses(pr).find((status) => status.tone !== 'success') ??
    READY_STATUS
  );
}

function needsAttention(pr: InboxPullRequest): boolean {
  return (
    pr.checks === 'failure' ||
    pr.mergeable === 'CONFLICTING' ||
    pr.reviewDecision === 'CHANGES_REQUESTED' ||
    pr.unresolvedThreads > 0
  );
}

function readyToMerge(pr: InboxPullRequest): boolean {
  return (
    !pr.isDraft &&
    pr.mergeable !== 'CONFLICTING' &&
    pr.checks !== 'failure' &&
    pr.checks !== 'pending' &&
    pr.reviewDecision !== 'CHANGES_REQUESTED' &&
    pr.reviewDecision !== 'REVIEW_REQUIRED'
  );
}

function needsYourReview(pr: InboxPullRequest): boolean {
  if (pr.reason !== 'review-requested') return false;
  const codeOwnerReviewRequired =
    pr.requestedAsCodeOwner && pr.reviewDecision === 'REVIEW_REQUIRED';
  return !pr.hasApproval || codeOwnerReviewRequired;
}

const isMine = (pr: InboxPullRequest) => pr.reason === 'authored';

export type InboxViewId = 'all' | 'review' | 'attention' | 'ready' | 'mine';

export const INBOX_VIEWS: {
  id: InboxViewId;
  label: string;
  empty: string;
  matches(pr: InboxPullRequest): boolean;
}[] = [
  {
    id: 'all',
    label: 'All',
    empty: 'No open pull requests.',
    matches: () => true,
  },
  {
    id: 'review',
    label: 'Needs review',
    empty: 'Nobody is waiting for your review.',
    matches: needsYourReview,
  },
  {
    id: 'attention',
    label: 'Needs attention',
    empty: 'None of your pull requests need you right now.',
    matches: (pr) => isMine(pr) && needsAttention(pr),
  },
  {
    id: 'ready',
    label: 'Ready to merge',
    empty: 'None of your pull requests are ready to merge.',
    matches: (pr) => isMine(pr) && readyToMerge(pr),
  },
  {
    id: 'mine',
    label: 'Mine',
    empty: 'You have no open pull requests.',
    matches: isMine,
  },
];

export interface InboxRow {
  pr: InboxPullRequest;
  depth: number;
  stackSize: number | null;
}

function branchKey(repoId: string, branch: string): string {
  return `${repoId}:${branch}`;
}

function stackParents(prs: InboxPullRequest[]) {
  const byHead = new Map(
    prs.map((pr) => [branchKey(pr.repoId, pr.headRefName), pr]),
  );
  return (pr: InboxPullRequest) =>
    byHead.get(branchKey(pr.repoId, pr.baseRefName));
}

function stackRoot(
  pr: InboxPullRequest,
  parentOf: (pr: InboxPullRequest) => InboxPullRequest | undefined,
): InboxPullRequest {
  const seen = new Set([pr]);
  let root = pr;
  for (
    let parent = parentOf(root);
    parent && !seen.has(parent);
    parent = parentOf(root)
  ) {
    seen.add(parent);
    root = parent;
  }
  return root;
}

export function stackRows(prs: InboxPullRequest[]): InboxRow[] {
  const parentOf = stackParents(prs);
  const children = new Map<InboxPullRequest, InboxPullRequest[]>();
  for (const pr of prs) {
    const parent = parentOf(pr);
    if (parent) children.set(parent, [...(children.get(parent) ?? []), pr]);
  }
  const shown = new Set<InboxPullRequest>();
  const rows: InboxRow[] = [];
  const addTree = (pr: InboxPullRequest, depth: number) => {
    if (shown.has(pr)) return;
    shown.add(pr);
    rows.push({ pr, depth, stackSize: null });
    for (const child of children.get(pr) ?? []) addTree(child, depth + 1);
  };
  for (const pr of prs) {
    const first = rows.length;
    addTree(stackRoot(pr, parentOf), 0);
    const size = rows.length - first;
    if (size > 1) rows[first].stackSize = size;
  }
  return rows;
}

export interface InboxFilter {
  query: string;
  repoId: string | null;
  statuses: string[];
}

export const EMPTY_INBOX_FILTER: InboxFilter = {
  query: '',
  repoId: null,
  statuses: [],
};

const PR_NUMBER_TOKEN = /^#(\d+)$/;

function matchesToken(
  pr: InboxPullRequest,
  token: string,
  repoName: string,
): boolean {
  const numbered = PR_NUMBER_TOKEN.exec(token);
  if (numbered) return pr.number === Number(numbered[1]);
  if (String(pr.number) === token) return true;
  return [pr.title, pr.author, pr.headRefName, repoName].some((field) =>
    field.toLowerCase().includes(token),
  );
}

function hasAnyStatus(pr: InboxPullRequest, statuses: string[]): boolean {
  if (!statuses.length) return true;
  return inboxStatuses(pr).some((status) => statuses.includes(status.label));
}

export function filterInbox(
  prs: InboxPullRequest[],
  filter: InboxFilter,
  repoNames: ReadonlyMap<string, string>,
): InboxPullRequest[] {
  const tokens = filter.query.toLowerCase().split(/\s+/).filter(Boolean);
  return prs.filter(
    (pr) =>
      (!filter.repoId || pr.repoId === filter.repoId) &&
      hasAnyStatus(pr, filter.statuses) &&
      tokens.every((token) =>
        matchesToken(pr, token, repoNames.get(pr.repoId) ?? ''),
      ),
  );
}

export interface IssueSummary {
  number: number;
  title: string;
  body: string;
  url: string;
}

export interface ChatSession {
  id: string;
  title: string;
  agent: AgentKind;
  model: string;
  effort: string;
  fast: boolean;
  planMode: boolean;
  agentSessionId: string | null;
  forkOnNextTurn: boolean;
  createdAt: string;
  claudeAccount?: string | null;
  pendingPlan?: PendingPlan;
  explainer?: ExplainerRef;
  role?: string;
  reportedCost?: { agentSessionId: string; total: number };
}

export interface PendingPlan {
  plan: string;
  from: string;
}

export interface Workspace {
  id: string;
  repoId: string;
  groupId: string | null;
  name: string;
  label: string | null;
  branch: string;
  baseBranch: string;
  path: string;
  port: number;
  createdAt: string;
  archivedAt: string | null;
  archivedWithMission?: boolean;
  restoredAt: string | null;
  archiveSnapshot: Checkpoint | null;
  keepAfterMerge: boolean;
  pausePrReady: boolean;
  keepPrReady: boolean;
  prReadyHandled: string[];
  prProblemsDismissed: string[];
  untrackedPrs: string[];
  awaitsLane: boolean;
  coordinatesLanes?: boolean;
  workflow?: WorkflowState;
  unattended?: boolean;
  goal?: boolean;
  folderId?: string | null;
  team?: string;
  costLimit?: number | null;
  buildsOn?: string[];
  plan?: MissionPlan;
  teamCopy?: Team;
  costUsd?: number;
  costIsPartial?: boolean;
  checkRuns?: CheckRun[];
  merge?: MissionMerge;
  pause?: MissionPause;
  sessions: ChatSession[];
  prs: TrackedPr[];
}

export type PauseReason = 'you' | 'cost-limit' | 'stopped-at-limit';

export interface MissionPause {
  by: PauseReason;
  at: string;
  stopped: string[];
  waiting: string[];
}

export type CheckRunState =
  | 'running'
  | 'passed'
  | 'warned'
  | 'failed'
  | 'cancelled';

export interface CheckRun {
  id: string;
  name: string;
  command: string;
  when: TeamCheckTime;
  state: CheckRunState;
  commit: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export type MergingPrState = 'waiting' | 'merging' | 'queued' | 'merged';

export interface MergingPr {
  workspaceId: string;
  repoId: string;
  number: number;
  url: string;
  title: string;
  headRefName: string;
  headRefOid: string;
  baseRefName: string;
  stacked: boolean;
  state: MergingPrState;
}

export interface MissionMerge {
  prs: MergingPr[];
  stoppedAt: string | null;
  error: string | null;
}

export interface PlannedTask {
  id: string;
  title: string;
  spec: string;
  repoId: string | null;
  role: string | null;
  after: string[];
  doneWhen: string[];
}

export interface MissionPlan {
  tasks: PlannedTask[];
  approvedAt: string | null;
  id?: string;
  runId?: string;
}

export type UnattendedSource = 'cli' | 'automation' | 'new-workspace';

export interface UnattendedTask {
  id: string;
  repoId: string;
  folderId?: string | null;
  prompt: string;
  goal: boolean;
  source: UnattendedSource;
  options?: Omit<SendOptions, 'text' | 'planMode'>;
  baseBranch?: string | null;
  pullRequest?: PullRequestSource & { url: string };
  team?: string;
  problem?: string;
}

export type NewUnattendedTask = Omit<UnattendedTask, 'id'>;

export type WorkflowStage =
  | 'idle'
  | 'continuing'
  | 'checking'
  | 'reviewing'
  | 'fixing'
  | 'opening-pr';

export type WorkflowReasonCode =
  | 'clean'
  | 'findings-left'
  | 'check-failed'
  | 'check-blocked'
  | 'pr-opened'
  | 'pr-not-opened'
  | 'goal-unfinished'
  | 'review-stopped'
  | 'review-failed'
  | 'no-review-block'
  | 'start-failed'
  | 'fix-unfinished'
  | 'send-failed'
  | 'interrupted'
  | 'stopped'
  | 'skipped-no-checkpoint';

export type WorkflowChat = 'builder' | 'review';

export interface WorkflowReason {
  code: WorkflowReasonCode;
  detail?: string;
  chat?: WorkflowChat;
  fixes?: number;
  seen?: boolean;
}

export interface WorkflowState {
  stage: WorkflowStage;
  round: number;
  builderSessionId: string | null;
  reviewSessionId: string | null;
  reason: WorkflowReason | null;
  paused: boolean;
  armed: boolean;
  checkFixes?: number;
  unchecked?: boolean;
  goalTurns?: number;
  opens?: 'draft' | 'ready';
}

export const MAX_REVIEW_ROUNDS = 2;
export const MAX_CHECK_ROUNDS = 3;
export const MAX_GOAL_TURNS = 20;

export type TaskStatus =
  | 'pending'
  | 'dispatched'
  | 'checking'
  | 'completed'
  | 'failed'
  | 'interrupted';

export type TaskState = TaskStatus | 'ready' | 'blocked';

export type TaskOutcome = 'succeeded' | 'failed';

export interface TaskResult {
  outcome: TaskOutcome;
  summary: string;
  files: string[];
}

export interface OrchestrationTask {
  id: string;
  title: string;
  spec: string;
  deps: string[];
  repoId: string | null;
  status: TaskStatus;
  workspaceId: string | null;
  sessionId: string | null;
  result: TaskResult | null;
  role?: string;
  doneWhen?: string[];
  approved?: boolean;
  checkProblem?: string;
}

export interface RunQuestion {
  id: string;
  taskId: string;
  askerSessionId: string;
  question: string;
  options: string[];
  answer: string | null;
}

export interface DecisionGate {
  id: string;
  taskId: string;
  question: string;
  options: string[];
  resolution: string | null;
}

export interface OrchestrationRun {
  id: string;
  coordinatorSessionId: string;
  coordinatorWorkspaceId: string;
  objective: string;
  depth: number;
  parentRunId: string | null;
  tasks: OrchestrationTask[];
  questions: RunQuestion[];
  gates: DecisionGate[];
  wakes: number;
  paused: boolean;
  heldMessages: string[];
  createdAt: string;
  lastTask?: number;
}

export function taskState(
  run: OrchestrationRun,
  task: OrchestrationTask,
): TaskState {
  const gated = run.gates.some(
    (gate) => gate.taskId === task.id && gate.resolution === null,
  );
  if (gated && !taskIsFinished(task)) return 'blocked';
  if (task.status !== 'pending') return task.status;
  const completed = (id: string) =>
    run.tasks.some((other) => other.id === id && other.status === 'completed');
  return task.deps.every(completed) ? 'ready' : 'pending';
}

export function taskIsRunning(task: OrchestrationTask): boolean {
  return task.status === 'dispatched' || task.status === 'checking';
}

export function taskIsFinished(task: OrchestrationTask): boolean {
  return task.status === 'completed' || task.status === 'failed';
}

export function runIsActive(run: OrchestrationRun): boolean {
  return !run.tasks.every(taskIsFinished);
}

export const MAX_WAKES_PER_RUN = 100;

export function pendingDecisions(run: OrchestrationRun) {
  return {
    gates: run.gates.filter((gate) => gate.resolution === null),
    questions: run.questions.filter((question) => question.answer === null),
  };
}

export interface TrackedPr {
  url: string;
  sessionId: string | null;
}

export interface AskChat {
  id: string;
  repoIds: string[];
  session: ChatSession;
  createdAt: string;
  lastMessageAt: string;
  folderId?: string | null;
  automationRun?: AutomationRun;
  reviewOf?: string;
  archivedAt?: string;
  reReview?: ReReview;
  unread?: boolean;
  error?: string;
  korev?: boolean;
  commits?: Record<string, string>;
}

export interface AskFile {
  repoId: string;
  path: string;
  text: string;
}

export interface ReReview {
  headRefOid: string;
  lastReplyAt: string;
  pending: boolean;
}

export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface TimeWindow {
  from: string;
  until: string;
}

export type AutomationSchedule =
  | {
      kind: 'interval';
      minutes: number;
      days: Weekday[];
      window: TimeWindow | null;
    }
  | { kind: 'times'; times: string[]; days: Weekday[] };

export interface AutomationDraft {
  name: string;
  prompt: string;
  schedule: AutomationSchedule;
  repoIds: string[];
  enabled: boolean;
  unattended?: boolean;
  team?: string;
}

export interface Automation extends AutomationDraft {
  id: string;
  createdAt: string;
  lastRunAt: string | null;
  usedKeys: string[];
}

export interface AutomationRun {
  automationId: string;
  workspaceIds: string[];
  notes: string[];
  queued?: number;
  stage?: 'working' | 'opening';
}

export interface Settings {
  theme: ThemePreference;
  darkTheme: DarkTheme;
  lightTheme: LightTheme;
  accentColor: string;
  defaultAgent: AgentKind;
  defaultModels: Record<AgentKind, string>;
  claudeAccounts: ClaudeAccount[];
  claudeAccount: string | null;
  branchPrefix: string;
  workspacesRoot: string;
  defaultEffort: Record<AgentKind, string>;
  defaultPlanMode: boolean;
  defaultTeam: string | null;
  autoTeam: AutoTeamChoices;
  reviewModel: ModelSetting | null;
  explainModel: ModelSetting | null;
  briefingFocus: string;
  briefingLanguage: string;
  autoRenameBranches: boolean;
  queueWhileRunning: boolean;
  chatActivity: ChatActivity;
  deleteBranchOnArchive: boolean;
  archiveOnMerge: boolean;
  archiveReviews: boolean;
  explainReviews: boolean;
  reReviews: ReReviews;
  keepPrsReady: boolean;
  maxUnattended: number;
  createPrWith: CreatePrWith;
  prCheckSeconds: number;
  reviewReplies: ReviewReplies;
  reviewReplyInstructions: string;
  toolApprovals: boolean;
  askFollowsToolApprovals: boolean;
  codexAutoReview: boolean;
  orchestration: boolean;
  loadout: string[];
  snippets: Snippet[];
  editor: EditorId;
  notifications: boolean;
  notificationSound: boolean;
  notificationSoundFile: string;
  keepAwake: boolean;
  keepRunningInBackground: boolean;
  signAgentCommits: boolean;
  remoteAccess: boolean;
  remotePort: number;
  phoneNotificationsUrl: string;
  dictationLanguage: DictationLanguage;
  windowBounds: WindowBounds | null;
  lastSeenVersion: string | null;
}

export type ReReviews = 'off' | 'check' | 'approve';

export type CreatePrWith = 'korev' | 'claude-ship';

export type ChatActivity = 'collapsed' | 'hidden';

export type ReviewReplies = 'none' | 'reply' | 'reply-and-resolve' | 'custom';

export function setKeepsPrReady(
  workspace: Pick<Workspace, 'pausePrReady' | 'keepPrReady'>,
  settings: Pick<Settings, 'keepPrsReady'>,
  keep: boolean,
) {
  if (settings.keepPrsReady) workspace.pausePrReady = !keep;
  else workspace.keepPrReady = keep;
}

export function keepsPrReady(
  workspace: Pick<Workspace, 'pausePrReady' | 'keepPrReady'>,
  settings: Pick<Settings, 'keepPrsReady'>,
): boolean {
  return settings.keepPrsReady
    ? !workspace.pausePrReady
    : workspace.keepPrReady;
}

export function reviewAndExplainModel(
  settings: Pick<Settings, 'reviewModel' | 'explainModel'>,
): ModelSetting | null {
  return settings.reviewModel ?? settings.explainModel;
}

export interface ModelSetting {
  agent: AgentKind;
  model: string;
  effort: string;
  claudeAccount?: string | null;
}

export interface ClaudeAccount {
  id: string;
  name: string;
}

export interface Snippet {
  name: string;
  text: string;
}

export const LOADOUT_SIZE = 5;

export function loadoutKey(agent: AgentKind, model: string): string {
  return `${agent}:${model}`;
}

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type WorkspaceStatus =
  | 'idle'
  | 'creating'
  | 'archiving'
  | 'failed'
  | 'setting-up'
  | 'working'
  | 'waiting';

export interface DiffStats {
  additions: number;
  deletions: number;
}

export type PrState = 'OPEN' | 'CLOSED' | 'MERGED';

export type CheckState = 'pending' | 'success' | 'failure' | 'skipped';

export interface PrCheck {
  name: string;
  state: CheckState;
  url: string | null;
  required: boolean;
}

export type CheckCounts = Record<CheckState, number>;

export type ReviewDecision =
  | 'APPROVED'
  | 'CHANGES_REQUESTED'
  | 'REVIEW_REQUIRED';

export interface PrStatus {
  number: number;
  url: string;
  title: string;
  state: PrState;
  isDraft: boolean;
  mergeable: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN';
  reviewDecision: ReviewDecision | null;
  mergedAt: string | null;
  headRefName: string;
  headRefOid: string;
  baseRefName: string;
  createdAt: string;
  checks: PrCheck[];
  checkCounts?: CheckCounts;
  stack: PrStack | null;
  unansweredThreads: string[];
  prSteward: boolean;
  mergeQueued?: boolean;
}

export interface PrStack {
  openBelow: number;
  openAbove: number;
  belowReady: boolean;
}

export type MergeOutcome = 'merged' | 'accepted';

export type MergeScope = 'pr' | 'partial-stack' | 'stack';

export function mergeScope(pr: PrStatus): MergeScope {
  if (!pr.stack || pr.stack.openBelow === 0) return 'pr';
  return pr.stack.openAbove === 0 ? 'stack' : 'partial-stack';
}

export interface GitWorktree {
  path: string;
  branch: string | null;
}

export interface WorkspaceRuntime {
  status: WorkspaceStatus;
  unread: boolean;
  lastTurn?: { sessionId: string; error: string | null };
  stats: DiffStats | null;
  prs: PrStatus[];
  strayWorktrees: GitWorktree[];
  message: string | null;
  setupError: string | null;
  pendingPrompt: string | null;
  runUrl: string | null;
  prPollError?: string | null;
}

export type PrStep =
  | 'create'
  | 'archive'
  | 'resolve-conflicts'
  | 'fix-errors'
  | 'checks-running'
  | 'draft'
  | 'changes-requested'
  | 'waiting-for-review'
  | 'stack-blocked'
  | 'merge'
  | 'merge-partial-stack'
  | 'merge-stack';

export type PrStepTone = 'primary' | 'secondary' | 'success' | 'danger';

export const PR_STEPS: Record<PrStep, { label: string; tone: PrStepTone }> = {
  create: { label: 'Create PR', tone: 'primary' },
  archive: { label: 'Archive', tone: 'secondary' },
  'resolve-conflicts': { label: 'Resolve conflicts', tone: 'danger' },
  'fix-errors': { label: 'Fix errors', tone: 'danger' },
  'checks-running': { label: 'Checks running', tone: 'secondary' },
  draft: { label: 'Draft', tone: 'secondary' },
  'changes-requested': { label: 'Changes requested', tone: 'danger' },
  'waiting-for-review': { label: 'Waiting for review', tone: 'secondary' },
  'stack-blocked': { label: "Stack can't be merged", tone: 'secondary' },
  merge: { label: 'Merge', tone: 'success' },
  'merge-partial-stack': { label: 'Merge partial stack', tone: 'success' },
  'merge-stack': { label: 'Merge stack', tone: 'success' },
};

const MERGE_STEP_BY_SCOPE: Record<MergeScope, PrStep> = {
  pr: 'merge',
  'partial-stack': 'merge-partial-stack',
  stack: 'merge-stack',
};

export const MERGE_STEPS: ReadonlySet<PrStep> = new Set(
  Object.values(MERGE_STEP_BY_SCOPE),
);

export function mergeStep(pr: PrStatus): PrStep {
  return MERGE_STEP_BY_SCOPE[mergeScope(pr)];
}

export function stackBlocked(pr: PrStatus): boolean {
  return pr.stack?.belowReady === false;
}

function hasRequiredCheck(pr: PrStatus, state: CheckState): boolean {
  return pr.checks.some((check) => check.required && check.state === state);
}

export function nextPrStep(pr: PrStatus | null): PrStep {
  if (!pr || pr.state === 'CLOSED') return 'create';
  if (pr.state === 'MERGED') return 'archive';
  if (pr.mergeable === 'CONFLICTING') return 'resolve-conflicts';
  if (hasRequiredCheck(pr, 'failure')) return 'fix-errors';
  if (hasRequiredCheck(pr, 'pending')) return 'checks-running';
  if (pr.unansweredThreads.length) return 'changes-requested';
  if (pr.isDraft) return 'draft';
  if (pr.reviewDecision === 'CHANGES_REQUESTED') return 'changes-requested';
  if (pr.reviewDecision === 'REVIEW_REQUIRED') return 'waiting-for-review';
  if (stackBlocked(pr)) return 'stack-blocked';
  return mergeStep(pr);
}

export type PrBadge =
  | 'merged'
  | 'closed'
  | 'conflicts'
  | 'checks-failing'
  | 'review'
  | 'checks-running'
  | 'draft'
  | 'open';

export const PR_BADGE_LABELS: Record<PrBadge, string> = {
  merged: 'Merged',
  closed: 'Closed',
  conflicts: 'Conflicts',
  'checks-failing': 'Checks failing',
  review: 'Unanswered comments',
  'checks-running': 'Checks running',
  draft: 'Draft',
  open: 'Open',
};

export function prBadge(pr: PrStatus): PrBadge {
  if (pr.state === 'MERGED') return 'merged';
  if (pr.state === 'CLOSED') return 'closed';
  if (pr.mergeable === 'CONFLICTING') return 'conflicts';
  if (hasRequiredCheck(pr, 'failure')) return 'checks-failing';
  if (pr.unansweredThreads.length) return 'review';
  if (hasRequiredCheck(pr, 'pending')) return 'checks-running';
  if (pr.isDraft) return 'draft';
  return 'open';
}

export function failingRequiredChecks(pr: PrStatus): PrCheck[] {
  return pr.checks.filter(
    (check) => check.required && check.state === 'failure',
  );
}

export interface PrProblem {
  kind: 'conflict' | 'check' | 'thread';
  subject: string;
  key: string;
}

function problem(
  kind: PrProblem['kind'],
  subject: string,
  version: string,
): PrProblem {
  return { kind, subject, key: `${kind}:${subject}@${version}` };
}

export function prProblems(pr: PrStatus): PrProblem[] {
  if (pr.state !== 'OPEN') return [];
  const conflict =
    pr.mergeable === 'CONFLICTING'
      ? [problem('conflict', pr.baseRefName, pr.headRefOid)]
      : [];
  const failingChecks = failingRequiredChecks(pr).map((check) =>
    problem('check', check.name, pr.headRefOid),
  );
  const threads = pr.unansweredThreads.map((id) =>
    problem('thread', id, pr.number.toString()),
  );
  return [...conflict, ...failingChecks, ...threads];
}

export function primaryPr(
  workspace: Workspace,
  runtime: WorkspaceRuntime | undefined,
  chosenUrl?: string | null,
): PrStatus | null {
  const prs = runtime?.prs ?? [];
  const chosen = prs.find((pr) => pr.url === chosenUrl);
  if (chosen) return chosen;
  const open = prs.filter((pr) => pr.state === 'OPEN');
  return (
    open.find((pr) => pr.headRefName === workspace.branch) ??
    open[0] ??
    prs[0] ??
    null
  );
}

export function hasWorktree(runtime: WorkspaceRuntime): boolean {
  return (
    runtime.status !== 'creating' &&
    runtime.status !== 'failed' &&
    runtime.status !== 'archiving'
  );
}

export interface AgentAccount {
  method: string | null;
  email: string | null;
  organization: string | null;
}

export interface AgentAvailability {
  agent: AgentKind;
  version: string | null;
  account: AgentAccount | null;
  models: AgentModel[];
}

export function isAgentReady(entry: AgentAvailability): boolean {
  return Boolean(entry.version && entry.account);
}

const CLAUDE_SHIP_MIN_VERSION = '2.1.330';

export function supportsClaudeShip(agents: AgentAvailability[]): boolean {
  const claude = agents.find((entry) => entry.agent === 'claude');
  if (!claude?.version || !isAgentReady(claude)) return false;
  return (
    claude.version.localeCompare(CLAUDE_SHIP_MIN_VERSION, undefined, {
      numeric: true,
    }) >= 0
  );
}

export interface CommandToApprove {
  id: string;
  name: string;
  value: string;
  changed: boolean;
}

export interface CommandApproval {
  id: string;
  repoId: string;
  commands: CommandToApprove[];
  workspaceIds: string[];
}

export interface AppState {
  repos: Repo[];
  folders: RepoFolder[];
  rootOrder: string[];
  workspaces: Workspace[];
  workspaceFolders: WorkspaceFolder[];
  askChats: AskChat[];
  runs: OrchestrationRun[];
  automations: Automation[];
  unattendedQueue: UnattendedTask[];
  teamSync?: TeamSync;
  settings: Settings;
  runtime: Record<string, WorkspaceRuntime>;
  runningSessions: string[];
  waitingSessions: string[];
  backgroundSessions?: string[];
  commandApprovals?: CommandApproval[];
  runningTerminals: string[];
  planLimits: PlanLimits;
  spotlights: Record<string, string>;
  agents: AgentAvailability[];
  claudeAccountModels: Record<string, AgentModel[]>;
  editors: EditorApp[];
  remote: RemoteStatus;
  dictation: DictationStatus;
  update: ReleaseInfo | null;
  whatsNew: ReleaseInfo | null;
}

export interface ReleaseInfo {
  version: string;
  notes: string;
}

export interface RemoteStatus {
  address: string | null;
  devices: string[];
  loginUrl: string | null;
  error: string | null;
}

export type DictationLanguage = 'auto' | 'pt' | 'en';

export type DictationStatus =
  | { status: 'missing' }
  | { status: 'downloading'; progress: number }
  | { status: 'ready' }
  | { status: 'failed'; error: string };

export interface RemotePairing {
  url: string;
  token: string;
}

export interface Checkpoint {
  head: string;
  snapshot: string;
}

export interface ContextUsage {
  usedTokens: number;
  windowTokens: number;
}

export interface PlanLimit {
  label: string;
  usedPercent: number;
  resetsAt: number | null;
}

export interface TurnUsage {
  context: ContextUsage | null;
  limits: PlanLimit[];
  limitedUntil?: number | null;
}

export type PlanLimits = Record<string, PlanLimit[]>;

export const DEFAULT_CLAUDE_ACCOUNT = 'default';

export function chatClaudeAccount(
  session: Pick<ChatSession, 'agent' | 'claudeAccount'>,
  settings: Pick<Settings, 'claudeAccount'>,
): string | null {
  if (session.agent !== 'claude') return null;
  return session.claudeAccount === undefined
    ? settings.claudeAccount
    : session.claudeAccount;
}

export function accountModels(
  state: Pick<AppState, 'agents' | 'claudeAccountModels'>,
  agent: AgentKind,
  claudeAccount: string | null,
): AgentModel[] {
  const login =
    state.agents.find((entry) => entry.agent === agent)?.models ?? [];
  if (agent !== 'claude' || !claudeAccount) return login;
  return state.claudeAccountModels[claudeAccount] ?? login;
}

export function offeredModel(
  models: readonly AgentModel[],
  preferred: readonly string[],
): string {
  const offered = models.map((model) => model.id);
  if (!offered.length) return preferred[0];
  return preferred.find((id) => offered.includes(id)) ?? offered[0];
}

export function fitModel(
  models: readonly AgentModel[],
  { agent, model, effort }: Pick<ModelSetting, 'agent' | 'model' | 'effort'>,
  defaultModel: string,
): Pick<ModelSetting, 'model' | 'effort'> {
  const fitted = offeredModel(models, [model, defaultModel]);
  if (!models.length) return { model: fitted, effort };
  return {
    model: fitted,
    effort: supportedEffort(agent, models, fitted, effort),
  };
}

export function planLimitsKey(
  session: Pick<ChatSession, 'agent' | 'claudeAccount'>,
  settings: Pick<Settings, 'claudeAccount'>,
): string {
  const account = chatClaudeAccount(session, settings);
  return account ? `${session.agent}:${account}` : session.agent;
}

export type TodoStatus = 'pending' | 'in_progress' | 'completed';

export interface Todo {
  text: string;
  status: TodoStatus;
}

export type ChatItem =
  | {
      id: string;
      kind: 'user';
      text: string;
      at: string;
      checkpoint: Checkpoint | null;
      queued?: boolean;
      unread?: boolean;
      fromKorev?: boolean;
    }
  | { id: string; kind: 'assistant'; text: string; at?: string }
  | { id: string; kind: 'thinking'; text: string }
  | {
      id: string;
      kind: 'tool';
      name: string;
      summary: string;
      detail: string;
      output: string | null;
      failed: boolean;
      parentToolId?: string;
    }
  | { id: string; kind: 'todos'; todos: Todo[] }
  | {
      id: string;
      kind: 'result';
      ok: boolean;
      text: string;
      durationMs: number | null;
      costUsd: number | null;
      at?: string;
      turn?: TurnChanges | null;
      context?: ContextUsage | null;
    }
  | { id: string; kind: 'notice'; text: string }
  | {
      id: string;
      kind: 'permission';
      tool: string;
      summary: string;
      detail: string;
      questions: AgentQuestion[] | null;
      plan: string | null;
      status: PermissionStatus;
    };

export type PermissionStatus =
  | 'pending'
  | 'allowed'
  | 'denied'
  | 'expired'
  | 'handed-off';

export interface AgentQuestion {
  question: string;
  header: string;
  options: { label: string; description: string }[];
  multiSelect: boolean;
}

export interface PermissionResponse {
  allow: boolean;
  answers?: Record<string, string>;
  message?: string;
  lanes?: PlanLane[];
  unattended?: boolean;
}

export interface VoiceReply {
  reply: string;
  openWorkspaceId?: string;
  listening?: boolean;
}

export interface Announcement {
  workspaceId: string;
  text: string;
}

export type ListeningPhase = 'hidden' | 'listening' | 'thinking' | 'speaking';

export interface ListeningState {
  phase: ListeningPhase;
  level: number;
}

export const PLAN_TOOL = 'ExitPlanMode';
export const QUESTION_TOOL = 'AskUserQuestion';

export function isSubagentTool(item: ChatItem): boolean {
  return item.kind === 'tool' && Boolean(item.parentToolId);
}

export const PENDING_PLAN_PLACEHOLDER =
  'Add instructions, or send to implement the plan';
export const PLAN_FEEDBACK_PLACEHOLDER =
  'Tell the agent what to change in the plan';
export const KEEP_PLANNING_HINT =
  'To change the plan, send feedback from the message box below.';
export const LANES_LEGEND =
  'Lanes: each ticked lane gets its own linked workspace. This chat builds the unticked ones.';
export const COORDINATOR_HINT =
  'This chat builds no lane. It coordinates them.';
export const QUESTION_REPLY_PLACEHOLDER = 'Type your own answer';
export const QUESTION_REPLY_HINT =
  'Pick an option, type your own answer below, or both. Then send.';

export function planOf(items: ChatItem[]): string | null {
  const planTool = items.findLast(
    (item) => item.kind === 'tool' && item.name === PLAN_TOOL,
  );
  return planTool?.kind === 'tool' && planTool.detail ? planTool.detail : null;
}

export function conversationText(
  items: ChatItem[],
  itemChars = Infinity,
): string {
  return items
    .flatMap((item) => {
      if (item.kind === 'user')
        return [`User: ${item.text.slice(0, itemChars)}`];
      if (item.kind === 'assistant')
        return [`Assistant: ${item.text.slice(0, itemChars)}`];
      return [];
    })
    .join('\n\n');
}

export function latestPlan(items: ChatItem[]): string | null {
  const reply = items.slice(
    items.findLastIndex((item) => item.kind === 'user') + 1,
  );
  const plan = planOf(reply);
  if (plan) return plan;
  const text = reply
    .flatMap((item) => (item.kind === 'assistant' ? [item.text] : []))
    .join('\n\n')
    .trim();
  return text || null;
}

export interface PlanLane {
  name: string;
  body: string;
  repoId?: string;
}

export interface LaneDraft extends PlanLane {
  split: boolean;
}

export interface LaneRepo {
  id: string;
  name: string;
}

export function presetLaneRepo(laneName: string, repos: LaneRepo[]): string {
  const lane = laneName.toLowerCase();
  const nameOf = (repo: LaneRepo) => repo.name.toLowerCase();
  const exact = repos.find((repo) => nameOf(repo) === lane);
  const partial = repos.find(
    (repo) => nameOf(repo).includes(lane) || lane.includes(nameOf(repo)),
  );
  return (exact ?? partial ?? repos[0]).id;
}

export function laneDrafts(
  lanes: PlanLane[],
  repos: LaneRepo[] = [],
): LaneDraft[] {
  return lanes.map((lane) => {
    const repoId = repos.length ? presetLaneRepo(lane.name, repos) : undefined;
    const loneLaneHere =
      lanes.length === 1 && repoId !== undefined && repoId === repos[0].id;
    return { ...lane, split: !loneLaneHere, repoId };
  });
}

export function lanesToSplit(drafts: LaneDraft[]): PlanLane[] {
  return drafts
    .filter((draft) => draft.split && draft.name.trim())
    .map(({ name, body, repoId }) => ({ name: name.trim(), body, repoId }));
}

export function splitLabel(count: number): string {
  return `Approve and split off ${count} ${count === 1 ? 'lane' : 'lanes'}`;
}

export function inTextPlanMode(session: ChatSession): boolean {
  return session.planMode && !AGENT_FEATURES[session.agent].interactive;
}

export function finishedTextPlan(
  session: ChatSession,
  items: ChatItem[] | null,
  running: boolean,
): { id: string; plan: string } | null {
  if (!inTextPlanMode(session) || running || !items) return null;
  const last = items.at(-1);
  if (last?.kind !== 'result' || !last.ok) return null;
  const plan = latestPlan(items);
  return plan ? { id: last.id, plan } : null;
}

export function questionAwaitingAnswer(
  items: ChatItem[] | null,
): Extract<ChatItem, { kind: 'permission' }> | null {
  const item = items?.find(
    (entry) =>
      entry.kind === 'permission' &&
      entry.questions !== null &&
      entry.status === 'pending',
  );
  return item?.kind === 'permission' ? item : null;
}

export function planAwaitingReview(items: ChatItem[] | null): boolean {
  return Boolean(
    items?.some(
      (item) =>
        item.kind === 'permission' &&
        item.plan !== null &&
        item.status === 'pending',
    ),
  );
}

const LANES_HEADING = '## Lanes';
const LANE_PREFIX = '### ';
const SECTION_PREFIX = '## ';

export function planLanes(plan: string, minimum = 2): PlanLane[] {
  const lines = plan.split('\n');
  const start = lines.findIndex((line) => line.trim() === LANES_HEADING);
  if (start === -1) return [];
  const lanes: PlanLane[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith(SECTION_PREFIX)) break;
    if (line.startsWith(LANE_PREFIX))
      lanes.push({ name: line.slice(LANE_PREFIX.length).trim(), body: '' });
    else if (lanes.length) lanes.at(-1)!.body += `${line}\n`;
  }
  if (lanes.length < minimum) return [];
  return lanes.map((lane) => ({ ...lane, body: lane.body.trim() }));
}

export const DISMISS_QUESTION: PermissionResponse = {
  allow: false,
  message: 'The user dismissed the question.',
};

export type QuestionPicks = Record<string, string[]>;

export interface PickedAnswers {
  itemId: string;
  picks: QuestionPicks;
}

const NO_PICKS: QuestionPicks = {};

export function picksFor(
  picked: PickedAnswers | null,
  itemId: string | undefined,
): QuestionPicks {
  return picked && picked.itemId === itemId ? picked.picks : NO_PICKS;
}

export function withPick(
  picked: PickedAnswers | null,
  itemId: string,
  question: string,
  labels: string[],
): PickedAnswers {
  return {
    itemId,
    picks: { ...picksFor(picked, itemId), [question]: labels },
  };
}

export function togglePick(
  question: AgentQuestion,
  picked: string[],
  label: string,
): string[] {
  if (!question.multiSelect) return [label];
  return picked.includes(label)
    ? picked.filter((entry) => entry !== label)
    : [...picked, label];
}

export function replyToQuestions(
  questions: AgentQuestion[],
  picks: QuestionPicks,
  reply: string,
): PermissionResponse | null {
  const typed = reply.trim() ? [reply.trim()] : [];
  const pickedAll = questions.every(
    (question) => picks[question.question]?.length,
  );
  const answerFor = (question: AgentQuestion) => {
    const picked = picks[question.question] ?? [];
    if (!picked.length) return typed;
    return pickedAll ? [...picked, ...typed] : picked;
  };
  return answerQuestions(
    questions,
    Object.fromEntries(
      questions.map((question) => [question.question, answerFor(question)]),
    ),
  );
}

export function answerQuestions(
  questions: AgentQuestion[],
  answers: Record<string, string[]>,
): PermissionResponse | null {
  if (!questions.every((question) => answers[question.question]?.length))
    return null;
  return {
    allow: true,
    answers: Object.fromEntries(
      Object.entries(answers).map(([question, value]) => [
        question,
        value.join(', '),
      ]),
    ),
  };
}

export interface ChatUpdate {
  sessionId: string;
  item: ChatItem;
  removed?: boolean;
}

export function applyChatUpdate(
  items: ChatItem[],
  update: ChatUpdate,
): ChatItem[] {
  if (update.removed)
    return items.filter((entry) => entry.id !== update.item.id);
  return upsertChatItem(items, update.item);
}

export function upsertChatItem(items: ChatItem[], item: ChatItem): ChatItem[] {
  const index = items.findIndex((entry) => entry.id === item.id);
  if (index === -1) return [...items, item];
  const next = [...items];
  next[index] = item;
  return next;
}

export interface SendOptions {
  text: string;
  agent: AgentKind;
  model: string;
  effort: string;
  planMode: boolean;
  fast: boolean;
  claudeAccount?: string | null;
  answers?: Record<string, string[]>;
  fromKorev?: boolean;
}

export type FileStatus = 'A' | 'M' | 'D' | 'R';

export interface FileChange {
  path: string;
  status: FileStatus;
  additions: number;
  deletions: number;
}

export type Result<T = void> =
  | { ok: true; value: T }
  | { ok: false; message: string };

export type FileContents =
  | { kind: 'text'; text: string }
  | { kind: 'missing' }
  | { kind: 'not-text' };

export interface TerminalSize {
  cols: number;
  rows: number;
}

export interface TerminalOutput {
  ref: string;
  data: string;
}

export interface TerminalExit {
  ref: string;
  exitCode: number;
}

export type TerminalKind = 'shell' | 'setup' | 'run';

export type ScriptKind = Exclude<TerminalKind, 'shell'>;

const SCRIPT_KINDS: readonly string[] = ['setup', 'run'] satisfies ScriptKind[];

export function isScriptKind(kind: string): kind is ScriptKind {
  return SCRIPT_KINDS.includes(kind);
}

export type TerminalPreset = 'shell' | 'claude' | 'codex' | 'ship';

export type AppCommand =
  | 'new-workspace'
  | 'new-chat'
  | 'close-tab'
  | 'show-settings'
  | 'check-updates'
  | 'show-palette'
  | 'toggle-terminal'
  | 'toggle-sidebar'
  | 'toggle-panel'
  | 'create-pr'
  | 'focus-composer'
  | 'run-script'
  | 'previous-workspace'
  | 'next-workspace'
  | 'archive-workspace'
  | 'open-in'
  | 'merge-pr'
  | 'fix-errors'
  | 'review-pr'
  | 'open-diff'
  | 'cancel-agent'
  | 'toggle-theme'
  | 'toggle-zen'
  | 'toggle-grid'
  | 'toggle-board'
  | 'toggle-hands-free'
  | 'quick-open'
  | 'search-files'
  | 'confirm-quit'
  | 'select-workspace-1'
  | 'select-workspace-2'
  | 'select-workspace-3'
  | 'select-workspace-4'
  | 'select-workspace-5'
  | 'select-workspace-6'
  | 'select-workspace-7'
  | 'select-workspace-8'
  | 'select-workspace-9';

export interface TurnRange {
  from: string;
  to: string;
}

export interface TurnChanges {
  range: TurnRange;
  files: FileChange[];
}

export interface SearchOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
}

export interface SearchMatch {
  file: string;
  line: number;
  column: number;
  text: string;
}

export interface ChatMatch {
  sessionId: string;
  owner: { kind: 'workspace' | 'ask'; id: string };
  title: string;
  snippet: string;
}

export interface PrComment {
  id: string;
  author: string;
  isBot: boolean;
  body: string;
  url: string;
  createdAt: string;
}

export interface PrThread {
  id: string;
  path: string | null;
  line: number | null;
  isOnOldLine?: boolean;
  diffHunk: string;
  isResolved: boolean;
  isOutdated: boolean;
  comments: PrComment[];
}
