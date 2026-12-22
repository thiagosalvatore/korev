import {
  failingRequiredChecks,
  keepsPrReady,
  MAX_CHECK_ROUNDS,
  MAX_REVIEW_ROUNDS,
  nextPrStep,
  prBadge,
  PR_BADGE_LABELS,
  primaryPr,
  prProblems,
  runIsActive,
  type AppState,
  type AskChat,
  type PrProblem,
  type PrStatus,
  type PrStep,
  type Repo,
  type RepoFolder,
  type WorkflowReason,
  type WorkflowReasonCode,
  type WorkflowState,
  type Workspace,
  type WorkspaceRuntime,
  type WorkspaceStatus,
  type WorkspaceFolder,
} from './model';

export interface RepoSection {
  folder: RepoFolder | null;
  repos: Repo[];
}

export function repoSections(state: AppState): RepoSection[] {
  const folderIds = new Set(state.folders.map((folder) => folder.id));
  const folderOf = (repo: Repo) =>
    repo.folderId && folderIds.has(repo.folderId) ? repo.folderId : null;
  const inFolder = (folderId: string) =>
    state.repos.filter((repo) => folderOf(repo) === folderId);
  return state.rootOrder.flatMap((id): RepoSection[] => {
    const folder = state.folders.find((entry) => entry.id === id);
    if (folder) return [{ folder, repos: inFolder(folder.id) }];
    const repo = state.repos.find((entry) => entry.id === id);
    return repo ? [{ folder: null, repos: [repo] }] : [];
  });
}

const RECENT_REPO_COUNT = 3;

export interface PickerRepo {
  repo: Repo;
  recent: boolean;
}

export function pickerRepos(
  state: Pick<AppState, 'repos' | 'workspaces' | 'askChats'>,
): PickerRepo[] {
  const lastUsed = new Map<string, string>();
  const use = (repoId: string, at: string) => {
    if (at > (lastUsed.get(repoId) ?? '')) lastUsed.set(repoId, at);
  };
  for (const workspace of state.workspaces)
    use(workspace.repoId, workspace.createdAt);
  for (const ask of state.askChats)
    for (const repoId of ask.repoIds) use(repoId, ask.createdAt);
  const recent = state.repos
    .filter((repo) => lastUsed.has(repo.id))
    .sort((a, b) => lastUsed.get(b.id)!.localeCompare(lastUsed.get(a.id)!))
    .slice(0, RECENT_REPO_COUNT);
  const rest = state.repos
    .filter((repo) => !recent.includes(repo))
    .sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    );
  return [
    ...recent.map((repo) => ({ repo, recent: true })),
    ...rest.map((repo) => ({ repo, recent: false })),
  ];
}

export type SidebarOrder = Pick<AppState, 'repos' | 'folders' | 'rootOrder'>;

export type MovedOrder = Pick<AppState, 'repos' | 'rootOrder'>;

export interface RepoDestination {
  folderId: string | null;
  beforeId: string | null;
}

function moveBefore<T extends { id: string }>(
  items: T[],
  item: T,
  beforeId: string | null,
): T[] {
  if (beforeId === item.id) return items;
  const rest = items.filter((entry) => entry.id !== item.id);
  const index = rest.findIndex((entry) => entry.id === beforeId);
  rest.splice(index === -1 ? rest.length : index, 0, item);
  return rest;
}

export function rootItems({
  repos,
  folders,
  rootOrder,
}: SidebarOrder): (Repo | RepoFolder)[] {
  const inFolder = (repo: Repo) =>
    folders.some((folder) => folder.id === repo.folderId);
  const unordered = [...repos.filter((repo) => !inFolder(repo)), ...folders];
  const ordered = rootOrder.flatMap(
    (id) => unordered.find((item) => item.id === id) ?? [],
  );
  return [...ordered, ...unordered.filter((item) => !ordered.includes(item))];
}

function rootOrderWith(
  order: SidebarOrder,
  item: Repo | RepoFolder,
  beforeId: string | null,
): string[] {
  return moveBefore(rootItems(order), item, beforeId).map((entry) => entry.id);
}

