import { readdir, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { parse as parseToml, TomlError } from 'smol-toml';
import type { Repo, Result, Settings } from '../shared/model';
import type { Table } from '../shared/repo-settings';
import {
  AUTO_TEAM_ID,
  autoTeam,
  lineOfKey,
  ONE_AGENT_TEAM_ID,
  soloTeam,
  teamFromTable,
  type Team,
  type TeamAgent,
  type TeamEntry,
  type TeamFileProblem,
} from '../shared/teams';

export const KOREV_DIR = '.korev';
export const TEAMS_DIR = path.join(KOREV_DIR, 'teams');
const TEAM_EXTENSION = '.toml';
const PROMPT_FILE = /^\S+\.md$/;

type TeamOwner = Pick<TeamEntry, 'source' | 'repoId'>;

interface TeamPlaces {
  home: string;
  repos: Repo[];
  settings: Settings;
}

export function teamId(owner: TeamOwner, fileName: string): string {
  return owner.source === 'repo'
    ? `repo:${owner.repoId}:${fileName}`
    : `personal:${fileName}`;
}

async function readPromptFile(root: string, file: string): Promise<string> {
  const allowed = await realpath(path.join(root, KOREV_DIR));
  const target = await realpath(path.resolve(root, file));
  if (!target.startsWith(allowed + path.sep))
    throw new Error(`${file} is outside ${KOREV_DIR}`);
  return readFile(target, 'utf8');
}

async function withPromptText<T extends TeamAgent>(
  root: string,
  agent: T,
): Promise<T> {
  if (!PROMPT_FILE.test(agent.prompt)) return agent;
  return { ...agent, prompt: await readPromptFile(root, agent.prompt) };
}

async function promptProblem(
  root: string,
  source: string,
  team: Team,
): Promise<TeamFileProblem | null> {
  const agents = [team.lead, ...team.roles];
  for (const [index, agent] of agents.entries()) {
    const readable = await withPromptText(root, agent).then(
      () => true,
      () => false,
    );
    if (readable) continue;
    const key = index ? `roles[${index}].prompt` : 'lead.prompt';
    return {
      message: `${key}: Korev cannot read ${agent.prompt} in ${KOREV_DIR}`,
      line: lineOfKey(source, key),
    };
  }
  return null;
}

function syntaxProblem(error: unknown): TeamFileProblem {
  if (!(error instanceof TomlError))
    return { message: 'Korev cannot read this file', line: null };
  const [message] = error.message.split('\n');
  return { message, line: error.line };
}

async function readTeam(
  root: string,
  file: string,
): Promise<Pick<TeamEntry, 'team' | 'problem'>> {
  try {
    const source = await readFile(file, 'utf8');
    const reading = teamFromTable(parseToml(source) as Table);
    if (!reading.ok)
      return {
        team: null,
        problem: {
          message: reading.message,
          line: lineOfKey(source, reading.key),
        },
      };
    const problem = await promptProblem(root, source, reading.value);
    return { team: problem ? null : reading.value, problem };
  } catch (error) {
    return { team: null, problem: syntaxProblem(error) };
  }
}

async function teamsIn(root: string, owner: TeamOwner): Promise<TeamEntry[]> {
  const dir = path.join(root, TEAMS_DIR);
  const names = await readdir(dir).catch(() => []);
  return Promise.all(
    names
      .filter((name) => name.endsWith(TEAM_EXTENSION))
      .sort()
      .map(async (name) => {
        const file = path.join(dir, name);
        const { team, problem } = await readTeam(root, file);
        return {
          ...owner,
          id: teamId(owner, name),
          file,
          name: team?.name ?? path.basename(name, TEAM_EXTENSION),
          team,
          problem,
        };
      }),
  );
}

function builtIn(id: string, team: Team): TeamEntry {
  return {
    id,
    source: 'built-in',
    repoId: null,
    file: null,
    name: team.name,
    team,
    problem: null,
  };
}

export async function listTeams(places: TeamPlaces): Promise<TeamEntry[]> {
  const { home, repos, settings } = places;
  const fromFiles = await Promise.all([
    teamsIn(home, { source: 'personal', repoId: null }),
    ...repos.map((repo) =>
      teamsIn(repo.path, { source: 'repo', repoId: repo.id }),
    ),
  ]);
  return [
    builtIn(AUTO_TEAM_ID, autoTeam(settings)),
    builtIn(ONE_AGENT_TEAM_ID, soloTeam(settings)),
    ...fromFiles.flat(),
  ];
}

function problemText({ name, problem }: TeamEntry): string {
  const place = problem?.line ? ` on line ${problem.line}` : '';
  return `The team ${name} has an error${place}: ${problem?.message}`;
}

export async function teamForMission(
  places: TeamPlaces,
  id: string,
  repoIds: string[],
): Promise<Result<Team | null>> {
  const entry = (await listTeams(places)).find((team) => team.id === id);
  const elsewhere = entry?.repoId && !repoIds.includes(entry.repoId);
  if (!entry || elsewhere) return { ok: true, value: null };
  if (!entry.team) return { ok: false, message: problemText(entry) };
  const root =
    places.repos.find((repo) => repo.id === entry.repoId)?.path ?? places.home;
  const [lead, ...roles] = await Promise.all([
    withPromptText(root, entry.team.lead),
    ...entry.team.roles.map((role) => withPromptText(root, role)),
  ]);
  return {
    ok: true,
    value: { ...entry.team, lead, roles: roles as Team['roles'] },
  };
}
