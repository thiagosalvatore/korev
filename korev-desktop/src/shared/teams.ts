import {
  AGENT_KINDS,
  MAX_CHECK_ROUNDS,
  MAX_WAKES_PER_RUN,
  REPO_CHECK_TIMES,
  type AgentKind,
  type ModelSetting,
  type RepoConfig,
  type Settings,
} from './model';
import { isTable, type Table } from './repo-settings';

export const JOINS = ['when-needed', 'each-task', 'once', 'planning'] as const;
export type Joins = (typeof JOINS)[number];

export const ADD_AGENTS = ['ask', 'always-ask', 'never', 'freely'] as const;
export type AddAgents = (typeof ADD_AGENTS)[number];

export const TEAM_CHECK_TIMES = [...REPO_CHECK_TIMES, 'before-merge'] as const;
export type TeamCheckTime = (typeof TEAM_CHECK_TIMES)[number];

export interface TeamAgent {
  agent: AgentKind;
  model: string;
  effort: string;
  prompt: string;
}

export interface TeamRole extends TeamAgent {
  id: string;
  joins: Joins;
  canEdit: boolean;
}

export interface TeamCheck {
  name: string;
  run: string;
  when: TeamCheckTime;
}

export interface Team {
  name: string;
  description: string;
  addAgents: AddAgents;
  lead: TeamAgent;
  roles: TeamRole[];
  checks: TeamCheck[];
  steps: { checks: boolean; review: boolean; merge: boolean; attempts: number };
  limits: { agents: number; messages: number; cost: number | null };
}

export interface AutoTeamChoices {
  addAgents: AddAgents;
  agents: number;
  cost: number | null;
  builder: ModelSetting | null;
}

const DEFAULT_AGENT_LIMIT = 4;

export const DEFAULT_AUTO_TEAM: AutoTeamChoices = {
  addAgents: 'ask',
  agents: DEFAULT_AGENT_LIMIT,
  cost: null,
  builder: null,
};

export const BUILDER_ROLE = 'builder';
export const REVIEWER_ROLE = 'reviewer';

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

class TeamFileError extends Error {
  constructor(
    readonly key: string,
    problem: string,
  ) {
    super(`${key} ${problem}`);
  }
}

export interface TeamFileProblem {
  message: string;
  line: number | null;
}

export interface TeamEntry {
  id: string;
  source: 'built-in' | 'personal' | 'repo';
  repoId: string | null;
  file: string | null;
  name: string;
  team: Team | null;
  problem: TeamFileProblem | null;
}

export const AUTO_TEAM_ID = 'auto';
export const ONE_AGENT_TEAM_ID = 'one-agent';
export const DEFAULT_TEAM_ID = 'default';

class Reader {
  constructor(
    private readonly values: Table,
    private readonly path = '',
  ) {}

  private at(key: string): string {
    return this.path ? `${this.path}.${key}` : key;
  }

  private read<T>(
    key: string,
    fallback: T | undefined,
    accepts: (value: unknown) => boolean,
    expected: string,
  ): T {
    const value = this.values[key];
    if (value === undefined) {
      if (fallback !== undefined) return fallback;
      throw new TeamFileError(this.at(key), 'is missing');
    }
    if (accepts(value)) return value as T;
    throw new TeamFileError(this.at(key), `must be ${expected}`);
  }

  text(key: string, fallback?: string): string {
    return this.read(
      key,
      fallback,
      (value) => typeof value === 'string',
      'text',
    );
  }

  flag(key: string, fallback: boolean): boolean {
    return this.read(
      key,
      fallback,
      (value) => typeof value === 'boolean',
      'true or false',
    );
  }

  count(key: string, fallback: number): number {
    return this.read(
      key,
      fallback,
      (value) => Number.isInteger(value) && Number(value) >= 0,
      'a whole number',
    );
  }

  amount(key: string): number | null {
    return this.read<number | null>(
      key,
      null,
      (value) => typeof value === 'number' && value > 0,
      'a number above 0',
    );
  }