export function movedRepo(
  order: SidebarOrder,
  repoId: string,
  { folderId, beforeId }: RepoDestination,
): MovedOrder {
  const repo = order.repos.find((entry) => entry.id === repoId);
  if (!repo) return order;
  const moved = { ...repo, folderId };
  const repos = order.repos.map((entry) => (entry === repo ? moved : entry));
  if (folderId !== null)
    return {
      repos: moveBefore(repos, moved, beforeId),
      rootOrder: order.rootOrder,
    };
  return {
    repos,
    rootOrder: rootOrderWith({ ...order, repos }, moved, beforeId),
  };
}

export function movedFolder(
  order: SidebarOrder,
  folderId: string,
  beforeId: string | null,
): MovedOrder {
  const folder = order.folders.find((entry) => entry.id === folderId);
  if (!folder) return order;
  return {
    repos: order.repos,
    rootOrder: rootOrderWith(order, folder, beforeId),
  };
}

function newestFirst(asks: AskChat[]): AskChat[] {
  return asks.sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
}

export function asksNewestFirst(state: Pick<AppState, 'askChats'>): AskChat[] {
  return newestFirst(
    state.askChats.filter(
      (ask) =>
        !ask.automationRun && !ask.archivedAt && !reviewExplainedBy(state, ask),
    ),
  );
}

export function reviewExplainedBy(
  state: Pick<AppState, 'askChats'>,
  ask: AskChat,
): AskChat | undefined {
  const url = ask.session.explainer?.url;
  return url ? reviewChatOf(state, url) : undefined;
}

export function explainerOfPr(
  state: Pick<AppState, 'askChats'>,
  prUrl: string,
): AskChat | undefined {
  return state.askChats.findLast((ask) => ask.session.explainer?.url === prUrl);
}

export function explainerOfReview(
  state: Pick<AppState, 'askChats'>,
  review: AskChat,
): AskChat | undefined {
  return review.reviewOf ? explainerOfPr(state, review.reviewOf) : undefined;
}

export function reviewOfPullRequest(
  state: Pick<AppState, 'askChats'>,
  repoId: string,
  number: number,
): AskChat | undefined {
  return state.askChats.find(
    (ask) =>
      ask.repoIds[0] === repoId && ask.reviewOf?.endsWith(`/pull/${number}`),
  );
}

export interface AskSections {
  acrossRepos: AskChat[];
  byRepo: Map<string, AskChat[]>;
  reviews: Map<string, AskChat[]>;
  noRepo: AskChat[];
}

function addTo(map: Map<string, AskChat[]>, repoId: string, ask: AskChat) {
  map.set(repoId, [...(map.get(repoId) ?? []), ask]);
}

export function askSections(state: Pick<AppState, 'askChats'>): AskSections {
  const sections: AskSections = {
    acrossRepos: [],
    byRepo: new Map(),
    reviews: new Map(),
    noRepo: [],
  };
  for (const ask of asksNewestFirst(state)) {
    const [repoId, ...others] = ask.repoIds;
    if (!repoId) sections.noRepo.push(ask);
    else if (others.length) sections.acrossRepos.push(ask);
    else addTo(ask.reviewOf ? sections.reviews : sections.byRepo, repoId, ask);
  }
  return sections;
}

export function asksWaitingForYou(
  state: Pick<AppState, 'askChats' | 'waitingSessions'>,
): AskChat[] {
  return asksNewestFirst(state).filter((ask) =>
    state.waitingSessions.includes(ask.session.id),
  );
}

export function reviewChatOf(
  state: Pick<AppState, 'askChats'>,
  prUrl: string,
): AskChat | undefined {
  return state.askChats.find((ask) => ask.reviewOf === prUrl);
}

export function liveWorkspaceOfPr(
  state: Pick<AppState, 'workspaces'>,
  prUrl: string,
): Workspace | undefined {
  return state.workspaces.find(
    (workspace) =>
      !workspace.archivedAt &&
      workspace.prs.some((tracked) => tracked.url === prUrl),
  );
}

export function automationRunsNewestFirst(
  state: Pick<AppState, 'askChats'>,
  automationId: string,
): AskChat[] {
  return newestFirst(
    state.askChats.filter(
      (ask) => ask.automationRun?.automationId === automationId,
    ),
  );
}

const ACROSS_REPOS_ORDER = -1;

