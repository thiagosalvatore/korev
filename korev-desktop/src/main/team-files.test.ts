import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Repo } from '../shared/model';
import { defaultSettings } from '../shared/settings-registry';
import { listTeams, teamForMission } from './team-files';

const NIGHT = 'name = "Night shift"\n[lead]\nagent = "claude"\n';

describe('team files', () => {
  let home: string;
  let places: Parameters<typeof listTeams>[0];

  async function write(root: string, file: string, contents: string) {
    const target = path.join(home, root, '.korev', file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, contents);
  }

  beforeEach(async () => {
    home = await mkdtemp(path.join(tmpdir(), 'korev-teams-'));
    const repo = { id: 'web', path: path.join(home, 'acme-web') } as Repo;
    places = { home, repos: [repo], settings: defaultSettings(home) };
  });

  afterEach(() => rm(home, { recursive: true, force: true }));

  it('lists built-in, personal and repository teams, also when one file is wrong', async () => {
    await write('.', 'teams/night.toml', NIGHT);
    await write('acme-web', 'teams/broken.toml', 'name = "A"\n[lead\n');
    await write('acme-web', 'teams/typo.toml', `${NIGHT}modle = "opus"\n`);
    await write('acme-web', 'teams/notes.md', 'not a team');

    const teams = await listTeams(places);

    expect(
      teams.map(({ id, name, problem }) => [id, name, problem?.line]),
    ).toEqual([
      ['auto', 'Auto', undefined],
      ['one-agent', 'One agent', undefined],
      ['personal:night.toml', 'Night shift', undefined],
      ['repo:web:broken.toml', 'broken', 2],
      ['repo:web:typo.toml', 'typo', 4],
    ]);
    expect(teams.at(-1)?.problem?.message).toBe(
      'lead.modle is not a known key',
    );
    expect(await teamForMission(places, teams[4].id, ['web'])).toEqual({
      ok: false,
      message:
        'The team typo has an error on line 4: lead.modle is not a known key',
    });
  });

  it('reads the prompt of a role from its file', async () => {
    await write('acme-web', 'roles/team lead.md', 'Plan first.');
    await write(
      'acme-web',
      'teams/squad.toml',
      `${NIGHT}prompt = ".korev/roles/team lead.md"\n`,
    );

    const team = await teamForMission(places, 'repo:web:squad.toml', ['web']);

    expect(team.ok && team.value?.team.lead.prompt).toBe('Plan first.');
  });

  it('never reads a prompt from outside the .korev folder', async () => {
    await writeFile(path.join(home, 'secret.md'), 'token');
    await write('acme-web', 'roles/x.md', '');
    await symlink(
      path.join(home, 'secret.md'),
      path.join(home, 'acme-web/.korev/roles/linked.md'),
    );
    for (const [name, prompt] of [
      ['a', '../secret.md'],
      ['b', '.korev/roles/linked.md'],
    ])
      await write(
        'acme-web',
        `teams/${name}.toml`,
        `${NIGHT}prompt = "${prompt}"\n`,
      );

    const teams = await listTeams(places);

    expect(teams.slice(2).map(({ problem }) => problem?.line)).toEqual([4, 4]);
  });

  it('reads nothing when the .korev folder of a repository links to another place', async () => {
    await write('other', 'teams/night.toml', NIGHT);
    await mkdir(path.join(home, 'acme-web'));
    await symlink(
      path.join(home, 'other/.korev'),
      path.join(home, 'acme-web/.korev'),
    );

    const [entry] = (await listTeams(places)).slice(2);

    expect(entry).toMatchObject({
      team: null,
      problem: { message: 'Korev cannot read this file' },
    });
  });

  it('does not use a team in a repository that does not have it', async () => {
    await write('acme-web', 'teams/night.toml', NIGHT);

    expect(
      await teamForMission(places, 'repo:web:night.toml', ['api']),
    ).toEqual({ ok: true, value: null });
  });

  it('uses the team of the repository when yours has the same name', async () => {
    await write('.', 'teams/mine.toml', NIGHT);
    await write('acme-web', 'teams/night.toml', `${NIGHT}model = "opus"\n`);

    const modelIn = async (repoId: string) => {
      const team = await teamForMission(places, 'personal:mine.toml', [repoId]);
      return team.ok ? team.value?.team.lead.model : team.message;
    };

    expect(await modelIn('web')).toBe('opus');
    expect(await modelIn('api')).toBe('');
  });
});
