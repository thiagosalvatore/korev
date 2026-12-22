import {
  nextPrStep,
  primaryPr,
  taskIsRunning,
  type AppState,
  type AskChat,
  type MissionPause,
  type OrchestrationRun,
  type OrchestrationTask,
  type PrStatus,
  type PrStep,
  type UnattendedTask,
  type Workspace,
  type WorkspaceFolder,
} from './model';
import { costLimitOf, limitText } from './mission-cost';
import type { Team } from './teams';
import {
  prNeedsYou,
  prProblemLabels,
  reasonNeedsYou,
  workflowReasonLabel,
  workspaceLabel,
} from './workspaces';

export type MissionStatus =
  | 'needs-you'
  | 'working'
  | 'paused'
  | 'ready-to-merge'
  | 'in-review'
  | 'answered'
  | 'waiting'
  | 'idle'
  | 'merged'
  | 'archived';

export type MissionTaskStatus =
  | Exclude<MissionStatus, 'answered' | 'archived'>
  | 'done'
  | 'failed'
  | 'stopped';

export type MissionNeedKind =
  | 'cost-limit'
  | 'approval'
  | 'plan'
  | 'decision'
  | 'answer'
  | 'failed'
  | 'stuck'
  | 'paused'
  | 'pull-request'
  | 'finished';

export interface MissionNeed {
  kind: MissionNeedKind;
  workspaceId: string | null;
  text: string;
  sessionId?: string;
  runId?: string;
  gateId?: string;
  taskId?: string;
}

export interface MissionTask {
  id: string;
  title: string;
  repoId: string | null;
  workspaceId: string | null;
  status: MissionTaskStatus;
  after: string[];
  runId?: string;
  taskId?: string;
}

export interface Mission {
  id: string;
  kind: 'build' | 'question';
  title: string;
  repoIds: string[];
  folderId: string | null;
  startedAt: string | null;
  workspaces: Workspace[];
  runs: OrchestrationRun[];
  ask: AskChat | null;
  tasks: MissionTask[];
  status: MissionStatus;
  needs: MissionNeed[];
  worksAlone: boolean;
  team: string | null;
  costLimit: number | null;
  pause: MissionPause | null;
}

export type MissionState = Pick<
  AppState,
  | 'workspaces'
  | 'askChats'
  | 'runs'
  | 'unattendedQueue'
  | 'runtime'
  | 'settings'
  | 'runningSessions'
  | 'waitingSessions'
  | 'commandApprovals'
>;

interface WorkspaceGroup {
  workspaces: Workspace[];
  runs: OrchestrationRun[];
}

const NEED_ORDER: MissionNeedKind[] = [
  'approval',
  'plan',
  'decision',
  'answer',
  'failed',
  'stuck',
  'paused',
  'pull-request',
  'finished',
];

const STATUS_BY_PR_STEP: Partial<Record<PrStep, MissionTaskStatus>> = {
  archive: 'merged',
  'checks-running': 'working',
  'waiting-for-review': 'in-review',
  'stack-blocked': 'in-review',
  merge: 'ready-to-merge',
  'merge-partial-stack': 'ready-to-merge',
  'merge-stack': 'ready-to-merge',
};

function workspaceGroups(
  state: Pick<MissionState, 'workspaces' | 'runs'>,
): WorkspaceGroup[] {
  const teamOf = new Map<string, WorkspaceGroup>();
  const join = (first: WorkspaceGroup, second: WorkspaceGroup) => {
    if (first === second) return;
    first.workspaces.push(...second.workspaces);
    for (const workspace of second.workspaces) teamOf.set(workspace.id, first);
  };
  const groups = new Map<string, WorkspaceGroup>();
  for (const workspace of state.workspaces) {
    const team: WorkspaceGroup = { workspaces: [workspace], runs: [] };
    teamOf.set(workspace.id, team);
    if (!workspace.groupId) continue;
    const group = groups.get(workspace.groupId);
    if (group) join(group, team);
    else groups.set(workspace.groupId, team);
  }
  const teamsOf = (run: OrchestrationRun) =>
    [
      run.coordinatorWorkspaceId,
      ...run.tasks.map((task) => task.workspaceId),
    ].flatMap((id) => (id && teamOf.get(id)) || []);
  for (const run of state.runs) {
    const [lead, ...workers] = teamsOf(run);
    for (const worker of workers) join(lead, worker);
  }
  for (const run of state.runs) teamsOf(run)[0]?.runs.push(run);
  return [...new Set(teamOf.values())];
}