export function activeWorkspaces(state: AppState): Workspace[] {
  const repoOrder = new Map(
    repoSections(state)
      .flatMap((section) => section.repos)
      .map((repo, index) => [repo.id, index]),
  );
  const active = state.workspaces.filter((ws) => !ws.archivedAt);
  const leads = crossRepoLeads(state);
  const folderOf = (ws: Workspace) =>
    isAcrossRepos(leads, ws) ? null : (ws.folderId ?? null);
  const groupStart = startTimes(active, (ws) => ws.groupId);
  const folderStart = startTimes(active, folderOf);
  const groupStartOf = (ws: Workspace) =>
    (ws.groupId && groupStart.get(ws.groupId)) || ws.createdAt;
  const startOf = (ws: Workspace) => {
    const folderId = folderOf(ws);
    return (folderId && folderStart.get(folderId)) || groupStartOf(ws);
  };
  const orderOf = (ws: Workspace) =>
    isAcrossRepos(leads, ws)
      ? ACROSS_REPOS_ORDER
      : (repoOrder.get(ws.repoId) ?? 0);
  return active.sort(
    (a, b) =>
      orderOf(a) - orderOf(b) ||
      startOf(a).localeCompare(startOf(b)) ||
      (folderOf(a) ?? '').localeCompare(folderOf(b) ?? '') ||
      groupStartOf(a).localeCompare(groupStartOf(b)) ||
      (a.groupId ?? a.id).localeCompare(b.groupId ?? b.id) ||
      a.createdAt.localeCompare(b.createdAt),
  );
}

function activeGroups(state: AppState): Map<string, Workspace[]> {
  const groups = new Map<string, Workspace[]>();
  for (const ws of state.workspaces) {
    if (!ws.groupId || ws.archivedAt) continue;
    groups.set(ws.groupId, [...(groups.get(ws.groupId) ?? []), ws]);
  }
  return groups;
}

export function crossRepoLeads(state: AppState): Map<string, Workspace> {
  const leads = new Map<string, Workspace>();
  for (const [groupId, members] of activeGroups(state)) {
    if (new Set(members.map((ws) => ws.repoId)).size < 2) continue;
    leads.set(groupId, groupLead(state, members) ?? members[0]);
  }
  return leads;
}

function groupLead(
  state: Pick<AppState, 'runtime'>,
  members: Workspace[],
): Workspace | undefined {
  return members.find(
    (ws) => !ws.archivedAt && state.runtime[ws.id]?.status !== 'failed',
  );
}

export function isAcrossRepos(
  leads: Map<string, Workspace>,
  workspace: Workspace,
): boolean {
  return workspace.groupId !== null && leads.has(workspace.groupId);
}

export interface AcrossReposCounts {
  linked: number;
  asks: number;
}

export function acrossReposIn(
  state: AppState,
  repoId: string,
): AcrossReposCounts {
  const leads = crossRepoLeads(state);
  const linkedGroups = new Set(
    state.workspaces
      .filter(
        (ws) =>
          !ws.archivedAt && ws.repoId === repoId && isAcrossRepos(leads, ws),
      )
      .map((ws) => ws.groupId),
  );
  return {
    linked: linkedGroups.size,
    asks: askSections(state).acrossRepos.filter((ask) =>
      ask.repoIds.includes(repoId),
    ).length,
  };
}

export function folderTakes(
  folder: WorkspaceFolder,
  { repoId }: Pick<Workspace, 'repoId'>,
): boolean {
  return folder.repoId === null || folder.repoId === repoId;
}

export interface FolderRun {
  folderId: string | null;
  workspaces: Workspace[];
}

export function folderRuns(workspaces: Workspace[]): FolderRun[] {
  const runs: FolderRun[] = [];
  for (const workspace of workspaces) {
    const folderId = workspace.folderId ?? null;
    const last = runs.at(-1);
    if (last?.folderId === folderId) last.workspaces.push(workspace);
    else runs.push({ folderId, workspaces: [workspace] });
  }
  return runs;
}

export function crossRepoLead(
  state: AppState,
  workspace: Workspace,
): Workspace | null {
  if (!workspace.groupId) return null;
  return crossRepoLeads(state).get(workspace.groupId) ?? null;
}

export function groupRepoName(
  state: AppState,
  workspace: Workspace,
): string | null {
  if (!crossRepoLead(state, workspace)) return null;
  return state.repos.find((repo) => repo.id === workspace.repoId)?.name ?? null;
}

