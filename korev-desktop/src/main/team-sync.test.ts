import { createHash } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CommandRunner } from './command-runner';
import type { Context } from './context';
import { createTeamSync, type TeamSyncing } from './team-sync';

const REPO = 'me/korev-teams';
const team = (name: string, check = '') =>
  `name = "${name}"\n[lead]\nagent = "claude"\n${check}`;

const versionOf = (text: string) =>
  createHash('sha1')
    .update(`blob ${Buffer.byteLength(text)}\0${text}`)
    .digest('hex');

function fakeGithub() {
  const files = new Map<string, string>();
  const github = {
    files,
    readme: '',
    isPrivate: true,
    signedIn: true,
    commits: 0,
  };
  const done = (value: unknown) => ({
    exitCode: 0,
    stdout: typeof value === 'string' ? value : JSON.stringify(value),
    stderr: '',
  });
  const refused = (stderr: string) => ({ exitCode: 1, stdout: '', stderr });
  const run: CommandRunner = async (_file, args, { stdin }) => {
    if (!github.signedIn) return refused('To get started: gh auth login');
    const target = args.find((arg) => arg.startsWith('repos/')) ?? '';
    const [, file] = /contents\/teams\/(.+)$/.exec(target) ?? [];
    if (args.includes('user')) return done('me\n');
    if (args[0] === 'repo') return done('[]');
    if (target.includes('/git/blobs/')) {
      const text = [...files.values()].find((entry) =>
        target.endsWith(versionOf(entry)),
      )!;
      return done({ content: Buffer.from(text).toString('base64') });
    }
    if (target.endsWith('/contents/teams')) {
      if (!files.size && !github.readme)
        return refused('gh: Not Found (HTTP 404)');
      return done(
        [
          ...files,
          ...(github.readme ? [['README.md', github.readme]] : []),
        ].map(([name, text]) => ({
          name,
          type: 'file',
          sha: versionOf(text),
        })),
      );
    }
    if (!file) return done({ private: github.isPrivate });
    if (file === 'README.md') {
      github.readme = Buffer.from(
        JSON.parse(stdin!).content,
        'base64',
      ).toString();
      return done({});
    }
    const body = JSON.parse(stdin!);
    const old = files.get(file);
    if ((old === undefined ? undefined : versionOf(old)) !== body.sha)
      return refused('gh: does not match (HTTP 409)');
    github.commits += 1;
    if (args.includes('DELETE')) files.delete(file);
    else files.set(file, Buffer.from(body.content, 'base64').toString());
    return done({});
  };
  return { github, run };
}