function isWorking(state: MissionState, workspace: Workspace): boolean {
  const status = state.runtime[workspace.id]?.status;
  if (status && !['idle', 'waiting', 'failed'].includes(status)) return true;
  return Boolean(workspace.workflow && workspace.workflow.stage !== 'idle');
}

function waitsForApproval(state: MissionState, workspaceId: string): boolean {
  return Boolean(
    state.commandApprovals?.some(({ workspaceIds }) =>
      workspaceIds.includes(workspaceId),
    ),
  );
}

function isMerging({ merge }: Workspace): boolean {
  return merge?.stoppedAt === null;
}

export function missionIsMerging({ workspaces }: Mission): boolean {
  return workspaces.some(isMerging);
}

function isInRunningMerge(state: MissionState, { url }: PrStatus): boolean {
  return state.workspaces.some(
    (holder) =>
      isMerging(holder) && holder.merge?.prs.some((pr) => pr.url === url),
  );
}

function stoppedMergeError(
  state: MissionState,
  { id }: Workspace,
): string | null {
  for (const { merge } of state.workspaces) {
    if (!merge?.stoppedAt) continue;
    const stoppedPr = merge.prs.find((pr) => pr.state !== 'merged');
    if (stoppedPr?.workspaceId !== id) continue;
    const onGitHub = state.runtime[id]?.prs.find(
      ({ url }) => url === stoppedPr.url,
    );
    if (!onGitHub) return merge.error;
    const hasNewCommits = onGitHub.headRefOid !== stoppedPr.headRefOid;
    if (onGitHub.state !== 'MERGED' && !hasNewCommits) return merge.error;
  }
  return null;
}

function prsLeftToYou(state: MissionState, { id }: Workspace): PrStatus[] {
  return (state.runtime[id]?.prs ?? []).filter(
    (pr) => !isInRunningMerge(state, pr) || pr.unansweredThreads.length > 0,
  );
}

function onlyMerges(state: MissionState, { id }: Workspace): boolean {
  const prs = state.runtime[id]?.prs ?? [];
  return prs.length > 0 && prs.every((pr) => isInRunningMerge(state, pr));
}

function workspaceNeed(
  state: MissionState,
  workspace: Workspace,
): MissionNeed | null {
  const runtime = state.runtime[workspace.id];
  const need = (kind: MissionNeedKind, text: string) => ({
    kind,
    workspaceId: workspace.id,
    text,
  });
  if (waitsForApproval(state, workspace.id))
    return need('approval', 'Commands to allow');
  if (workspace.plan?.approvedAt === null)
    return need('plan', 'Plan to approve');
  if (runtime?.status === 'waiting')
    return {
      ...need('answer', 'Waits for your answer'),
      sessionId: workspace.sessions.find(({ id }) =>
        state.waitingSessions.includes(id),
      )?.id,
    };
  if (runtime?.status === 'failed')
    return need('failed', runtime.message ?? 'The workspace failed');
  const reason = workspace.workflow?.reason;
  if (reason && reasonNeedsYou(reason))
    return need('stuck', workflowReasonLabel(reason));
  const prs = prsLeftToYou(state, workspace);
  const { settings } = state;
  if (
    runtime &&
    prNeedsYou(
      { settings, runtime: { [workspace.id]: { ...runtime, prs } } },
      workspace,
    )
  )
    return need('pull-request', prs.flatMap(prProblemLabels).join(' · '));
  const mergeError = stoppedMergeError(state, workspace);
  if (mergeError && !isWorking(state, workspace))
    return need('pull-request', mergeError);
  return null;
}