export function waitsForLane(state: AppState, workspace: Workspace): boolean {
  const lead = crossRepoLead(state, workspace);
  return workspace.awaitsLane && lead !== null && lead.id !== workspace.id;
}

function startTimes(
  workspaces: Workspace[],
  keyOf: (workspace: Workspace) => string | null,
): Map<string, string> {
  const starts = new Map<string, string>();
  for (const ws of workspaces) {
    const key = keyOf(ws);
    if (!key) continue;
    const start = starts.get(key);
    if (!start || ws.createdAt < start) starts.set(key, ws.createdAt);
  }
  return starts;
}

export function workspaceLabel(workspace: Workspace) {
  return workspace.label ?? workspace.name;
}

export const WORKTREE_FAILED = 'Could not create the worktree';

export function worktreeProgress(
  workspace: Workspace,
  runtime: WorkspaceRuntime,
) {
  if (runtime.status === 'archiving')
    return {
      title: `Archiving ${workspaceLabel(workspace)}`,
      detail: 'Stopping agents and removing the worktree.',
    };
  return {
    title: `Creating ${workspaceLabel(workspace)}`,
    detail: `Fetching origin/${workspace.baseBranch} and adding a worktree. You can keep working elsewhere.`,
  };
}

export function laneRepos(state: AppState, workspace: Workspace): Repo[] {
  const members = state.workspaces.filter(
    (ws) =>
      ws.groupId !== null && ws.groupId === workspace.groupId && !ws.archivedAt,
  );
  const repoIds = new Set([
    workspace.repoId,
    ...members.map((member) => member.repoId),
  ]);
  if (repoIds.size < 2) return [];
  return [...repoIds].flatMap((repoId) => {
    const repo = state.repos.find((entry) => entry.id === repoId);
    return repo ? [repo] : [];
  });
}

export function sidebarEntries(
  workspaces: Workspace[],
  leads: Map<string, Workspace>,
): Workspace[][] {
  const entries: Workspace[][] = [];
  for (const workspace of workspaces) {
    const last = entries.at(-1);
    const grouped = workspace.groupId !== null && leads.has(workspace.groupId);
    if (grouped && last?.[0].groupId === workspace.groupId)
      last.push(workspace);
    else entries.push([workspace]);
  }
  return entries;
}

export type BoardColumn = 'needs-you' | 'working' | 'done' | 'idle';

const BOARD_COLUMN_BY_STATUS: Record<
  Exclude<WorkspaceStatus, 'idle'>,
  BoardColumn
> = {
  waiting: 'needs-you',
  failed: 'needs-you',
  working: 'working',
  'setting-up': 'working',
  creating: 'working',
  archiving: 'working',
};

export function boardColumn(runtime: WorkspaceRuntime): BoardColumn {
  if (runtime.status !== 'idle') return BOARD_COLUMN_BY_STATUS[runtime.status];
  return runtime.unread ? 'done' : 'idle';
}

const WAITING_FOR_YOU_COLUMNS: BoardColumn[] = ['needs-you', 'done'];

function allDismissed(workspace: Workspace, problems: PrProblem[]): boolean {
  return problems.every((found) =>
    workspace.prProblemsDismissed.includes(found.key),
  );
}

export function unansweredLabel(count: number): string {
  return `${count} unanswered ${count === 1 ? 'comment' : 'comments'}`;
}

export function prProblemLabels(pr: PrStatus): string[] {
  if (pr.state !== 'OPEN') return [];
  const failing = failingRequiredChecks(pr).map(
    (check) => `${check.name} failing`,
  );
  return [
    ...(pr.mergeable === 'CONFLICTING' ? ['Conflicts'] : []),
    ...failing,
    ...(pr.unansweredThreads.length
      ? [unansweredLabel(pr.unansweredThreads.length)]
      : []),
  ];
}

export function prSummary(pr: PrStatus): string {
  const problems = prProblemLabels(pr);
  const details = problems.length ? problems : [PR_BADGE_LABELS[prBadge(pr)]];
  return [`PR #${pr.number}`, ...details].join(' · ');
}

export function prsWithProblems(runtime: WorkspaceRuntime): PrStatus[] {
  return runtime.prs.filter((pr) => prProblems(pr).length > 0);
}