describe('syncing teams with GitHub', () => {
  let home: string;
  let github: ReturnType<typeof fakeGithub>['github'];
  let ctx: Context;
  let syncing: TeamSyncing;

  const fileAt = (name: string) => path.join(home, '.korev/teams', name);
  const mine = (name: string) =>
    readFile(fileAt(name), 'utf8').catch(() => null);
  const sync = () => ctx.store.state.teamSync!;
  async function write(name: string, text: string) {
    await mkdir(path.dirname(fileAt(name)), { recursive: true });
    await writeFile(fileAt(name), text);
  }

  beforeEach(async () => {
    home = await mkdtemp(path.join(tmpdir(), 'korev-sync-'));
    const fake = fakeGithub();
    github = fake.github;
    ctx = {
      deps: { run: fake.run, env: {}, home, now: () => new Date(0) },
      store: { state: {}, save: () => undefined },
      emitState: () => undefined,
    } as unknown as Context;
    syncing = createTeamSync(ctx);
    await write('night.toml', team('Night'));
    github.files.set('docs.toml', team('Docs'));
  });

  afterEach(() => rm(home, { recursive: true, force: true }));

  it('brings both sides together, then follows changes and deletions', async () => {
    expect(await syncing.start(REPO)).toEqual({ ok: true, value: undefined });
    expect(await mine('docs.toml')).toBe(team('Docs'));
    expect(github.files.get('night.toml')).toBe(team('Night'));

    github.files.set('docs.toml', team('Docs 2'));
    await write('night.toml', team('Night 2'));
    await syncing.sync();
    expect(await mine('docs.toml')).toBe(team('Docs 2'));
    expect(github.files.get('night.toml')).toBe(team('Night 2'));

    github.files.delete('docs.toml');
    await syncing.sync();
    expect(await mine('docs.toml')).toBeNull();

    const { commits } = github;
    await syncing.sync();
    expect(github.commits).toBe(commits);
    expect(sync()).toMatchObject({ conflicts: [], problem: null });
  });

  it.each([
    ['mine', 'Mine'],
    ['github', 'Theirs'],
  ] as const)(
    'changes nothing when both sides changed, until you choose %s',
    async (keep, name) => {
      await syncing.start(REPO);
      await write('night.toml', team('Mine'));
      github.files.set('night.toml', team('Theirs'));
      await syncing.sync();

      expect(sync().conflicts).toMatchObject([{ file: 'night.toml' }]);
      expect(await mine('night.toml')).toBe(team('Mine'));
      expect(github.files.get('night.toml')).toBe(team('Theirs'));

      await syncing.choose('night.toml', keep);
      expect(sync().conflicts).toEqual([]);
      expect(await mine('night.toml')).toBe(team(name));
      expect(github.files.get('night.toml')).toBe(team(name));
    },
  );

  it('asks when you delete a team that changed on GitHub', async () => {
    await syncing.start(REPO);
    await rm(fileAt('night.toml'));
    github.files.set('night.toml', team('Theirs'));
    await syncing.sync();
    expect(sync().conflicts).toMatchObject([
      { file: 'night.toml', mine: null },
    ]);

    await syncing.choose('night.toml', 'mine');
    expect(github.files.has('night.toml')).toBe(false);
  });

  it('gets the teams back when the whole folder is gone', async () => {
    await syncing.start(REPO);
    await rm(path.join(home, '.korev/teams'), { recursive: true });
    await syncing.sync();

    expect(await mine('night.toml')).toBe(team('Night'));
    expect(github.files.size).toBe(2);
  });

  it('does not bring a team back after you deleted the last one', async () => {
    await syncing.start(REPO);
    github.files.delete('night.toml');
    github.files.delete('docs.toml');
    await syncing.sync();

    expect(await mine('night.toml')).toBeNull();
    expect([...github.files.keys()]).toEqual([]);
  });

  it('keeps both answers when you answer two questions quickly', async () => {
    await syncing.start(REPO);
    for (const name of ['night.toml', 'docs.toml']) {
      await write(name, team('Mine'));
      github.files.set(name, team('Theirs'));
    }
    await syncing.sync();
    await Promise.all([
      syncing.choose('night.toml', 'mine'),
      syncing.choose('docs.toml', 'github'),
    ]);

    expect(sync().conflicts).toEqual([]);
    expect(await mine('night.toml')).toBe(team('Mine'));
    expect(await mine('docs.toml')).toBe(team('Theirs'));
  });

  it('follows a team whose file name changed only its case', async () => {
    await syncing.start(REPO);
    await rename(fileAt('night.toml'), fileAt('Night.toml'));
    await syncing.sync();
    await syncing.sync();

    expect([...github.files.keys()].sort()).toEqual([
      'Night.toml',
      'docs.toml',
    ]);
  });

  it('syncs the other teams when one from GitHub is wrong', async () => {
    github.files.set('bad.toml', 'name = "Bad"\nreviewr = 1\n');
    await syncing.start(REPO);

    expect(sync().problem).toContain('bad.toml on GitHub has an error');
    expect(await mine('bad.toml')).toBeNull();
    expect(await mine('docs.toml')).toBe(team('Docs'));
  });

  it('says why it cannot sync, and keeps your teams', async () => {
    await syncing.start(REPO);
    github.signedIn = false;
    await syncing.sync();
    expect(sync().problem).toContain('gh is signed out');

    github.signedIn = true;
    github.isPrivate = false;
    await write('night.toml', team('Secret'));
    await syncing.sync();
    expect(sync().problem).toContain('not private');
    expect(github.files.get('night.toml')).toBe(team('Night'));
  });

  it('asks before it runs a command that came from GitHub, and ignores strange files', async () => {
    const check = '[[checks]]\nname = "size"\nrun = "npm run size"\n';
    github.files.set('docs.toml', team('Docs', check));
    github.files.set('..%2Fevil.toml', team('Evil'));
    github.files.set('.hidden.toml', team('Hidden'));
    await syncing.start(REPO);

    expect(ctx.store.state.copiedCommands).toHaveLength(1);
    expect(Object.keys(sync().versions)).toEqual(
      expect.not.arrayContaining(['.hidden.toml', '..%2Fevil.toml']),
    );
  });
});