  oneOf<T extends string>(key: string, options: readonly T[], fallback?: T): T {
    return this.read(
      key,
      fallback,
      (value) => options.includes(value as T),
      `one of ${options.join(', ')}`,
    );
  }

  section(key: string): Reader {
    const values = this.read<Table>(key, {}, isTable, 'a section');
    return new Reader(values, this.at(key));
  }

  list<T>(key: string, entry: (reader: Reader) => T): T[] {
    const isList = (value: unknown) =>
      Array.isArray(value) && value.every(isTable);
    return this.read<Table[]>(key, [], isList, 'a list of sections').map(
      (values, index) =>
        entry(new Reader(values, `${this.at(key)}[${index + 1}]`)),
    );
  }

  only(known: string[]): this {
    const unknown = Object.keys(this.values).find(
      (key) => !known.includes(key),
    );
    if (unknown)
      throw new TeamFileError(this.at(unknown), 'is not a known key');
    return this;
  }
}

function agentFrom(reader: Reader): TeamAgent {
  return {
    agent: reader.oneOf('agent', AGENT_KINDS),
    model: reader.text('model', ''),
    effort: reader.text('effort', ''),
    prompt: reader.text('prompt', ''),
  };
}

const AGENT_KEYS = ['agent', 'model', 'effort', 'prompt'];

function roleFrom(reader: Reader): TeamRole {
  reader.only(['id', 'joins', 'can_edit', ...AGENT_KEYS]);
  return {
    id: reader.text('id'),
    ...agentFrom(reader),
    joins: reader.oneOf('joins', JOINS, 'when-needed'),
    canEdit: reader.flag('can_edit', true),
  };
}

function checkFrom(reader: Reader): TeamCheck {
  reader.only(['name', 'run', 'when']);
  return {
    name: reader.text('name'),
    run: reader.text('run'),
    when: reader.oneOf('when', TEAM_CHECK_TIMES, 'each-task'),
  };
}

function refuseRepeatedIds(roles: TeamRole[]) {
  const repeated = roles.findIndex((role, index) =>
    roles.slice(0, index).some((other) => other.id === role.id),
  );
  if (repeated >= 0)
    throw new TeamFileError(`roles[${repeated + 1}].id`, 'is used twice');
}

function teamFrom(reader: Reader): Team {
  reader.only([
    'name',
    'description',
    'add_agents',
    'lead',
    'roles',
    'checks',
    'steps',
    'limits',
  ]);
  const steps = reader
    .section('steps')
    .only(['checks', 'review', 'merge', 'attempts']);
  const limits = reader.section('limits').only(['agents', 'messages', 'cost']);
  const team: Team = {
    name: reader.text('name'),
    description: reader.text('description', ''),
    addAgents: reader.oneOf('add_agents', ADD_AGENTS, 'ask'),
    lead: agentFrom(reader.section('lead').only(AGENT_KEYS)),
    roles: reader.list('roles', roleFrom),
    checks: reader.list('checks', checkFrom),
    steps: {
      checks: steps.flag('checks', true),
      review: steps.flag('review', true),
      merge: steps.flag('merge', false),
      attempts: steps.count('attempts', MAX_CHECK_ROUNDS),
    },
    limits: {
      agents: limits.count('agents', DEFAULT_AGENT_LIMIT),
      messages: limits.count('messages', MAX_WAKES_PER_RUN),
      cost: limits.amount('cost'),
    },
  };
  refuseRepeatedIds(team.roles);
  return team;
}

export type TeamReading =
  | { ok: true; value: Team }
  | { ok: false; message: string; key: string };

export function teamFromTable(values: Table): TeamReading {
  try {
    return { ok: true, value: teamFrom(new Reader(values)) };
  } catch (error) {
    if (error instanceof TeamFileError)
      return { ok: false, message: error.message, key: error.key };
    throw error;
  }
}