export function prNeedsYou(
  state: Pick<AppState, 'runtime' | 'settings'>,
  workspace: Workspace,
): boolean {
  const runtime = state.runtime[workspace.id];
  if (!runtime || boardColumn(runtime) !== 'idle') return false;
  const problems = runtime.prs.flatMap(prProblems);
  if (!problems.length) return false;
  if (allDismissed(workspace, problems)) return false;
  if (!keepsPrReady(workspace, state.settings)) return true;
  return problems.every((found) =>
    workspace.prReadyHandled.includes(found.key),
  );
}

export function waitsForYou(
  state: Pick<AppState, 'runtime' | 'settings'>,
  workspace: Workspace,
): boolean {
  const runtime = state.runtime[workspace.id];
  return (
    runtime !== undefined &&
    (WAITING_FOR_YOU_COLUMNS.includes(boardColumn(runtime)) ||
      prNeedsYou(state, workspace))
  );
}

export function workspacesWaitingForYou(state: AppState): Workspace[] {
  const active = activeWorkspaces(state);
  const inColumn = WAITING_FOR_YOU_COLUMNS.flatMap((column) =>
    active.filter((workspace) => {
      const runtime = state.runtime[workspace.id];
      return runtime !== undefined && boardColumn(runtime) === column;
    }),
  );
  const prsNeedingYou = active.filter((workspace) =>
    prNeedsYou(state, workspace),
  );
  return [...inColumn, ...prsNeedingYou];
}

export function needsYou(
  state: Pick<AppState, 'runtime' | 'settings'>,
  workspace: Workspace,
): boolean {
  const runtime = state.runtime[workspace.id];
  return (
    (runtime !== undefined && boardColumn(runtime) === 'needs-you') ||
    prNeedsYou(state, workspace) ||
    reasonNeedsYou(workspace.workflow?.reason)
  );
}

export function holdsUnattendedSlot(
  workspace: Workspace,
  runtime: WorkspaceRuntime | undefined,
): boolean {
  if (!workspace.unattended || workspace.archivedAt) return false;
  if (runtime?.status === 'failed') return false;
  const workflow = workspace.workflow;
  return !workflow || workflow.stage !== 'idle' || !workflow.reason;
}

export function unattendedRunning(
  state: Pick<AppState, 'workspaces' | 'runtime'>,
): Workspace[] {
  return state.workspaces.filter((workspace) =>
    holdsUnattendedSlot(workspace, state.runtime[workspace.id]),
  );
}

export function hasUnattendedWork(
  state: Pick<AppState, 'workspaces' | 'runtime' | 'unattendedQueue'>,
): boolean {
  return (
    state.unattendedQueue.length > 0 || unattendedRunning(state).length > 0
  );
}

const QUIET_REASONS: ReadonlySet<WorkflowReasonCode> = new Set([
  'clean',
  'pr-opened',
  'stopped',
  'skipped-no-checkpoint',
]);

export function reasonNeedsYou(
  reason: WorkflowReason | null | undefined,
): boolean {
  return Boolean(reason && !reason.seen && !QUIET_REASONS.has(reason.code));
}

export function workflowReasonLabel(reason: WorkflowReason): string {
  const detail = reason.detail ?? '';
  switch (reason.code) {
    case 'clean':
      return detail || 'Agent review: no blocking findings';
    case 'findings-left':
      return `${detail} blocking findings left after ${MAX_REVIEW_ROUNDS} rounds`;
    case 'goal-unfinished':
      return `Goal not done: ${detail}`;
    case 'pr-opened':
      return 'Opened a draft PR after the checks and agent review passed';
    case 'pr-not-opened':
      return 'Agent review passed, but the builder did not open a PR';
    case 'check-failed':
      return `\`${detail}\` still fails after ${reason.fixes ?? MAX_CHECK_ROUNDS} fixes`;
    case 'check-blocked':
      return `The checks did not run: ${detail}`;
    case 'review-stopped':
      return 'Agent review stopped before it finished';
    case 'review-failed':
      return `Agent review failed: ${detail}`;
    case 'no-review-block':
      return 'Reviewer reply had no korev-review block';
    case 'start-failed':
      return `Agent review could not start on ${detail}`;
    case 'fix-unfinished':
      return 'Fix did not finish';
    case 'send-failed':
      return `Could not send to the ${reason.chat ?? 'builder'} chat: ${detail}`;
    case 'interrupted':
      return 'Agent review interrupted when Korev quit';
    case 'stopped':
      return `Agent review stopped: ${detail}`;
    case 'skipped-no-checkpoint':
      return "Agent review skipped: Korev could not record this turn's changes";
  }
}

