import { inStatusOrder } from '../../shared/mission-labels';
import type { Mission } from '../../shared/missions';
import { activeSessionId } from '../actions';
import { shownWorkspaces } from './shown-workspace';

const PANES = 4;

type Slot = string | null;

export function missionsWithAChat(missions: Mission[]): Mission[] {
  return inStatusOrder(missions).filter(
    ({ ask, workspaces }) => ask !== null || workspaces.length > 0,
  );
}

export function missionsInPanes(missions: Mission[], slots: Slot[]): Mission[] {
  const all = missionsWithAChat(missions);
  const free = all.filter(({ id }) => !slots.includes(id));
  return Array.from({ length: PANES }).flatMap(
    (_, index) =>
      all.find(({ id }) => id === slots[index]) ?? free.shift() ?? [],
  );
}

export function withPick(shown: string[], index: number, id: string): string[] {
  const replaced = shown[index];
  return shown.map((current, at) => {
    if (at === index) return id;
    return current === id ? replaced : current;
  });
}

export function chatInPane(mission: Mission) {
  const question = mission.needs.find(({ kind }) => kind === 'answer');
  const asking = mission.workspaces.find(
    ({ id }) => id === question?.workspaceId,
  );
  const workspace =
    asking ??
    shownWorkspaces(mission, { kind: 'mission', id: mission.id }).lead;
  if (!workspace) return null;
  const sessionId =
    (asking && question?.sessionId) ?? activeSessionId(workspace);
  const session = workspace.sessions.find(({ id }) => id === sessionId);
  return session ? { workspace, session } : null;
}
