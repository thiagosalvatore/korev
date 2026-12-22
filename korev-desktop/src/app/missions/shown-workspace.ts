import { findMission, missions, type Mission } from '../../shared/missions';
import type { AppState, Workspace } from '../../shared/model';
import { getUi, type MissionRoute } from '../ui-store';
import { isWorkOnScreen } from './navigation';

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

function shownOnRoute(state: AppState, route: MissionRoute) {
  if (route.kind !== 'mission') return null;
  const mission = findMission(missions(state), route.id);
  return mission ? { mission, ...shownWorkspaces(mission, route) } : null;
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
