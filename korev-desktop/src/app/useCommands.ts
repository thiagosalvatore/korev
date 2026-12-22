import { useEffect, useRef } from 'react';
import { missionGroups } from '../shared/mission-labels';
import {
  primaryPr,
  type AppCommand,
  type AppState,
  type Workspace,
} from '../shared/model';
import { canMergeMission } from '../shared/merge-order';
import { findMission, missions } from '../shared/missions';
import { activeWorkspaces } from '../shared/workspaces';
import {
  activeSessionId,
  archiveWorkspace,
  clearPane,
  closeTab,
  createPr,
  fixErrors,
  focusComposer,
  focusedPane,
  mergePr,
  newChat,
  newChatInMission,
  newChatInPane,
  openAsk,
  openDiff,
  openSearch,
  openIn,
  openNewWorkspace,
  openNewWorkspaceLink,
  openPrPicker,
  openSettings,
  requestArchiveMission,
  selectWorkspace,
  toggleBoard,
  toggleGrid,
  toggleHandsFree,
  toggleRunScript,
} from './actions';
import { api, on } from './bridge';
import { paneWorkspaceId } from './grid';
import {
  CHANGES_TAB,
  hideWork,
  isWorkOnScreen,
  openMission,
  openMissionPage,
  openWork,
  showWork,
  TERMINAL_TAB,
} from './missions/navigation';
import {
  hideWorkOnScreen,
  workspaceOnScreen,
  workTabOnScreen,
} from './missions/shown-workspace';
import { openMergeDialog } from './missions/review/MergeDialog';
import { isOnPage, sidebarGroups } from './missions/sidebar-groups';
import { toast } from './ui/toast';
import { EMPTY_WORKSPACE_UI, getUi, setUi, tabKey } from './ui-store';

function openMissions(state: AppState) {
  return missions(state).filter(({ status }) => status !== 'archived');
}

function stepMission(state: AppState, step: number) {
  const all = missionGroups(openMissions(state)).flatMap(
    (group) => group.missions,
  );
  if (!all.length) return;
  const { missionPage } = getUi();
  const index = all.findIndex((mission) => isOnPage(mission, missionPage));
  const from = index < 0 && step < 0 ? 0 : index;
  openMission(all[(from + step + all.length) % all.length].id);
}

function openSidebarRow(state: AppState, command: AppCommand) {
  const { missionPage, unfoldedGroups } = getUi();
  const rows = sidebarGroups(
    openMissions(state),
    missionPage,
    unfoldedGroups,
  ).flatMap((group) => group.rows);
  const mission =
    rows[Number(command.slice(SELECT_WORKSPACE_PREFIX.length)) - 1];
  if (mission) openMission(mission.id);
}

function runMissionCommand(state: AppState, command: AppCommand) {
  if (command.startsWith(SELECT_WORKSPACE_PREFIX))
    return openSidebarRow(state, command);
  switch (command) {
    case 'previous-workspace':
      return stepMission(state, -1);
    case 'next-workspace':
      return stepMission(state, 1);
    case 'review-pr':
      return openMissionPage({ kind: 'pull-requests' });
    case 'new-workspace':
      return openMissionPage({ kind: 'home' });
    case 'show-settings':
      return openSettings();
    case 'toggle-board':
      return openMissionPage({ kind: 'missions', layout: 'board' });
    case 'toggle-grid':
      return openMissionPage({ kind: 'missions', layout: 'side-by-side' });
    case 'show-palette':
      return setUi({ palette: getUi().palette ? false : 'all' });
    case 'toggle-sidebar':
      return setUi({ sidebar: !getUi().sidebar });
    case 'merge-pr':
      return mergeOpenMission(state);
    case 'toggle-panel':
      return isWorkOnScreen() ? hideWorkOnScreen(state) : showWork();
    case 'toggle-zen': {
      const zen = !getUi().sidebar && !isWorkOnScreen();
      setUi({ sidebar: zen });
      return zen ? showWork() : hideWork();
    }
    case 'focus-composer':
      return focusMissionComposer();
    default:
      break;
  }
  const workspace = workspaceOnScreen(state, getUi().missionPage);
  if (workspace && !workspace.archivedAt)
    return runShownWorkspaceCommand(state, workspace, command);
  return runAppCommand(state, command);
}