function pullRequestStatus(
  state: MissionState,
  workspace: Workspace,
): MissionTaskStatus | undefined {
  const pr = primaryPr(workspace, state.runtime[workspace.id]);
  return pr ? STATUS_BY_PR_STEP[nextPrStep(pr)] : undefined;
}

function workspaceStatus(
  state: MissionState,
  workspace: Workspace,
): MissionTaskStatus {
  if (workspace.archivedAt) return 'done';
  if (workspaceNeed(state, workspace)) return 'needs-you';
  if (isWorking(state, workspace)) return 'working';
  if (workspace.awaitsLane) return 'waiting';
  return pullRequestStatus(state, workspace) ?? 'idle';
}

function runTaskStatus(
  state: MissionState,
  run: OrchestrationRun,
  task: OrchestrationTask,
  workspace: Workspace | undefined,
): MissionTaskStatus {
  if (task.status === 'failed') return 'failed';
  if (workspace?.archivedAt) return 'done';
  if (task.status === 'interrupted') return 'stopped';
  if (openGates(run).some((gate) => gate.taskId === task.id))
    return 'needs-you';
  if (task.status === 'pending') return 'waiting';
  if (gaveItsWorkspaceAway(run, task)) return 'done';
  const status = workspace ? workspaceStatus(state, workspace) : 'idle';
  if (status !== 'idle') return status;
  return taskIsRunning(task) ? 'working' : 'done';
}

function gaveItsWorkspaceAway(
  run: OrchestrationRun,
  task: OrchestrationTask,
): boolean {
  if (taskIsRunning(task)) return false;
  const shared = run.tasks.filter(
    ({ workspaceId, status }) =>
      workspaceId === task.workspaceId && status !== 'pending',
  );
  return (shared.findLast(taskIsRunning) ?? shared.at(-1)) !== task;
}

function openGates(run: OrchestrationRun) {
  return run.gates.filter((gate) => gate.resolution === null);
}

function runTasks(state: MissionState, team: WorkspaceGroup): MissionTask[] {
  return team.runs.flatMap((run) =>
    run.tasks.map((task) => {
      const workspace = team.workspaces.find(
        ({ id }) => id === task.workspaceId,
      );
      return {
        id: `${run.id}:${task.id}`,
        title: task.title,
        repoId: workspace?.repoId ?? task.repoId,
        workspaceId: task.workspaceId,
        status: runTaskStatus(state, run, task, workspace),
        after: task.deps.map((dep) => `${run.id}:${dep}`),
        runId: run.id,
        taskId: task.id,
      };
    }),
  );
}

function laneTasks(state: MissionState, team: WorkspaceGroup): MissionTask[] {
  if (team.workspaces.length < 2) return [];
  const inARun = new Set(
    team.runs.flatMap((run) => [
      run.coordinatorWorkspaceId,
      ...run.tasks.map((task) => task.workspaceId),
    ]),
  );
  return team.workspaces
    .filter(({ id, coordinatesLanes }) => !coordinatesLanes && !inARun.has(id))
    .map((workspace) => ({
      id: workspace.id,
      title: workspaceLabel(workspace),
      repoId: workspace.repoId,
      workspaceId: workspace.id,
      status: workspaceStatus(state, workspace),
      after: [],
    }));
}

function runNeeds(run: OrchestrationRun): MissionNeed[] {
  const workspaceOf = (taskId: string) =>
    run.tasks.find((task) => task.id === taskId)?.workspaceId ?? null;
  const decisions = openGates(run).map((gate) => ({
    kind: 'decision' as const,
    workspaceId: workspaceOf(gate.taskId),
    text: gate.question,
    runId: run.id,
    gateId: gate.id,
  }));
  if (!run.paused) return decisions;
  return [
    ...decisions,
    {
      kind: 'paused',
      workspaceId: run.coordinatorWorkspaceId,
      text: 'The agents sent each other too many messages',
      runId: run.id,
    },
  ];
}

