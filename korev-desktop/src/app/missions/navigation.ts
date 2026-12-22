import {
  getUi,
  setUi,
  updateWorkspaceUi,
  type MissionRoute,
} from '../ui-store';

export const AGENT_CHAT_TAB = 'agent-chat';
export const CHANGES_TAB = 'diff';
export const CHECKS_TAB = 'checks';
export const PLAN_TAB = 'plan';
export const PREVIEW_TAB = 'preview';
export const TERMINAL_TAB = 'terminal';

export function openMissionPage(missionPage: MissionRoute) {
  setUi((ui) => ({
    missionPage,
    missionPane: null,
    workOpened: false,
    archivingMission: null,
    renamingMission: null,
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

export function openWork(workspaceId: string, workKey?: string) {
  if (workKey) updateWorkspaceUi(workspaceId, () => ({ workKey }));
  setUi({
    missionPage: { kind: 'mission', id: workspaceId, focus: true },
    missionPane: 'work',
    workHidden: false,
    workOpened: true,
  });
}

export function showWork() {
  setUi({ workHidden: false, workOpened: true, missionPane: 'work' });
}

export function openTasks(missionId: string) {
  openMission(missionId);
  showWork();
}

export function hideWork() {
  setUi({ workHidden: true, workOpened: false, missionPane: 'chat' });
}

export function closeEmptyWork(workspaceId: string) {
  updateWorkspaceUi(workspaceId, () => ({ workKey: null }));
  setUi({ workOpened: false, missionPane: 'chat' });
}

export function isWorkOnScreen(): boolean {
  return Boolean(
    document.querySelector('[data-mission-work]')?.checkVisibility(),
  );
}

export function isMissionOpen(id: string): boolean {
  const { missionPage } = getUi();
  return missionPage.kind === 'mission' && missionPage.id === id;
}