const TABLE_HEADER = /^\s*\[\[?\s*(\w+)\s*\]/;
const KEY_PATH = /^(?:(\w+)(?:\[(\d+)\])?\.)?(.+)$/;

// ponytail: a line scan, so a multi-line prompt that looks like TOML can give
// the wrong line. A parser that keeps positions would fix it.
export function lineOfKey(source: string, keyPath: string): number | null {
  const [, section = '', position = '1', key] = KEY_PATH.exec(keyPath) ?? [];
  let current = '';
  let seen = 0;
  let headerLine: number | null = null;
  for (const [index, line] of source.split('\n').entries()) {
    const header = TABLE_HEADER.exec(line)?.[1];
    if (header) {
      current = header;
      if (header === section) seen += 1;
      if (header === section && seen === Number(position))
        headerLine = index + 1;
      if (!section && header === key) return index + 1;
      continue;
    }
    const inSection = section ? seen === Number(position) : true;
    if (current === section && inSection && line.split('=')[0].trim() === key)
      return index + 1;
  }
  return headerLine;
}

export function teamToTable(team: Team): Table {
  const { cost, ...limits } = team.limits;
  return {
    name: team.name,
    description: team.description,
    add_agents: team.addAgents,
    lead: { ...team.lead },
    roles: team.roles.map(({ canEdit, ...role }) => ({
      ...role,
      can_edit: canEdit,
    })),
    checks: team.checks.map((check) => ({ ...check })),
    steps: { ...team.steps },
    limits: cost === null ? limits : { ...limits, cost },
  };
}

export function loadout(
  { agent, model, effort }: TeamAgent,
  { defaultModels, defaultEffort }: Settings,
): Pick<TeamAgent, 'agent' | 'model' | 'effort'> {
  return {
    agent,
    model: model || defaultModels[agent],
    effort: effort || defaultEffort[agent],
  };
}

function defaultAgent(settings: Settings): TeamAgent {
  const agent = settings.defaultAgent;
  return {
    agent,
    model: settings.defaultModels[agent],
    effort: settings.defaultEffort[agent],
    prompt: '',
  };
}

export function autoTeam(settings: Settings): Team {
  const lead = defaultAgent(settings);
  const { agent, model, effort } = settings.reviewModel ?? lead;
  return {
    name: 'Auto',
    description:
      'One agent starts. It asks to add others only when the work splits into separate parts.',
    addAgents: 'ask',
    lead,
    roles: [
      { ...lead, id: BUILDER_ROLE, joins: 'when-needed', canEdit: true },
      {
        agent,
        model,
        effort,
        prompt: '',
        id: REVIEWER_ROLE,
        joins: 'each-task',
        canEdit: false,
      },
    ],
    checks: [],
    steps: {
      checks: true,
      review: true,
      merge: false,
      attempts: MAX_CHECK_ROUNDS,
    },
    limits: {
      agents: DEFAULT_AGENT_LIMIT,
      messages: MAX_WAKES_PER_RUN,
      cost: null,
    },
  };
}

export function soloTeam(settings: Settings): Team {
  const auto = autoTeam(settings);
  return {
    ...auto,
    name: 'One agent',
    description: 'One agent does everything and never adds others.',
    addAgents: 'never',
    roles: [],
    steps: { ...auto.steps, review: false },
  };
}

export interface TeamSteps {
  checks: TeamCheck[];
  attempts: number;
  review: boolean;
  reviewer: TeamAgent | null;
}

export function stepsFor(team: Team, config: RepoConfig): TeamSteps {
  const repoDecidesReview = config.sources.agentReview !== 'default';
  return {
    checks: team.steps.checks ? [...config.checks, ...team.checks] : [],
    attempts: team.steps.attempts,
    review: repoDecidesReview ? config.agentReview : team.steps.review,
    reviewer: team.roles.find((role) => role.id === REVIEWER_ROLE) ?? null,
  };
}

export function loopSteps(
  team: Team | null,
  config: RepoConfig,
  unattended: boolean,
): TeamSteps | null {
  const steps = team
    ? stepsFor(team, config)
    : {
        checks: config.checks,
        attempts: MAX_CHECK_ROUNDS,
        review: config.agentReview || unattended,
        reviewer: null,
      };
  const checksAlone =
    team !== null && steps.checks.some(({ when }) => when === 'each-task');
  return steps.review || checksAlone || unattended ? steps : null;
}
