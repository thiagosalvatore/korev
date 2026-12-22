import { randomUUID } from 'node:crypto';
import { realpath, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Result } from '../shared/model';
import { teamToml } from '../shared/team-toml';
import {
  teamFromTable,
  teamProblem,
  teamToTable,
  type SeenTeam,
  type Team,
  type TeamDraft,
  type TeamEntry,
} from '../shared/teams';
import { nodeFileSystem } from './file-system';
import { slugify } from './git';
import {
  isInside,
  isPersonalTeam,
  KOREV_DIR,
  listTeams,
  placeOf,
  promptFiles,
  readKorevFile,
  TEAM_EXTENSION,
  teamId,
  TEAMS_DIR,
  type TeamPlace,
  type TeamPlaces,
} from './team-files';

const PERSONAL = { source: 'personal', repoId: null } as const;
const UNNAMED_FILE = 'team';
const GONE = 'This team is gone. Copy it to keep your changes.';
const CHANGED_ELSEWHERE =
  'This team changed in another place after you opened it. Discard your changes to see the new version.';
const OUTSIDE = `Korev writes prompts only in the ${KOREV_DIR} folder of the team.`;
const ONLY_PERSONAL =
  'Korev deletes only your personal teams. Delete the file of this team in its repository.';

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (message: string): Result<never> => ({ ok: false, message });

type SavedTeam = Pick<TeamDraft, 'team' | 'prompts'>;

function newFileName(teams: TeamEntry[], name: string): string {
  const base = slugify(name) || UNNAMED_FILE;
  // The disk of a Mac sees Night.toml and night.toml as one file.
  const taken = new Set(teams.map(({ id }) => id.toLowerCase()));
  for (let count = 1; ; count += 1) {
    const file = `${count === 1 ? base : `${base}-${count}`}${TEAM_EXTENSION}`;
    if (!taken.has(teamId(PERSONAL, file))) return file;
  }
}

function changedElsewhere(
  current: TeamEntry,
  seen: SeenTeam | null,
  prompts: Record<string, string>,
): boolean {
  if (current.text !== seen?.text) return true;
  return Object.keys(prompts).some((file) => {
    const before = seen?.prompts?.[file];
    return before === undefined || current.prompts?.[file] !== before;
  });
}

// A repository can bring links, and a link must not make Korev write to another place.
async function writableFile(
  place: TeamPlace,
  file: string,
): Promise<string | null> {
  const korevDir = path.join(place.root, KOREV_DIR);
  const target = path.resolve(place.root, file);
  if (!isInside(korevDir, target)) return null;
  const folder = path.dirname(target);
  await nodeFileSystem.makeDir(folder);
  const [root, realDir, realFolder] = await Promise.all(
    [place.root, korevDir, folder].map((entry) => realpath(entry)),
  );
  const real = await realpath(target).catch(() =>
    path.join(realFolder, path.basename(target)),
  );
  if (!place.owner.repoId) return real;
  return isInside(root, realDir) && isInside(realDir, real) ? real : null;
}

export async function replaceFile(target: string, text: string | Buffer) {
  const draft = `${target}.${randomUUID()}`;
  await writeFile(draft, text, { flag: 'wx' });
  await rename(draft, target);
}

async function writeFiles(
  place: TeamPlace,
  teamFile: string,
  { team, prompts }: SavedTeam,
): Promise<Result> {
  const contents = [
    ...Object.entries(prompts),
    [teamFile, teamToml(team)] as const,
  ];
  const targets = await Promise.all(
    contents.map(([file]) => writableFile(place, file)),
  );
  if (targets.includes(null)) return fail(OUTSIDE);
  for (const [index, [, text]] of contents.entries())
    await replaceFile(targets[index] as string, text);
  return ok(undefined);
}

function draftProblem(team: Team): string | null {
  const reading = teamFromTable(teamToTable(team));
  return teamProblem(team) ?? (reading.ok ? null : reading.message);
}

async function unreadablePrompt(
  place: TeamPlace,
  { team, prompts }: SavedTeam,
): Promise<string | null> {
  for (const file of promptFiles(team)) {
    if (file in prompts) continue;
    const text = await readKorevFile(place, file).catch(() => null);
    if (text === null)
      return `The prompt ${file} is the name of a file, and Korev cannot read it in ${KOREV_DIR}. Write the instructions instead.`;
  }
  return null;
}

function explained(error: unknown): Result<never> {
  const reason = error instanceof Error ? error.message : String(error);
  return fail(`Korev could not change the file of the team: ${reason}`);
}

async function saveNew(
  places: TeamPlaces,
  teams: TeamEntry[],
  saved: SavedTeam,
): Promise<Result<string>> {
  const name = newFileName(teams, saved.team.name);
  const place = { root: places.home, owner: PERSONAL };
  const problem = await unreadablePrompt(place, saved);
  if (problem) return fail(problem);
  const written = await writeFiles(place, path.join(TEAMS_DIR, name), saved);
  return written.ok ? ok(teamId(PERSONAL, name)) : written;
}

export function saveTeam(
  places: TeamPlaces,
  draft: TeamDraft,
): Promise<Result<string>> {
  return save(places, draft).catch(explained);
}

async function save(
  places: TeamPlaces,
  draft: TeamDraft,
): Promise<Result<string>> {
  const problem = draftProblem(draft.team);
  if (problem) return fail(problem);
  const teams = await listTeams(places);
  if (!draft.id) return saveNew(places, teams, draft);
  const current = teams.find((entry) => entry.id === draft.id);
  if (!current?.file) return fail(GONE);
  if (changedElsewhere(current, draft.seen, draft.prompts))
    return fail(CHANGED_ELSEWHERE);
  const place = placeOf(places, current);
  const unreadable = await unreadablePrompt(place, draft);
  if (unreadable) return fail(unreadable);
  const written = await writeFiles(place, current.file, draft);
  return written.ok ? ok(current.id) : written;
}

export async function deleteTeam(
  places: TeamPlaces,
  id: string,
): Promise<Result> {
  if (!isPersonalTeam(id)) return fail(ONLY_PERSONAL);
  const entry = (await listTeams(places)).find((team) => team.id === id);
  if (!entry?.file) return ok(undefined);
  return nodeFileSystem.remove(entry.file).then(() => ok(undefined), explained);
}

export function newChecks(before: Team | null, after: Team) {
  const known = new Set(before?.checks.map(({ run }) => run));
  return after.checks.filter(({ run }) => !known.has(run));
}
