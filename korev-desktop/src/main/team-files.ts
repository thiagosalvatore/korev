import { readdir, readFile, realpath, stat } from 'node:fs/promises';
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
const PERSONAL_PREFIX = 'personal:';
const PROMPT_FILE = /^(\S+|\.korev\/.+)\.md$/;

type TeamOwner = Pick<TeamEntry, 'source' | 'repoId'>;
const PERSONAL: TeamOwner = { source: 'personal', repoId: null };

interface TeamPlace {
  root: string;
  owner: TeamOwner;
}

interface TeamPlaces {
  home: string;
  repos: Repo[];
  settings: Settings;
}

export function isPersonalTeam(id: string): boolean {
  return id.startsWith(PERSONAL_PREFIX);
}

export function teamId(owner: TeamOwner, fileName: string): string {
  return owner.source === 'repo'
    ? `repo:${owner.repoId}:${fileName}`
    : `${PERSONAL_PREFIX}${fileName}`;
}

function isInside(dir: string, target: string): boolean {
  return target.startsWith(dir + path.sep);
}

async function readRegularFile(file: string): Promise<string> {
  if (!(await stat(file)).isFile()) throw new Error(`${file} is not a file`);
  return readFile(file, 'utf8');
}

// A repository can bring links, and a link must not send another file of this Mac to an agent.
async function readKorevFile(place: TeamPlace, file: string): Promise<string> {
  const korevDir = path.join(place.root, KOREV_DIR);
  const target = path.resolve(place.root, file);
  if (!isInside(korevDir, target)) throw new Error(`${file} is outside`);
  if (!place.owner.repoId) return readRegularFile(target);
  const [root, realDir, realTarget] = await Promise.all(
    [place.root, korevDir, target].map((entry) => realpath(entry)),
  );
  if (!isInside(root, realDir) || !isInside(realDir, realTarget))
    throw new Error(`${file} is outside`);
  return readRegularFile(realTarget);
}

async function withPromptText<T extends TeamAgent>(
  place: TeamPlace,
  agent: T,
): Promise<T> {
  if (!PROMPT_FILE.test(agent.prompt)) return agent;
  return { ...agent, prompt: await readKorevFile(place, agent.prompt) };
}

async function promptProblem(
  place: TeamPlace,
  source: string,
  team: Team,
): Promise<TeamFileProblem | null> {
  const agents = [team.lead, ...team.roles];
  for (const [index, agent] of agents.entries()) {
    const readable = await withPromptText(place, agent).then(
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
  place: TeamPlace,
  file: string,
): Promise<Pick<TeamEntry, 'team' | 'problem'>> {
  try {
    const source = await readKorevFile(place, file);
    const reading = teamFromTable(parseToml(source) as Table);
    if (!reading.ok)
      return {
        team: null,
        problem: {
          message: reading.message,
          line: lineOfKey(source, reading.key),
        },
      };
    const problem = await promptProblem(place, source, reading.value);
    return { team: problem ? null : reading.value, problem };
  } catch (error) {
    return { team: null, problem: syntaxProblem(error) };
  }
}

async function teamsIn(place: TeamPlace): Promise<TeamEntry[]> {
  const { owner } = place;
  const dir = path.join(place.root, TEAMS_DIR);
  const names = await readdir(dir).catch(() => []);
  return Promise.all(
    names
      .filter((name) => name.endsWith(TEAM_EXTENSION))
      .sort()
      .map(async (name) => {
        const file = path.join(dir, name);
        const { team, problem } = await readTeam(place, file);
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
    teamsIn({ root: home, owner: PERSONAL }),
    ...repos.map((repo) =>
      teamsIn({ root: repo.path, owner: { source: 'repo', repoId: repo.id } }),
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
  const place = { root, owner: entry };
  const [lead, ...roles] = await Promise.all([
    withPromptText(place, entry.team.lead),
    ...entry.team.roles.map((role) => withPromptText(place, role)),
  ]);
  return {
    ok: true,
    value: { ...entry.team, lead, roles: roles as Team['roles'] },
  };
}
