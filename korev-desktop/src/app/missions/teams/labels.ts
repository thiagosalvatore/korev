import type { IconName } from '../../../design-system';
import type { AppState } from '../../../shared/model';
import {
  AUTO_TEAM_ID,
  BUILDER_ROLE,
  ONE_AGENT_TEAM_ID,
  REVIEWER_ROLE,
  type AddAgents,
  type Joins,
  type Team,
  type TeamCheckTime,
  type TeamEntry,
} from '../../../shared/teams';

const TEAM_ICONS: Record<string, IconName> = {
  [AUTO_TEAM_ID]: 'zap',
  [ONE_AGENT_TEAM_ID]: 'bot',
};
const ROLE_ICONS: Record<string, IconName> = {
  [BUILDER_ROLE]: 'code',
  [REVIEWER_ROLE]: 'eye',
  scout: 'search',
  security: 'shield',
};

export const teamIcon = (id: string): IconName => TEAM_ICONS[id] ?? 'users';
export const roleIcon = (id: string): IconName => ROLE_ICONS[id] ?? 'bot';

export const JOINS_LABELS: Record<Joins, string> = {
  'when-needed': 'When needed',
  'each-task': '1 per task',
  once: '1 per mission',
  planning: 'Only while planning',
};
export const CHECK_TIME_LABELS: Record<TeamCheckTime, string> = {
  'each-task': 'After each task',
  'before-pr': 'Before the PR',
  'before-merge': 'Before merge',
};
export const ADD_AGENTS_LABELS: Record<AddAgents, string> = {
  ask: 'Show me the plan first',
  freely: 'Add up to 2 without asking',
  'always-ask': 'Show me a plan for small work too',
  never: 'Never add agents',
};

export function optionsOf<T extends string>(labels: Record<T, string>) {
  return Object.entries<string>(labels).map(([value, label]) => ({
    value,
    label,
  }));
}

export function aboutTeam({ description, limits }: Team): string {
  if (description) return description;
  const agents = limits.agents === 1 ? '1 agent' : `${limits.agents} agents`;
  return `Up to ${agents} at once.`;
}

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

export function membersOf(id: string, { roles }: Team): string {
  if (id === AUTO_TEAM_ID)
    return 'Starts with one agent, adds more when needed';
  if (!roles.length) return 'One agent';
  return ['Lead', ...roles.map((role) => capital(role.id))].join(', ');
}

export function repoName(state: AppState, repoId: string | null): string {
  return state.repos.find(({ id }) => id === repoId)?.name ?? '';
}

export interface TeamGroup {
  key: string;
  title: string;
  about: string;
  empty: string;
  teams: TeamEntry[];
}

export function teamGroups(state: AppState, teams: TeamEntry[]): TeamGroup[] {
  const from = (source: TeamEntry['source']) =>
    teams.filter((team) => team.source === source);
  return [
    {
      key: 'built-in',
      title: 'Built into Korev',
      about: 'Always there, in every repository.',
      empty: '',
      teams: from('built-in'),
    },
    {
      key: 'personal',
      title: 'Yours',
      about: 'Only you see these. They work in every repository.',
      empty: 'No teams yet. Make a new team, or copy another one.',
      teams: from('personal'),
    },
    ...state.repos.map(({ id, name }) => ({
      key: id,
      title: `Shared in ${name}`,
      about: `Files in the repository. Everyone who works in ${name} gets them, and they work only there.`,
      empty: `No shared teams. Add a file to .korev/teams in ${name} to make one.`,
      teams: teams.filter(({ repoId }) => repoId === id),
    })),
  ];
}
