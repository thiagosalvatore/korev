import type { AppState } from '../../shared/model';
import { missions } from '../../shared/missions';
import { setUi, type MissionRoute } from '../ui-store';

export function openMissionPage(missionPage: MissionRoute) {
  setUi({ missionPage });
}

export function openMission(id: string) {
  openMissionPage({ kind: 'mission', id });
}

export function openMissionOf(state: AppState, workspaceId: string) {
  const mission = missions(state).find((entry) =>
    entry.workspaces.some((workspace) => workspace.id === workspaceId),
  );
  if (mission) openMission(mission.id);
}