function inReviewLoop(workflow: WorkflowState): boolean {
  return workflow.stage !== 'idle' && workflow.stage !== 'continuing';
}

export function workflowStageLabel(workflow: WorkflowState): string {
  if (workflow.stage === 'continuing') return 'Agent working toward the goal';
  if (workflow.stage === 'checking') return 'Running the repository check';
  if (workflow.stage === 'opening-pr') return 'Builder opening a draft PR';
  if (workflow.stage !== 'fixing') return 'Reviewer checking the branch';
  return workflow.checkFixes
    ? 'Builder fixing the failing check'
    : 'Builder fixing the blocking findings';
}

const REVIEW_CHAT_REASONS: ReadonlySet<WorkflowReasonCode> = new Set([
  'clean',
  'findings-left',
  'review-stopped',
  'review-failed',
  'no-review-block',
  'interrupted',
]);

export function workflowChatToOpen(workflow: WorkflowState): string | null {
  const reviewChat =
    inReviewLoop(workflow) ||
    (workflow.reason &&
      (REVIEW_CHAT_REASONS.has(workflow.reason.code) ||
        workflow.reason.chat === 'review'));
  return reviewChat && workflow.reviewSessionId
    ? workflow.reviewSessionId
    : workflow.builderSessionId;
}

export type WorkspaceStage =
  | 'plan'
  | 'build'
  | 'agent-review'
  | 'to-test'
  | 'checks'
  | 'pr-review'
  | 'merge'
  | 'merged';

export const STAGE_LABELS: Record<WorkspaceStage, string> = {
  plan: 'Plan',
  build: 'Build',
  'agent-review': 'Agent review',
  'to-test': 'To test',
  checks: 'PR checks',
  'pr-review': 'PR review',
  merge: 'Ready to merge',
  merged: 'Merged',
};

export const WORKSPACE_STAGES = Object.keys(STAGE_LABELS) as WorkspaceStage[];

const STAGE_BY_PR_STEP: Record<PrStep, WorkspaceStage> = {
  create: 'build',
  archive: 'merged',
  'resolve-conflicts': 'checks',
  'fix-errors': 'checks',
  'checks-running': 'checks',
  draft: 'checks',
  'changes-requested': 'pr-review',
  'waiting-for-review': 'pr-review',
  'stack-blocked': 'pr-review',
  merge: 'merge',
  'merge-partial-stack': 'merge',
  'merge-stack': 'merge',
};

export function prStage(pr: PrStatus): WorkspaceStage {
  return STAGE_BY_PR_STEP[nextPrStep(pr)];
}

export function workspacePrStack(
  runtime: WorkspaceRuntime | undefined,
): PrStatus[] {
  const prs = (runtime?.prs ?? []).filter((pr) => pr.state !== 'CLOSED');
  if (prs.length < 2) return [];
  const byHead = new Map(prs.map((pr) => [pr.headRefName, pr]));
  const depthOf = (pr: PrStatus) => {
    let depth = 0;
    let below = byHead.get(pr.baseRefName);
    while (below && depth < prs.length) {
      depth++;
      below = byHead.get(below.baseRefName);
    }
    return depth;
  };
  return prs
    .map((pr) => ({ pr, depth: depthOf(pr) }))
    .sort(
      (a, b) =>
        a.depth - b.depth || a.pr.createdAt.localeCompare(b.pr.createdAt),
    )
    .map(({ pr }) => pr);
}

export function hasDiff(runtime: WorkspaceRuntime | undefined): boolean {
  const stats = runtime?.stats;
  return Boolean(stats && stats.additions + stats.deletions > 0);
}

export function loadingPrUrls(
  workspace: Workspace,
  runtime: WorkspaceRuntime | undefined,
): string[] {
  const loaded = new Set((runtime?.prs ?? []).map((pr) => pr.url));
  return workspace.prs
    .map((tracked) => tracked.url)
    .filter((url) => !loaded.has(url));
}