function focusMissionComposer() {
  setUi({ missionPane: 'chat' });
  requestAnimationFrame(focusComposer);
}

function runShownWorkspaceCommand(
  state: AppState,
  workspace: Workspace,
  command: AppCommand,
) {
  const workTab = workTabOnScreen(state, getUi().missionPage);
  switch (command) {
    case 'new-chat':
      return void newChatInMission(state, workspace);
    case 'close-tab':
      return closeShownTab(state, workspace, workTab);
    case 'archive-workspace': {
      const mission = findMission(missions(state), workspace.id);
      return mission && requestArchiveMission(mission);
    }
    case 'quick-open':
      return setUi({ palette: getUi().palette ? false : 'files' });
    case 'toggle-terminal':
      return openWork(
        workspace.id,
        workTab === TERMINAL_TAB ? CHANGES_TAB : TERMINAL_TAB,
      );
    case 'run-script':
      openWork(workspace.id, TERMINAL_TAB);
      return void toggleRunScript(state, workspace);
    default:
      return runWorkspaceCommand(state, workspace, command);
  }
}

function closeShownTab(
  state: AppState,
  workspace: Workspace,
  workTab: string | null,
) {
  if (!isWorkOnScreen())
    return void closeTab(workspace, `chat:${activeSessionId(workspace)}`);
  const { extraTabs } = getUi().workspaces[workspace.id] ?? EMPTY_WORKSPACE_UI;
  const openTab = extraTabs.find(
    (tab) => tabKey(tab) === workTab && workTab !== CHANGES_TAB,
  );
  if (openTab) return void closeTab(workspace, tabKey(openTab));
  hideWorkOnScreen(state);
}

function mergeOpenMission(state: AppState) {
  const { missionPage } = getUi();
  if (missionPage.kind !== 'mission' && missionPage.kind !== 'review') return;
  const mission = findMission(missions(state), missionPage.id);
  if (mission && canMergeMission(mission)) return openMergeDialog(mission.id);
  toast('Nothing is ready to merge');
}

function runAppCommand(state: AppState, command: AppCommand) {
  switch (command) {
    case 'check-updates':
      return void checkForUpdates();
    case 'toggle-hands-free':
      return toggleHandsFree();
    case 'toggle-theme':
      return void api.updateSettings({
        theme: THEME_CYCLE[state.settings.theme],
      });
    case 'confirm-quit':
      return setUi({ quit: 'asking' });
    default:
      return undefined;
  }
}

async function checkForUpdates() {
  if (await api.checkForUpdates()) setUi({ updateOpen: true });
  else toast('Korev is up to date');
}

const SELECT_WORKSPACE_PREFIX = 'select-workspace-';
const THEME_CYCLE = { dark: 'light', light: 'dark', system: 'light' } as const;

function currentWorkspaceId(): string | null {
  const ui = getUi();
  if (ui.page.kind === 'grid') return paneWorkspaceId(focusedPane());
  if (ui.page.kind === 'workspace') return ui.workspaceId;
  return null;
}

function currentWorkspace(state: AppState): Workspace | null {
  const workspaceId = currentWorkspaceId();
  return state.workspaces.find((ws) => ws.id === workspaceId) ?? null;
}

function stepWorkspace(state: AppState, step: number) {
  const list = activeWorkspaces(state);
  if (!list.length) return;
  const index = list.findIndex((ws) => ws.id === getUi().workspaceId);
  selectWorkspace(list[(index + step + list.length) % list.length].id);
}

function activeTabKey(workspace: Workspace): string {
  return (
    (getUi().workspaces[workspace.id] ?? EMPTY_WORKSPACE_UI).activeKey ??
    `chat:${activeSessionId(workspace)}`
  );
}

