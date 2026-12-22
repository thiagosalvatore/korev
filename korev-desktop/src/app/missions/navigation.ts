import { getUi, setUi, type MissionRoute } from '../ui-store';

export function openMissionPage(missionPage: MissionRoute) {
  setUi((ui) => ({
    missionPage,
    pageBeforeSettings:
      missionPage.kind === 'settings' && ui.missionPage.kind !== 'settings'
        ? ui.missionPage
        : ui.pageBeforeSettings,
  }));
}

export function closeSettings() {
  openMissionPage(getUi().pageBeforeSettings);
}

export function openMission(id: string) {
  openMissionPage({ kind: 'mission', id });
}

export function isMissionOpen(id: string): boolean {
  const { missionPage } = getUi();
  return missionPage.kind === 'mission' && missionPage.id === id;
}
