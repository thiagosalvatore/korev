import { missionTeam } from '../shared/missions';
import type { ChatSession, Workspace } from '../shared/model';
import type { Team, TeamRole } from '../shared/teams';
import type { PersistedState } from './store';

const WORKS_ALONE =
  'This mission has one agent. Do all of the work yourself, and do not start other agents.';
const READ_ONLY =
  'You cannot change files in this workspace: your Mac refuses it. You can write notes in the .context directory. Report what you find.';

type TeamState = Pick<PersistedState, 'workspaces' | 'runs'>;

export function roleOf(
  team: Team | null,
  session: ChatSession,
): TeamRole | null {
  return team?.roles.find((role) => role.id === session.role) ?? null;
}

export function teamInstructions(
  state: TeamState,
  workspace: Workspace,
  session: ChatSession,
): string[] {
  const team = missionTeam(state, workspace.id);
  if (!team) return [];
  const role = roleOf(team, session);
  if (role) return [role.prompt, role.canEdit ? '' : READ_ONLY].filter(Boolean);
  if (!workspace.teamCopy) return [];
  return [
    team.addAgents === 'never' ? WORKS_ALONE : '',
    team.lead.prompt,
  ].filter(Boolean);
}
