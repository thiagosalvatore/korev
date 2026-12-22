import type { ChatSession, Workspace } from '../shared/model';
import {
  REVIEWER_ROLE,
  type Joins,
  type Team,
  type TeamRole,
} from '../shared/teams';
import { AGENTS } from './agents';
import { AGENTS_WITHOUT_ASKING } from './team-workers';

const WORKS_ALONE =
  'This mission has one agent. Do all of the work yourself, and do not start other agents.';
const READ_ONLY =
  'You cannot change files in this workspace: your Mac refuses it. Report what you find.';
const CAN_WRITE_NOTES = 'You can write notes in the .context directory.';
const LEADS =
  'You lead this mission. Do small work, a bug fix or a question yourself. Only when the work splits into separate parts, make one task for each part with `korev task create`, with its order (--deps), its role (--role) and how to know that it is done (--done-when), and start the ready ones with `korev worker start`.';
const TASKS_KEEP_THEIR_BRANCH =
  'Each task keeps its own branch and gets its own pull request, and Korev merges them in order. Do not merge, cherry-pick or copy the work of a worker into your branch, because it would ship twice. When every task is done, read the changes in the worktrees of the workers and tell the user the result.';
const ASKS_FIRST =
  'Korev shows your tasks to the user before the first worker starts. Do not ask the user yourself, and do not write a separate plan for it.';
const ASKS_ABOUT_MORE =
  'Korev shows your tasks to the user before it starts more than that.';
const WHEN_IT_JOINS: Record<Joins, string> = {
  'when-needed': 'when needed',
  'each-task': 'one for each task',
  once: 'once in a mission',
  planning: 'before you make the tasks, to explore',
};

export interface TeamInstructions {
  lines: string[];
  splitsWithTasks: boolean;
}

export const NO_TEAM: TeamInstructions = { lines: [], splitsWithTasks: false };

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

function roleLine({ id, joins, canEdit }: TeamRole): string {
  const access = canEdit ? '' : ', cannot change files';
  return `- ${id}: ${WHEN_IT_JOINS[joins]}${access}`;
}

function asksLine({ addAgents }: Team): string {
  return addAgents === 'freely'
    ? `${AGENTS_WITHOUT_ASKING} workers can start at once. ${ASKS_ABOUT_MORE}`
    : ASKS_FIRST;
}

function leadLines(team: Team, workspace: Workspace): string[] {
  const roles = team.roles.filter((role) => role.id !== REVIEWER_ROLE);
  return [
    LEADS,
    TASKS_KEEP_THEIR_BRANCH,
    workspace.unattended ? '' : asksLine(team),
    `At most ${team.limits.agents} workers can work at once.`,
    roles.length ? ['Roles:', ...roles.map(roleLine)].join('\n') : '',
  ];
}

export function teamInstructions(
  team: Team | null,
  workspace: Workspace,
  session: ChatSession,
  startedAcrossRepos: boolean,
): TeamInstructions {
  if (!team) return NO_TEAM;
  const role = roleOf(team, session);
  const instructions = (...lines: string[]) => ({
    lines: lines.filter(Boolean),
    splitsWithTasks: role !== null || !startedAcrossRepos,
  });
  if (role)
    return instructions(
      role.prompt,
      ...(role.canEdit ? [] : readOnlyLines(session)),
    );
  if (!workspace.teamCopy) return instructions();
  if (team.addAgents === 'never')
    return instructions(WORKS_ALONE, team.lead.prompt);
  const lead = startedAcrossRepos ? [] : leadLines(team, workspace);
  return instructions(...lead, team.lead.prompt);
}
