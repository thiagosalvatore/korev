import { missionTeam } from '../shared/missions';
import type { ChatSession, Workspace } from '../shared/model';
import type { Team, TeamRole } from '../shared/teams';
import { AGENTS } from './agents';
import type { PersistedState } from './store';

const WORKS_ALONE =
  'This mission has one agent. Do all of the work yourself, and do not start other agents.';
const READ_ONLY =
  'You cannot change files in this workspace: your Mac refuses it. Report what you find.';
const CAN_WRITE_NOTES = 'You can write notes in the .context directory.';

type TeamState = Pick<PersistedState, 'workspaces' | 'runs'>;

export function roleOf(
  team: Team | null,
  session: ChatSession,
): TeamRole | null {
  return team?.roles.find((role) => role.id === session.role) ?? null;
}

function readOnlyLines(session: ChatSession): string[] {
  return AGENTS[session.agent].hasOwnReadOnlySandbox
    ? [READ_ONLY]
    : [READ_ONLY, CAN_WRITE_NOTES];
}

export function teamInstructions(
  state: TeamState,
  workspace: Workspace,
  session: ChatSession,
): string[] {
  const team = missionTeam(state, workspace.id);
  if (!team) return [];
  const role = roleOf(team, session);
  if (role)
    return [
      role.prompt,
      ...(role.canEdit ? [] : readOnlyLines(session)),
    ].filter(Boolean);
  if (!workspace.teamCopy) return [];
  return [
    team.addAgents === 'never' ? WORKS_ALONE : '',
    team.lead.prompt,
  ].filter(Boolean);
}
