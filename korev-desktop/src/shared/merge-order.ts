import type { Mission, MissionState } from './missions';
import {
  MERGE_STEPS,
  nextPrStep,
  PR_STEPS,
  type MergingPr,
  type PrStatus,
  type Workspace,
} from './model';

export interface NotReadyPr {
  pr: PrStatus;
  why: string;
}

export interface MergePlan {
  ready: MergingPr[];
  notReady: NotReadyPr[];
}

interface OpenPr {
  workspace: Workspace;
  pr: PrStatus;
}

const OUTSIDE_THE_MISSION = 'Sits on a pull request outside this mission';

export function tasksFirst(mission: Mission): Workspace[] {
  const ofTasks = mission.tasks.flatMap(
    (task) =>
      mission.workspaces.find(({ id }) => id === task.workspaceId) ?? [],
  );
  return [...new Set([...ofTasks, ...mission.workspaces])];
}

function openPrs(state: MissionState, mission: Mission): OpenPr[] {
  const byUrl = new Map<string, OpenPr>();
  for (const workspace of tasksFirst(mission)) {
    if (workspace.archivedAt) continue;
    for (const pr of state.runtime[workspace.id]?.prs ?? [])
      if (pr.state === 'OPEN' && !byUrl.has(pr.url))
        byUrl.set(pr.url, { workspace, pr });
  }
  return [...byUrl.values()];
}

function workspacesNeededBy(mission: Mission, workspaceId: string) {
  const needed = new Set<string | null>();
  const visited = new Set<string>();
  const follow = (taskId: string) => {
    if (visited.has(taskId)) return;
    visited.add(taskId);
    const task = mission.tasks.find(({ id }) => id === taskId);
    if (!task) return;
    needed.add(task.workspaceId);
    task.after.forEach(follow);
  };
  mission.tasks
    .filter((task) => task.workspaceId === workspaceId)
    .flatMap((task) => task.after)
    .forEach(follow);
  needed.delete(workspaceId);
  return needed;
}

function isBelow(lower: OpenPr, upper: OpenPr): boolean {
  return (
    lower !== upper &&
    lower.workspace.repoId === upper.workspace.repoId &&
    lower.pr.headRefName === upper.pr.baseRefName
  );
}

function layersBelow(prs: OpenPr[], upper: OpenPr): number {
  const seen = new Set([upper]);
  let current: OpenPr | undefined = upper;
  while (current) {
    const top: OpenPr = current;
    current = prs.find((lower) => !seen.has(lower) && isBelow(lower, top));
    if (current) seen.add(current);
  }
  return seen.size - 1;
}

function toMergingPr({ workspace, pr }: OpenPr): MergingPr {
  const { number, url, title, headRefName, headRefOid, baseRefName } = pr;
  return {
    workspaceId: workspace.id,
    repoId: workspace.repoId,
    number,
    url,
    title,
    headRefName,
    headRefOid,
    baseRefName,
    stacked: pr.stack !== null,
    state: 'waiting',
  };
}

export function mergePlan(state: MissionState, mission: Mission): MergePlan {
  const open = openPrs(state, mission);
  const plan: MergePlan = { ready: [], notReady: [] };
  const verdicts = new Map<OpenPr, 'visiting' | 'ready' | 'not-ready'>();

  const reasonToWait = (entry: OpenPr, needed: OpenPr[]): string | null => {
    const step = nextPrStep(entry.pr);
    const layers = entry.pr.stack?.openBelow ?? 0;
    const waitsFor = needed.find(
      (other) => verdicts.get(other) === 'not-ready',
    );
    if (waitsFor) return `Waits for #${waitsFor.pr.number}`;
    if (!MERGE_STEPS.has(step)) return PR_STEPS[step].label;
    return layers > layersBelow(open, entry) ? OUTSIDE_THE_MISSION : null;
  };

  const neededBy = (entry: OpenPr) => {
    const workspaces = workspacesNeededBy(mission, entry.workspace.id);
    return open.filter(
      (other) => isBelow(other, entry) || workspaces.has(other.workspace.id),
    );
  };

  const stackAbove = (entry: OpenPr): OpenPr[] =>
    open
      .filter((upper) => entry.pr.stack && upper.pr.stack)
      .filter((upper) => isBelow(entry, upper))
      .flatMap((upper) => [upper, ...stackAbove(upper)]);

  const needs = (entry: OpenPr, other: OpenPr, seen = new Set<OpenPr>()) => {
    if (seen.has(entry)) return false;
    seen.add(entry);
    return neededBy(entry).some(
      (needed): boolean => needed === other || needs(needed, other, seen),
    );
  };

  const isSettled = (entry: OpenPr) =>
    verdicts.has(entry) && verdicts.get(entry) !== 'visiting';

  const visit = (entry: OpenPr) => {
    if (verdicts.has(entry)) return;
    verdicts.set(entry, 'visiting');
    const needed = neededBy(entry);
    needed.forEach(visit);
    // GitHub rewrites the upper layers of a stack when a lower one merges
    // alone, so what those layers wait for goes before the whole stack.
    stackAbove(entry)
      .flatMap(neededBy)
      .filter((other) => other !== entry && !needs(other, entry))
      .forEach(visit);
    const why = reasonToWait(entry, needed);
    verdicts.set(entry, why ? 'not-ready' : 'ready');
    if (why) plan.notReady.push({ pr: entry.pr, why });
    else plan.ready.push(toMergingPr(entry));
    open
      .filter((upper) => isBelow(entry, upper))
      .filter((upper) => neededBy(upper).every(isSettled))
      .forEach(visit);
  };
  open.forEach(visit);
  return plan;
}

// GitHub merges a stack it knows as a whole, so its layers are one step.
export function mergeUnits(prs: MergingPr[]): MergingPr[][] {
  const units: MergingPr[][] = [];
  for (const pr of prs) {
    const below = units.at(-1)?.at(-1);
    const sameStack =
      below?.stacked &&
      pr.stacked &&
      below.repoId === pr.repoId &&
      below.headRefName === pr.baseRefName;
    if (sameStack) units.at(-1)!.push(pr);
    else units.push([pr]);
  }
  return units;
}

export function missionMergeHolder(mission: Mission): Workspace | null {
  return mission.workspaces.find(({ merge }) => merge) ?? null;
}

export function canMergeMission(mission: Mission): boolean {
  return (
    mission.status === 'ready-to-merge' || missionMergeHolder(mission) !== null
  );
}
