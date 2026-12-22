import { missionGroups, type MissionGroup } from '../../shared/mission-labels';
import {
  findMission,
  type Mission,
  type MissionStatus,
} from '../../shared/missions';
import type { MissionRoute, UiState } from '../ui-store';

export interface SidebarGroup extends MissionGroup {
  rows: Mission[];
  unfolded: boolean;
}

const ROWS_SHOWN = 5;
const QUESTIONS_SHOWN = 3;

function rowsShown(status: MissionStatus): number {
  if (status === 'needs-you') return Infinity;
  return status === 'answered' ? QUESTIONS_SHOWN : ROWS_SHOWN;
}

export function isOnPage(mission: Mission, page: MissionRoute): boolean {
  return (
    (page.kind === 'mission' || page.kind === 'review') &&
    findMission([mission], page.id) !== undefined
  );
}

export function sidebarGroups(
  open: Mission[],
  page: MissionRoute,
  unfoldedGroups: UiState['unfoldedGroups'],
): SidebarGroup[] {
  return missionGroups(open).map((group) => {
    const unfolded = unfoldedGroups.includes(group.status);
    const limit = unfolded ? Infinity : rowsShown(group.status);
    return {
      ...group,
      unfolded: unfolded && group.missions.length > rowsShown(group.status),
      rows: group.missions.filter(
        (mission, index) => index < limit || isOnPage(mission, page),
      ),
    };
  });
}