function interruptedNeeds(tasks: MissionTask[]): MissionNeed[] {
  return tasks
    .filter((task) => task.status === 'stopped')
    .map((task) => ({
      kind: 'stuck',
      workspaceId: task.workspaceId,
      text: `${task.title} was interrupted`,
      runId: task.runId,
      taskId: task.taskId,
    }));
}

function wasStopped(pause: MissionPause | null, workspace?: Workspace) {
  return Boolean(
    workspace?.sessions.some(({ id }) => pause?.stopped.includes(id)),
  );
}

export function builderChat(
  { workflow, sessions }: Workspace,
  sessionId?: string,
): string | undefined {
  if (!sessionId || sessionId !== workflow?.reviewSessionId) return sessionId;
  const builder = sessions.find(({ id }) => id === workflow.builderSessionId);
  return builder?.id ?? sessionId;
}

function finishedNeeds(
  state: MissionState,
  team: WorkspaceGroup,
  pause: MissionPause | null,
): MissionNeed[] {
  const reportsToTheLead = new Set(
    team.runs.flatMap((run) => [
      ...run.tasks.map((task) => task.workspaceId),
      ...(run.tasks.some(taskIsRunning) ? [run.coordinatorWorkspaceId] : []),
    ]),
  );
  return team.workspaces
    .filter(
      (workspace) =>
        state.runtime[workspace.id]?.unread &&
        !reportsToTheLead.has(workspace.id) &&
        !onlyMerges(state, workspace) &&
        !wasStopped(pause, workspace) &&
        workspaceStatus(state, workspace) === 'idle',
    )
    .map((workspace) => {
      const lastTurn = state.runtime[workspace.id].lastTurn;
      return {
        kind: lastTurn?.error ? 'failed' : 'finished',
        workspaceId: workspace.id,
        text: lastTurn?.error ?? 'Finished',
        sessionId: builderChat(workspace, lastTurn?.sessionId),
      };
    });
}

function teamNeeds(
  state: MissionState,
  team: WorkspaceGroup,
  tasks: MissionTask[],
  working: boolean,
  pause: MissionPause | null,
): MissionNeed[] {
  return [
    ...team.runs.flatMap(runNeeds),
    ...team.workspaces
      .filter((workspace) => !workspace.archivedAt)
      .flatMap((workspace) => workspaceNeed(state, workspace) ?? []),
    ...(working || pause ? [] : interruptedNeeds(tasks)),
    ...finishedNeeds(state, team, pause),
  ].sort((a, b) => NEED_ORDER.indexOf(a.kind) - NEED_ORDER.indexOf(b.kind));
}

function progressStatus(statuses: MissionTaskStatus[]): MissionStatus {
  const open = statuses.filter((status) => status !== 'done');
  const allIn = (...expected: MissionTaskStatus[]) =>
    open.length > 0 && open.every((status) => expected.includes(status));
  if (allIn('merged')) return 'merged';
  if (allIn('merged', 'ready-to-merge')) return 'ready-to-merge';
  if (allIn('merged', 'ready-to-merge', 'in-review')) return 'in-review';
  if (allIn('waiting')) return 'waiting';
  return 'idle';
}

