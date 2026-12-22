import type { Href } from 'expo-router';
import { MISSION_GROUPS } from '../../korev-desktop/src/shared/mission-labels';
import {
  missions,
  type Mission,
} from '../../korev-desktop/src/shared/missions';
import type { AppState } from '../../korev-desktop/src/shared/model';
import { asksWaitingForYou } from '../../korev-desktop/src/shared/workspaces';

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
    ...mission.workspaces.map((workspace) => workspace.branch),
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

export function needsYouCount(state: AppState): number {
  return missions(state).filter((mission) => mission.status === 'needs-you')
    .length;
}

export function reviewsWaiting(state: AppState): number {
  return asksWaitingForYou(state).filter((ask) => ask.reviewOf).length;
}

function workspaceToOpen(mission: Mission): string | undefined {
  const [need] = mission.needs;
  const run = mission.runs.find(({ id }) => id === need?.runId);
  const lead = mission.workspaces.find((workspace) => !workspace.archivedAt);
  return run?.coordinatorWorkspaceId ?? need?.workspaceId ?? lead?.id;
}

export function openTarget(mission: Mission): Href | null {
  if (mission.ask)
    return { pathname: '/ask/[id]', params: { id: mission.ask.id } };
  const id = workspaceToOpen(mission);
  return id ? { pathname: '/workspace/[id]', params: { id } } : null;
}
