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
  REPO_TEAM_PREFIX,
  soloTeam,
  teamFromTable,
  teamFor,
  type Team,
  type TeamAgent,
  type TeamEntry,
  type TeamFileProblem,
} from '../shared/teams';

export const KOREV_DIR = '.korev';
export const TEAMS_DIR = path.join(KOREV_DIR, 'teams');
export const TEAM_EXTENSION = '.toml';
const PERSONAL_PREFIX = 'personal:';
const UNREADABLE = 'Korev cannot read this file';
const PROMPT_FILE = /^(\S+|\.korev\/.+)\.md$/;

type TeamOwner = Pick<TeamEntry, 'source' | 'repoId'>;
const PERSONAL: TeamOwner = { source: 'personal', repoId: null };

export interface TeamPlace {
  root: string;
  owner: TeamOwner;
}

export interface TeamPlaces {
  home: string;
  repos: Repo[];
  settings: Settings;
}

export function isPersonalTeam(id: string): boolean {
  return id.startsWith(PERSONAL_PREFIX);
}

export function teamId(owner: TeamOwner, fileName: string): string {
  return owner.source === 'repo'
    ? `${REPO_TEAM_PREFIX}${owner.repoId}:${fileName}`
    : `${PERSONAL_PREFIX}${fileName}`;
}

export function isInside(dir: string, target: string): boolean {
  return target.startsWith(dir + path.sep);
}

async function readRegularFile(file: string): Promise<string> {
  if (!(await stat(file)).isFile()) throw new Error(`${file} is not a file`);
  return readFile(file, 'utf8');
}

// A repository can bring links, and a link must not send another file of this Mac to an agent.
export async function readKorevFile(
  place: TeamPlace,
  file: string,
): Promise<string> {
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

export function promptFiles(team: Team): string[] {
  const prompts = [team.lead, ...team.roles].map(({ prompt }) => prompt);
  return [...new Set(prompts)].filter((prompt) => PROMPT_FILE.test(prompt));
}

async function readPrompts(
  place: TeamPlace,
  team: Team,
): Promise<Record<string, string>> {
  const read = await Promise.all(
    promptFiles(team).map(async (file) => {
      const text = await readKorevFile(place, file).catch(() => null);
      return text === null ? [] : [[file, text] as const];
    }),
  );
  return Object.fromEntries(read.flat());
}

function promptProblem(
  source: string,
  team: Team,
  prompts: Record<string, string>,
): TeamFileProblem | null {
  const [unreadable] = promptFiles(team).filter((file) => !(file in prompts));
  if (!unreadable) return null;
  const role = team.roles.findIndex(({ prompt }) => prompt === unreadable);
  const key =
    team.lead.prompt === unreadable
      ? 'lead.prompt'
      : `roles[${role + 1}].prompt`;
  return {
    message: `${key}: Korev cannot read ${unreadable} in ${KOREV_DIR}`,
    line: lineOfKey(source, key),
  };
}

function syntaxProblem(error: unknown): TeamFileProblem {
  if (!(error instanceof TomlError)) return { message: UNREADABLE, line: null };
  const [message] = error.message.split('\n');
  return { message, line: error.line };
}

type TeamContents = Pick<TeamEntry, 'team' | 'problem' | 'text' | 'prompts'>;

export function parseTeam(text: string): Pick<TeamEntry, 'team' | 'problem'> {
  try {
    const reading = teamFromTable(parseToml(text) as Table);
    if (reading.ok) return { team: reading.value, problem: null };
    const { message, key } = reading;
    return { team: null, problem: { message, line: lineOfKey(text, key) } };
  } catch (error) {
    return { team: null, problem: syntaxProblem(error) };
  }
}

async function readTeam(place: TeamPlace, file: string): Promise<TeamContents> {
  const text = await readKorevFile(place, file).catch(() => null);
  if (text === null)
    return { team: null, problem: { message: UNREADABLE, line: null } };
  const { team, problem } = parseTeam(text);
  if (!team) return { team, problem, text };
  const prompts = await readPrompts(place, team);
  const unreadable = promptProblem(text, team, prompts);
  return {
    team: unreadable ? null : team,
    problem: unreadable,
    text,
    prompts,
  };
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
        const contents = await readTeam(place, file);
        return {
          ...owner,
          id: teamId(owner, name),
          file,
          name: contents.team?.name ?? path.basename(name, TEAM_EXTENSION),
          ...contents,
        };
      }),
  );
}

export function placeOf({ home, repos }: TeamPlaces, owner: TeamOwner) {
  const repo = repos.find(({ id }) => id === owner.repoId);
  return { root: repo?.path ?? home, owner };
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
): Promise<Result<{ id: string; team: Team } | null>> {
  const entry = teamFor(await listTeams(places), id, repoIds);
  if (!entry) return { ok: true, value: null };
  if (!entry.team) return { ok: false, message: problemText(entry) };
  const place = placeOf(places, entry);
  const [lead, ...roles] = await Promise.all([
    withPromptText(place, entry.team.lead),
    ...entry.team.roles.map((role) => withPromptText(place, role)),
  ]);
  return {
    ok: true,
    value: {
      id: entry.id,
      team: { ...entry.team, lead, roles: roles as Team['roles'] },
    },
  };
}
