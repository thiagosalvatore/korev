import type { Mission } from '../../korev-desktop/src/shared/missions';
import type { AppState, Workspace } from '../../korev-desktop/src/shared/model';

function openWorkspaces(mission: Mission): Workspace[] {
  return mission.workspaces.filter((workspace) => !workspace.archivedAt);
}

// Archiving a running worker wakes its lead, so the leads go first.
export function archiveOrder(mission: Mission): Workspace[] {
  const leads = new Set(mission.runs.map((run) => run.coordinatorWorkspaceId));
  const leadsWork = (workspace: Workspace) =>
    leads.has(workspace.id) || Boolean(workspace.coordinatesLanes);
  return openWorkspaces(mission).sort(
    (a, b) => Number(leadsWork(b)) - Number(leadsWork(a)),
  );
}

function hasRunningAgent(state: AppState, { ask, workspaces }: Mission) {
  const sessions = ask
    ? [ask.session]
    : workspaces.flatMap((workspace) => workspace.sessions);
  return sessions.some(({ id }) => state.runningSessions.includes(id));
}

export function archiveWarning(
  state: AppState,
  mission: Mission,
): string | null {
  const running = hasRunningAgent(state, mission);
  const finished = mission.kind === 'question' || mission.status === 'merged';
  if (finished && !running) return null;
  const count = openWorkspaces(mission).length;
  return [
    running ? 'Running agents stop.' : null,
    count > 1 ? `Korev archives its ${count} workspaces.` : null,
    'You can reopen it from History.',
  ]
    .filter(Boolean)
    .join(' ');
}
