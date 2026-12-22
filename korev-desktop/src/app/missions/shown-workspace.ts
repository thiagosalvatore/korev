import { findMission, missions, type Mission } from '../../shared/missions';
import type { AppState, Workspace } from '../../shared/model';
import { getUi, useUi, type MissionRoute } from '../ui-store';
import { closeEmptyWork, hideWork, isWorkOnScreen } from './navigation';

type OpenMission = Extract<MissionRoute, { kind: 'mission' }>;

export interface ShownWorkspaces {
  lead: Workspace | null;
  focused: Workspace | null;
}

function leadWorkspace({ workspaces, runs }: Mission): Workspace | null {
  const open = workspaces.filter((workspace) => !workspace.archivedAt);
  const topRun = runs.find((run) => run.parentRunId === null);
  return (
    open.find(({ id }) => id === topRun?.coordinatorWorkspaceId) ??
    open[0] ??
    workspaces[0] ??
    null
  );
}

export function shownWorkspaces(
  mission: Mission,
  route: OpenMission,
): ShownWorkspaces {
  const lead = leadWorkspace(mission);
  const opened = mission.workspaces.find(
    (workspace) =>
      workspace.id === route.id && (route.focus || !workspace.archivedAt),
  );
  const opensMission = route.id === mission.id && !route.focus;
  if (!opened || opensMission) return { lead, focused: null };
  if (!mission.tasks.length) return { lead: opened, focused: null };
  if (opened === lead && !route.focus) return { lead, focused: null };
  return { lead, focused: opened };
}

export function hasOpenPlan({ plan }: Workspace): boolean {
  return plan?.approvedAt === null;
}

export function showsTasks(mission: Mission, focused: Workspace | null) {
  return !focused && mission.tasks.length > 0;
}

function hasWork(
  state: AppState,
  mission: Mission,
  lead: Workspace,
  focused: Workspace | null,
): boolean {
  const runtime = state.runtime[lead.id];
  return Boolean(
    focused ||
    mission.tasks.length ||
    hasOpenPlan(lead) ||
    runtime?.stats?.additions ||
    runtime?.stats?.deletions ||
    runtime?.prs.length ||
    runtime?.setupError ||
    lead.checkRuns?.some((run) => run.state === 'failed'),
  );
}

export function useOpensWork(
  state: AppState,
  mission: Mission,
  lead: Workspace,
  focused: Workspace | null,
): boolean {
  const pickedTab = useUi((ui) => Boolean(ui.workspaces[lead.id]?.workKey));
  return pickedTab || hasWork(state, mission, lead, focused);
}

export function useWorkBesideChat(opensWork: boolean): boolean {
  return useUi((ui) => !ui.workHidden && (opensWork || ui.workOpened));
}

function shownOnRoute(state: AppState, route: MissionRoute) {
  if (route.kind !== 'mission') return null;
  const mission = findMission(missions(state), route.id);
  return mission ? { mission, ...shownWorkspaces(mission, route) } : null;
}

export function hideWorkOnScreen(state: AppState) {
  const shown = shownOnRoute(state, getUi().missionPage);
  if (!shown?.lead) return hideWork();
  const { mission, lead, focused } = shown;
  if (hasWork(state, mission, lead, focused)) return hideWork();
  closeEmptyWork(lead.id);
}

export function workTabOnScreen(
  state: AppState,
  route: MissionRoute,
): string | null {
  const shown = shownOnRoute(state, route);
  if (!shown || !isWorkOnScreen() || showsTasks(shown.mission, shown.focused))
    return null;
  const workspace = shown.focused ?? shown.lead;
  return (workspace && getUi().workspaces[workspace.id]?.workKey) ?? null;
}

export function workspaceOnScreen(
  state: AppState,
  route: MissionRoute,
): Workspace | null {
  const shown = shownOnRoute(state, route);
  const focused = shown?.focused;
  if (focused && !focused.archivedAt && isWorkOnScreen()) return focused;
  return shown?.lead ?? null;
}

export function isWorker(state: AppState, workspaceId: string): boolean {
  const shown = shownOnRoute(state, {
    kind: 'mission',
    id: workspaceId,
    focus: true,
  });
  return Boolean(shown?.focused && shown.focused !== shown.lead);
}