function oldestFirst(workspaces: Workspace[]): Workspace[] {
  return [...workspaces].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function missionWorkspaces(
  state: Pick<MissionState, 'workspaces' | 'runs'>,
  workspaceId: string,
): Workspace[] {
  const group = workspaceGroups(state).find(({ workspaces }) =>
    workspaces.some(({ id }) => id === workspaceId),
  );
  return oldestFirst(group?.workspaces ?? []);
}

export function missionTeam(
  state: Pick<MissionState, 'workspaces' | 'runs'>,
  workspaceId: string,
): Team | null {
  return missionWorkspaces(state, workspaceId)[0]?.teamCopy ?? null;
}

function pauseOf(workspaces: Workspace[]): MissionPause | null {
  return workspaces.find((workspace) => workspace.pause)?.pause ?? null;
}

export function missionPause(
  state: Pick<MissionState, 'workspaces' | 'runs'>,
  workspaceId: string,
): MissionPause | null {
  return pauseOf(missionWorkspaces(state, workspaceId));
}

function pausedTask(task: MissionTask, workspaces: Workspace[]): MissionTask {
  const pause = pauseOf(workspaces);
  if (!pause) return task;
  const workspace = workspaces.find(({ id }) => id === task.workspaceId);
  const isHeld =
    task.status === 'working' ||
    (task.status === 'idle' && wasStopped(pause, workspace));
  return isHeld ? { ...task, status: 'paused' } : task;
}

export function agentsWork(
  state: Pick<MissionState, 'runningSessions' | 'waitingSessions'>,
  mission: Mission,
): boolean {
  const works = ({ id }: { id: string }) =>
    state.runningSessions.includes(id) && !state.waitingSessions.includes(id);
  return mission.workspaces.some(
    ({ archivedAt, sessions, workflow }) =>
      !archivedAt &&
      (sessions.some(works) || (workflow && workflow.stage !== 'idle')),
  );
}

function costLimitNeeds(
  pause: MissionPause | null,
  workspace: Workspace,
  limit: number | null,
): MissionNeed[] {
  if (pause?.by !== 'cost-limit' || limit === null) return [];
  return [
    {
      kind: 'cost-limit',
      workspaceId: workspace.id,
      text: `This mission reached the ${limitText(limit)} limit you set`,
    },
  ];
}

const SHIPPING: MissionStatus[] = ['ready-to-merge', 'in-review'];

function isOnlyUnread(state: MissionState, need: MissionNeed): boolean {
  if (need.kind !== 'finished' || !need.workspaceId) return false;
  const { stats } = state.runtime[need.workspaceId];
  return stats?.additions === 0 && stats.deletions === 0;
}

function buildMission(state: MissionState, team: WorkspaceGroup): Mission {
  const workspaces = oldestFirst(team.workspaces);
  const [first] = workspaces;
  const lead = workspaces.find((workspace) => !workspace.archivedAt);
  const pause = pauseOf(workspaces);
  const tasks = [...runTasks(state, team), ...laneTasks(state, team)].map(
    (task) => pausedTask(task, workspaces),
  );
  const taskWorkspaces = new Set(tasks.map((task) => task.workspaceId));
  const statuses = [
    ...tasks.map((task) => task.status),
    ...workspaces
      .filter((workspace) => !taskWorkspaces.has(workspace.id))
      .map((workspace) => workspaceStatus(state, workspace))
      .filter((status) => status !== 'idle'),
  ];
  const working = statuses.includes('working');
  const costLimit = costLimitOf(first);
  const progress = progressStatus(statuses);
  const hasPullRequests = progress === 'merged' || SHIPPING.includes(progress);
  const needs = lead
    ? [
        ...costLimitNeeds(pause, lead, costLimit),
        ...teamNeeds(state, team, tasks, working, pause),
      ].filter((need) => !hasPullRequests || !isOnlyUnread(state, need))
    : [];
  const teamStatus = (): MissionStatus => {
    if (!lead) return 'archived';
    if (needs.length) return 'needs-you';
    const canShip =
      pause?.by === 'stopped-at-limit' && SHIPPING.includes(progress);
    if (pause && progress !== 'merged' && !canShip) return 'paused';
    if (working || workspaces.some(isMerging)) return 'working';
    return progress;
  };
  return {
    id: first.id,
    kind: 'build',
    title: workspaceLabel(first),
    repoIds: [...new Set(workspaces.map((workspace) => workspace.repoId))],
    folderId:
      workspaces.find((workspace) => workspace.folderId)?.folderId ?? null,
    startedAt: first.createdAt,
    workspaces,
    runs: team.runs,
    ask: null,
    tasks,
    status: teamStatus(),
    needs,
    worksAlone: workspaces.some((workspace) => workspace.unattended),
    team: first.team ?? null,
    costLimit,
    pause,
  };
}

export function isQuestion(ask: AskChat): boolean {
  return !(
    ask.korev ||
    ask.reviewOf ||
    ask.automationRun ||
    ask.session.explainer
  );
}

function questionStatus(state: MissionState, ask: AskChat): MissionStatus {
  if (ask.archivedAt) return 'archived';
  if (state.waitingSessions.includes(ask.session.id)) return 'needs-you';
  if (state.runningSessions.includes(ask.session.id)) return 'working';
  if (ask.error) return 'needs-you';
  return ask.unread ? 'answered' : 'idle';
}

const NO_WORK = {
  workspaces: [],
  runs: [],
  tasks: [],
  needs: [],
  team: null,
  costLimit: null,
  pause: null,
};

function questionNeed(ask: AskChat): MissionNeed {
  return {
    kind: ask.error ? 'failed' : 'answer',
    workspaceId: null,
    text: ask.error ?? 'Waits for your answer',
    sessionId: ask.session.id,
  };
}

function questionMission(state: MissionState, ask: AskChat): Mission {
  const status = questionStatus(state, ask);
  return {
    ...NO_WORK,
    id: ask.id,
    kind: 'question',
    title: ask.session.title,
    repoIds: ask.repoIds,
    folderId: ask.folderId ?? null,
    startedAt: ask.createdAt,
    ask,
    status,
    needs: status === 'needs-you' ? [questionNeed(ask)] : [],
    worksAlone: false,
  };
}

function queuedMission(task: UnattendedTask): Mission {
  return {
    ...NO_WORK,
    id: task.id,
    kind: 'build',
    title: task.prompt.trim().split('\n')[0],
    repoIds: [task.repoId],
    folderId: task.folderId ?? null,
    startedAt: null,
    ask: null,
    status: 'waiting',
    needs: task.problem
      ? [{ kind: 'failed', workspaceId: null, text: task.problem }]
      : [],
    worksAlone: true,
    team: task.team ?? null,
  };
}

export function finishedAt(
  state: Pick<MissionState, 'runtime'>,
  mission: Mission,
): string | null {
  if (mission.status !== 'merged' && mission.status !== 'archived') return null;
  const times = [
    mission.ask?.archivedAt,
    ...mission.workspaces.flatMap((workspace) => [
      workspace.archivedAt,
      ...(state.runtime[workspace.id]?.prs ?? []).map((pr) => pr.mergedAt),
    ]),
  ];
  return (
    times
      .filter((time) => typeof time === 'string')
      .sort()
      .at(-1) ?? null
  );
}

export function isLaneFolder(
  workspaces: Workspace[],
  folder: WorkspaceFolder,
): boolean {
  if (folder.forLanes === false) return false;
  const inside = workspaces.filter(({ folderId }) => folderId === folder.id);
  if (!inside.length) return Boolean(folder.forLanes);
  const [{ groupId }] = inside;
  if (!groupId || inside.some((other) => other.groupId !== groupId))
    return false;
  return (
    Boolean(folder.forLanes) ||
    inside.some((workspace) => workspaceLabel(workspace) === folder.name)
  );
}

export function missionFolders({
  workspaceFolders,
  workspaces,
}: Pick<AppState, 'workspaceFolders' | 'workspaces'>): WorkspaceFolder[] {
  return workspaceFolders.filter((folder) => !isLaneFolder(workspaces, folder));
}

export function findMission(all: Mission[], id: string): Mission | undefined {
  return all.find(
    (mission) =>
      mission.id === id || mission.workspaces.some((ws) => ws.id === id),
  );
}

export function missions(state: MissionState): Mission[] {
  return [
    ...workspaceGroups(state).map((team) => buildMission(state, team)),
    ...state.askChats
      .filter(isQuestion)
      .map((ask) => questionMission(state, ask)),
    ...(state.unattendedQueue ?? []).map(queuedMission),
  ];
}
