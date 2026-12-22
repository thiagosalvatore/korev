import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Repo } from '../shared/model';
import { defaultSettings } from '../shared/settings-registry';
import type { Team, TeamEntry } from '../shared/teams';
import { listTeams, type TeamPlaces } from './team-files';
import { deleteTeam, saveTeam } from './team-saving';

const SQUAD = `name = "Squad"
[lead]
agent = "claude"
[[roles]]
id = "builder"
agent = "claude"
prompt = ".korev/roles/builder.md"
`;

describe('saving teams', () => {
  let home: string;
  let places: TeamPlaces;

  const fileAt = (...parts: string[]) => path.join(home, ...parts);

  async function write(file: string, contents: string) {
    await mkdir(path.dirname(fileAt(file)), { recursive: true });
    await writeFile(fileAt(file), contents);
  }

  async function entryOf(id: string): Promise<TeamEntry & { team: Team }> {
    const entry = (await listTeams(places)).find((team) => team.id === id);
    if (!entry?.team) throw new Error(`${id} has no team`);
    return { ...entry, team: entry.team };
  }

  beforeEach(async () => {
    home = await mkdtemp(path.join(tmpdir(), 'korev-saving-'));
    const repo = { id: 'web', path: fileAt('acme-web') } as Repo;
    places = { home, repos: [repo], settings: defaultSettings(home) };
  });

  afterEach(() => rm(home, { recursive: true, force: true }));

  it('gives each new team its own file, and reads back what it wrote', async () => {
    const { team } = await entryOf('auto');
    const named = { ...team, name: 'Night shift' };
    named.lead = { ...team.lead, prompt: 'Say "hi".\nUse C:\\new.' };
    const draft = { id: null, team: named, prompts: {}, seen: null };

    expect(await saveTeam(places, draft)).toEqual({
      ok: true,
      value: 'personal:night-shift.toml',
    });
    expect(await saveTeam(places, draft)).toEqual({
      ok: true,
      value: 'personal:night-shift-2.toml',
    });

    expect((await entryOf('personal:night-shift.toml')).team).toEqual(named);
    expect(
      await readFile(fileAt('.korev/teams/night-shift.toml'), 'utf8'),
    ).toContain('prompt = """\nSay');
  });

  it('saves a team and the file of a prompt', async () => {
    await write('acme-web/.korev/teams/squad.toml', SQUAD);
    await write('acme-web/.korev/roles/builder.md', 'Build.');
    const seen = await entryOf('repo:web:squad.toml');
    expect(seen.prompts).toEqual({ '.korev/roles/builder.md': 'Build.' });

    const saved = await saveTeam(places, {
      id: seen.id,
      team: { ...seen.team, name: 'Feature squad' },
      prompts: { '.korev/roles/builder.md': 'Build with tests.' },
      seen,
    });

    expect(saved).toEqual({ ok: true, value: seen.id });
    expect(await entryOf(seen.id)).toMatchObject({
      name: 'Feature squad',
      prompts: { '.korev/roles/builder.md': 'Build with tests.' },
    });
  });

  it('never writes over a change that the user has not seen', async () => {
    await write('.korev/teams/squad.toml', SQUAD);
    await write('.korev/roles/builder.md', 'Build.');
    const seen = await entryOf('personal:squad.toml');
    const draft = { id: seen.id, team: seen.team, seen };

    await write('.korev/roles/builder.md', 'From another editor.');
    expect(
      await saveTeam(places, {
        ...draft,
        prompts: { '.korev/roles/builder.md': 'Mine.' },
      }),
    ).toMatchObject({ ok: false });
    await write('.korev/teams/squad.toml', `${SQUAD}model = "opus"\n`);
    expect(await saveTeam(places, { ...draft, prompts: {} })).toMatchObject({
      ok: false,
    });

    expect(await readFile(fileAt('.korev/roles/builder.md'), 'utf8')).toBe(
      'From another editor.',
    );
    expect((await entryOf(seen.id)).team.roles[0].model).toBe('opus');
  });

  it('never writes outside the .korev folder', async () => {
    await write('secret.md', 'token');
    await write('acme-web/.korev/roles/x.md', '');
    await symlink(
      fileAt('secret.md'),
      fileAt('acme-web/.korev/roles/linked.md'),
    );
    await write('acme-web/.korev/teams/a.toml', SQUAD);
    await write('acme-web/.korev/roles/builder.md', 'Build.');
    const seen = await entryOf('repo:web:a.toml');

    for (const prompt of [
      'secret.md',
      '../secret.md',
      '.korev/roles/linked.md',
    ])
      expect(
        await saveTeam(places, {
          id: seen.id,
          team: { ...seen.team, lead: { ...seen.team.lead, prompt } },
          prompts: { [prompt]: 'changed' },
          seen,
        }),
      ).toMatchObject({ ok: false });

    expect(await readFile(fileAt('secret.md'), 'utf8')).toBe('token');
  });

  it('does not follow a link that waits next to the file of the team', async () => {
    await write('secret.md', 'token');
    await write('acme-web/.korev/teams/a.toml', SQUAD);
    await write('acme-web/.korev/roles/builder.md', 'Build.');
    await symlink(
      fileAt('secret.md'),
      fileAt('acme-web/.korev/teams/a.toml.tmp'),
    );
    const seen = await entryOf('repo:web:a.toml');

    const { id, team } = seen;
    const saved = await saveTeam(places, { id, team, prompts: {}, seen });

    expect(saved.ok).toBe(true);
    expect(await readFile(fileAt('secret.md'), 'utf8')).toBe('token');
  });

  it('never gives a new team the file of another one, also with other letters', async () => {
    await write('.korev/roles/builder.md', 'Build.');
    await write('.korev/teams/Squad.toml', SQUAD);
    const { team } = await entryOf('personal:Squad.toml');

    expect(
      await saveTeam(places, { id: null, team, prompts: {}, seen: null }),
    ).toEqual({ ok: true, value: 'personal:squad-2.toml' });
  });

  it('refuses a prompt that names a file it cannot read', async () => {
    const { team } = await entryOf('auto');
    const lead = { ...team.lead, prompt: 'README.md' };
    const draft = { id: null, prompts: {}, seen: null };

    expect(
      await saveTeam(places, { ...draft, team: { ...team, lead } }),
    ).toMatchObject({
      ok: false,
      message: expect.stringContaining('README.md is the name of a file'),
    });
  });

  it('says why when the disk refuses the file', async () => {
    await write('.korev', 'a file, not a folder');
    const { team } = await entryOf('auto');

    expect(
      await saveTeam(places, { id: null, team, prompts: {}, seen: null }),
    ).toMatchObject({
      ok: false,
      message: expect.stringContaining('could not change the file'),
    });
  });

  it('deletes only personal teams', async () => {
    await write('.korev/teams/mine.toml', SQUAD);
    await write('acme-web/.korev/teams/theirs.toml', SQUAD);

    expect(await deleteTeam(places, 'personal:mine.toml')).toMatchObject({
      ok: true,
    });
    expect(await deleteTeam(places, 'repo:web:theirs.toml')).toMatchObject({
      ok: false,
    });

    const ids = (await listTeams(places)).map(({ id }) => id);
    expect(ids).toEqual(['auto', 'one-agent', 'repo:web:theirs.toml']);
  });
});
