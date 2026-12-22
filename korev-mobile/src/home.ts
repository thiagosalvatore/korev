import type { Href } from 'expo-router';
import { MISSION_GROUPS } from '../../korev-desktop/src/shared/mission-labels';
import {
  missions,
  type Mission,
} from '../../korev-desktop/src/shared/missions';
import type { AppState, AskChat } from '../../korev-desktop/src/shared/model';
import {
  asksNewestFirst,
  workspaceLabel,
} from '../../korev-desktop/src/shared/workspaces';

export interface HomeSection {
  label: string;
  status: Mission['status'];
  missions: Mission[];
}

function searchText(state: AppState, mission: Mission): string {
  const repos = state.repos.filter((repo) => mission.repoIds.includes(repo.id));
  const folder = state.workspaceFolders.find(
    ({ id }) => id === mission.folderId,
  );
  return [
    mission.title,
    folder?.name,
    ...repos.map((repo) => repo.name),
    ...mission.tasks.map((task) => task.title),
    ...mission.workspaces.flatMap((workspace) => [
      workspaceLabel(workspace),
      workspace.branch,
    ]),
  ]
    .join('\n')
    .toLowerCase();
}

export function homeSections(state: AppState, query = ''): HomeSection[] {
  const needle = query.trim().toLowerCase();
  const found = missions(state).filter((mission) =>
    searchText(state, mission).includes(needle),
  );
  return MISSION_GROUPS.map((group) => ({
    ...group,
    missions: found.filter((mission) => mission.status === group.status),
  })).filter((section) => section.missions.length > 0);
}

function needsYouCount(state: AppState): number {
  return missions(state).filter((mission) => mission.status === 'needs-you')
    .length;
}

function isWaiting(state: AppState, ask: AskChat): boolean {
  return state.waitingSessions.includes(ask.session.id);
}

export function reviewsWaiting(state: AppState): number {
  return state.askChats.filter(
    (ask) => ask.reviewOf && !ask.archivedAt && isWaiting(state, ask),
  ).length;
}

export function otherChats(state: AppState): AskChat[] {
  const questions = new Set(missions(state).map(({ id }) => id));
  return asksNewestFirst(state).filter((ask) => !questions.has(ask.id));
}

export function otherChatWaits(state: AppState): boolean {
  return otherChats(state).some((ask) => isWaiting(state, ask));
}

export function homeBadgeCount(state: AppState): number {
  const waitingChats = otherChats(state).filter(
    (ask) => !ask.reviewOf && isWaiting(state, ask),
  );
  return needsYouCount(state) + waitingChats.length;
}

function workspaceToOpen(mission: Mission): string | undefined {
  const [need] = mission.needs;
  const run = mission.runs.find(({ id }) => id === need?.runId);
  const open = mission.workspaces
    .filter((workspace) => !workspace.archivedAt)
    .map(({ id }) => id);
  const ifOpen = (id: string | null | undefined) =>
    open.find((openId) => openId === id);
  return (
    ifOpen(run?.coordinatorWorkspaceId) ?? ifOpen(need?.workspaceId) ?? open[0]
  );
}

export function openTarget(mission: Mission): Href | null {
  if (mission.ask)
    return { pathname: '/ask/[id]', params: { id: mission.ask.id } };
  const id = workspaceToOpen(mission);
  return id ? { pathname: '/workspace/[id]', params: { id } } : null;
}