export function runCommand(state: AppState, command: AppCommand) {
  if (getUi().newUi) return runMissionCommand(state, command);
  const workspace = currentWorkspace(state);
  if (command.startsWith(SELECT_WORKSPACE_PREFIX)) {
    const target =
      activeWorkspaces(state)[
        Number(command.slice(SELECT_WORKSPACE_PREFIX.length)) - 1
      ];
    if (target) selectWorkspace(target.id);
    return;
  }
  switch (command) {
    case 'new-workspace':
      return openNewWorkspace(null);
    case 'show-settings':
      return openSettings();
    case 'check-updates':
    case 'toggle-hands-free':
    case 'toggle-theme':
    case 'confirm-quit':
      return runAppCommand(state, command);
    case 'show-palette':
      return setUi({ palette: getUi().palette ? false : 'all' });
    case 'quick-open':
      return setUi({ palette: getUi().palette ? false : 'files' });
    case 'toggle-sidebar':
      return setUi({ sidebar: !getUi().sidebar });
    case 'toggle-panel':
      return setUi({ panel: !getUi().panel });
    case 'toggle-terminal':
      return setUi((ui) => ({
        terminal: !(ui.terminal && ui.panel),
        panel: true,
      }));
    case 'toggle-zen': {
      const zen = !getUi().sidebar && !getUi().panel;
      return setUi({ sidebar: zen, panel: zen });
    }
    case 'toggle-grid':
      return toggleGrid();
    case 'toggle-board':
      return toggleBoard();
    case 'previous-workspace':
      return stepWorkspace(state, -1);
    case 'next-workspace':
      return stepWorkspace(state, 1);
    case 'focus-composer':
      return focusComposer();
    case 'review-pr':
      return openPrPicker('review');
    default:
      break;
  }
  const { page, grid } = getUi();
  if (page.kind === 'grid' && command === 'close-tab')
    return clearPane(grid.focused);
  if (!workspace || workspace.archivedAt) return;
  if (page.kind === 'grid' && command === 'new-chat')
    return void newChatInPane(
      grid.focused,
      workspace,
      state.settings.defaultAgent,
    );
  switch (command) {
    case 'new-chat':
      return void newChat(workspace, state.settings.defaultAgent);
    case 'close-tab':
      return void closeTab(workspace, activeTabKey(workspace));
    case 'archive-workspace':
      return void archiveWorkspace(state, workspace);
    case 'run-script':
      return void toggleRunScript(state, workspace);
    default:
      return runWorkspaceCommand(state, workspace, command);
  }
}

function runWorkspaceCommand(
  state: AppState,
  workspace: Workspace,
  command: AppCommand,
) {
  const pr = primaryPr(
    workspace,
    state.runtime[workspace.id],
    getUi().workspaces[workspace.id]?.prUrl,
  );
  switch (command) {
    case 'open-in':
      return void openIn(workspace, state.settings.editor);
    case 'create-pr':
      return void createPr(state, workspace);
    case 'merge-pr':
      return void (pr && mergePr(workspace, pr));
    case 'fix-errors':
      return void (pr && fixErrors(workspace, pr));
    case 'open-diff':
      return openDiff(workspace.id);
    case 'search-files':
      return openSearch(workspace.id);
    case 'cancel-agent':
      return void api.stop(activeSessionId(workspace));
    default:
      return runAppCommand(state, command);
  }
}

export function useCommands(state: AppState | null) {
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  });
  useEffect(() => {
    const stopCommands = on('command', (command) => {
      if (latest.current) runCommand(latest.current, command);
    });
    const stopFocus = on('focus-workspace', (workspaceId) => {
      const known = latest.current?.workspaces.some(
        (workspace) => workspace.id === workspaceId,
      );
      if (known || !getUi().newUi) selectWorkspace(workspaceId);
    });
    const stopFocusAsk = on('focus-ask', (askChatId) => openAsk(askChatId));
    const stopToasts = on('toast', ({ title, tone }) => toast(title, tone));
    return () => {
      stopCommands();
      stopFocus();
      stopFocusAsk();
      stopToasts();
    };
  }, []);
  const loaded = state !== null;
  useEffect(() => {
    if (!loaded) return undefined;
    const openLinks = async () => {
      for (const link of await api.takeLinks())
        if (latest.current) openNewWorkspaceLink(latest.current, link);
    };
    void openLinks();
    return on('open-link', () => void openLinks());
  }, [loaded]);
}
