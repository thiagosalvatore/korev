import { plannedTask } from '../shared/mission-plan';
import {
  taskIsRunning,
  type OrchestrationRun,
  type OrchestrationTask,
  type Workspace,
} from '../shared/model';
import {
  BUILDER_ROLE,
  REVIEWER_ROLE,
  type Team,
  type TeamRole,
} from '../shared/teams';

export const AGENTS_WITHOUT_ASKING = 2;

interface Mission {
  team: Team;
  lead: Workspace;
  runs: OrchestrationRun[];
}

function builds(role: TeamRole): boolean {
  return role.canEdit && role.joins !== 'planning' && role.id !== REVIEWER_ROLE;
}

export function builderOf(team: Team): TeamRole | null {
  return (
    team.roles.find((role) => role.id === BUILDER_ROLE) ??
    team.roles.find(builds) ??
    null
  );
}

export function roleOfTask(
  team: Team,
  task: Pick<OrchestrationTask, 'role'>,
): TeamRole | null {
  if (!task.role) return builderOf(team);
  return team.roles.find((role) => role.id === task.role) ?? null;
}

export function roleProblem(team: Team | null, id: string): string | null {
  if (!team) return 'This mission has no team, so it has no roles.';
  if (id === REVIEWER_ROLE)
    return 'Korev starts the reviewer by itself after each task.';
  if (team.roles.some((role) => role.id === id)) return null;
  const roles = team.roles.map((role) => role.id);
  return `There is no role ${id} in this team. Roles: ${roles.join(', ')}.`;
}

function startedTasks({ lead, runs }: Mission): OrchestrationTask[] {
  return runs
    .filter((run) => run.coordinatorWorkspaceId === lead.id)
    .flatMap((run) => run.tasks)
    .filter((task) => task.workspaceId !== null);
}

function onlyExplores(role: TeamRole | null): boolean {
  return role?.joins === 'planning' && !role.canEdit;
}

export function startProblem(
  mission: Mission,
  task: OrchestrationTask,
): string | null {
  const { team } = mission;
  if (team.addAgents === 'never')
    return 'This mission has one agent. Do the work yourself.';
  const started = startedTasks(mission);
  if (started.filter(taskIsRunning).length >= team.limits.agents)
    return `At most ${team.limits.agents} agents can work at once in this mission. Wait for a message that one finished.`;
  const role = roleOfTask(team, task);
  const isUsed = started.some(
    (other) => other !== task && roleOfTask(team, other)?.id === role?.id,
  );
  if (role?.joins === 'once' && isUsed)
    return `The role ${role.id} joins a mission only once.`;
  return null;
}

export function needsApproval(
  mission: Mission,
  task: OrchestrationTask,
): boolean {
  const { team, lead } = mission;
  if (task.approved || lead.unattended) return false;
  if (onlyExplores(roleOfTask(team, task))) return false;
  if (team.addAgents !== 'freely') return true;
  const builders = startedTasks(mission).filter(
    (other) => other !== task && !onlyExplores(roleOfTask(team, other)),
  );
  return builders.length >= AGENTS_WITHOUT_ASKING;
}

export function tasksToApprove(
  team: Team,
  run: OrchestrationRun,
  starting: OrchestrationTask,
) {
  const open = run.tasks.filter(
    (task) =>
      task === starting ||
      (task.status === 'pending' &&
        !task.approved &&
        !onlyExplores(roleOfTask(team, task))),
  );
  const ids = new Set(open.map(({ id }) => id));
  return open.map((task) => {
    const planned = plannedTask(task);
    return { ...planned, after: planned.after.filter((id) => ids.has(id)) };
  });
}