function isPlanning(
  workspace: Workspace,
  runtime: WorkspaceRuntime | undefined,
): boolean {
  if (workspace.awaitsLane) return true;
  return workspace.sessions.some((s) => s.planMode) && !hasDiff(runtime);
}

export function workspaceStage(
  workspace: Workspace,
  runtime: WorkspaceRuntime | undefined,
): WorkspaceStage {
  const pr = primaryPr(workspace, runtime);
  if (pr && pr.state !== 'CLOSED') return prStage(pr);
  if (loadingPrUrls(workspace, runtime).length) return 'checks';
  if (workspace.workflow && inReviewLoop(workspace.workflow))
    return 'agent-review';
  if (isPlanning(workspace, runtime)) return 'plan';
  if (runtime?.status === 'idle' && hasDiff(runtime)) return 'to-test';
  return 'build';
}

export const OTHER_SWIMLANE = 'other';
export const OTHER_SWIMLANE_NAME = 'Other workspaces';
const GROUP_SWIMLANE_PREFIX = 'group:';

export interface Swimlane {
  id: string;
  name: string;
  workspaces: Workspace[];
  coordinators: Workspace[];
  done: number;
  total: number;
}

function groupFolders(
  state: AppState,
  ordered: Workspace[],
  folderIds: Set<string>,
): Map<string, string> {
  const folders = new Map<string, string>();
  const inFolder = (ws: Workspace) =>
    ws.folderId && folderIds.has(ws.folderId) ? ws.folderId : null;
  for (const ws of ordered) {
    const folderId = inFolder(ws);
    if (ws.groupId && folderId && !folders.has(ws.groupId))
      folders.set(ws.groupId, folderId);
  }
  for (const [groupId, members] of activeGroups(state)) {
    const leadFolder = inFolder(groupLead(state, members) ?? members[0]);
    if (leadFolder) folders.set(groupId, leadFolder);
  }
  return folders;
}

export function taskSwimlanes(state: AppState): Swimlane[] {
  const ordered = activeWorkspaces(state);
  const folderNames = new Map(
    state.workspaceFolders.map((folder) => [folder.id, folder.name]),
  );
  const folderOfGroup = groupFolders(
    state,
    ordered,
    new Set(folderNames.keys()),
  );
  const leads = crossRepoLeads(state);
  const runCoordinators = new Set(
    state.runs.filter(runIsActive).map((run) => run.coordinatorWorkspaceId),
  );
  const coordinates = (ws: Workspace) =>
    Boolean(ws.coordinatesLanes) || runCoordinators.has(ws.id);
  const swimlaneOf = (ws: Workspace): string => {
    if (ws.folderId && folderNames.has(ws.folderId)) return ws.folderId;
    if (!ws.groupId) return OTHER_SWIMLANE;
    const groupFolder = folderOfGroup.get(ws.groupId);
    if (groupFolder) return groupFolder;
    return leads.has(ws.groupId)
      ? `${GROUP_SWIMLANE_PREFIX}${ws.groupId}`
      : OTHER_SWIMLANE;
  };
  const nameOf = (id: string): string => {
    if (id === OTHER_SWIMLANE) return OTHER_SWIMLANE_NAME;
    const lead = leads.get(id.slice(GROUP_SWIMLANE_PREFIX.length));
    return folderNames.get(id) ?? (lead ? workspaceLabel(lead) : id);
  };

  const swimlanes = new Map<string, Swimlane>();
  for (const ws of ordered) {
    const id = swimlaneOf(ws);
    let swimlane = swimlanes.get(id);
    if (!swimlane) {
      swimlane = {
        id,
        name: nameOf(id),
        workspaces: [],
        coordinators: [],
        done: 0,
        total: 0,
      };
      swimlanes.set(id, swimlane);
    }
    (coordinates(ws) ? swimlane.coordinators : swimlane.workspaces).push(ws);
  }
  for (const ws of state.workspaces) {
    const swimlane = swimlanes.get(swimlaneOf(ws));
    if (!swimlane || coordinates(ws)) continue;
    swimlane.total += 1;
    if (ws.archivedAt || workspaceStage(ws, state.runtime[ws.id]) === 'merged')
      swimlane.done += 1;
  }
  const other = swimlanes.get(OTHER_SWIMLANE);
  swimlanes.delete(OTHER_SWIMLANE);
  return other ? [...swimlanes.values(), other] : [...swimlanes.values()];
}
