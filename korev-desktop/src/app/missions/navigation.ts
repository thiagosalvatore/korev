import { getUi, setUi, type MissionRoute } from '../ui-store';

export function openMissionPage(missionPage: MissionRoute) {
  setUi({ missionPage });
}

export function openMission(id: string) {
  openMissionPage({ kind: 'mission', id });
}

export function isMissionOpen(id: string): boolean {
  const { missionPage } = getUi();
  return missionPage.kind === 'mission' && missionPage.id === id;
}
