import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, realpath, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Result } from '../shared/model';
import {
  syncSteps,
  versionsAfterChoice,
  type SyncConflict,
  type SyncSide,
  type SyncStep,
  type TeamSync,
} from '../shared/team-sync';
import { rememberCopied } from './command-approval';
import { CommandNotFoundError } from './command-runner';
import { errorMessage, type Context } from './context';
import { isMissingFile } from './file-system';
import { parseTeam, TEAM_EXTENSION, TEAMS_DIR } from './team-files';
import { replaceFile } from './team-saving';

export const TEAM_SYNC_MS = 10 * 60_000;
const NEW_SYNC_REPO = 'korev-teams';
const GH_TIMEOUT_MS = 60_000;
const MAX_REPOS = 100;
const GITHUB_FOLDER = 'teams';
const README = 'README.md';
const README_TEXT = 'Korev keeps your personal teams in this folder.\n';
const REPO_NAME = /^[\w.-]+\/[\w.-]+$/;
const TEAM_FILE = /^[^./\\][^/\\]*\.toml$/;
const NOT_FOUND = 'HTTP 404';
const SIGNED_OUT = 'gh is signed out. Run `gh auth login` in a terminal.';
const NO_GH = 'The GitHub CLI (gh) is not installed.';
const NOT_PRIVATE =
  'This repository is not private, so Korev does not put your teams there.';
const NOT_SYNCING = 'Your teams do not sync with GitHub.';

type Versions = Record<string, string>;

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (message: string): Result<never> => ({ ok: false, message });

class GhError extends Error {}

export interface TeamSyncing {
  repos(): Promise<Result<string[]>>;
  start(repo: string | null): Promise<Result>;
  stop(): void;
  sync(): Promise<void>;
  choose(file: string, keep: SyncSide): Promise<Result>;
  changeFiles<T>(change: () => Promise<T>): Promise<T>;
  close(): void;
}

function oneAtATime() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const next = last.then(task, task);
    last = next;
    return next;
  };
}

function gitVersion(contents: Buffer): string {
  return createHash('sha1')
    .update(`blob ${contents.length}\0`)
    .update(contents)
    .digest('hex');
}

function explained(error: unknown): string {
  if (error instanceof CommandNotFoundError) return NO_GH;
  const message = errorMessage(error);
  return /gh auth login|HTTP 401/.test(message) ? SIGNED_OUT : message;
}

export function createTeamSync(ctx: Context): TeamSyncing {
  const folder = path.join(ctx.deps.home, TEAMS_DIR);
  const inTurn = oneAtATime();
  const changeFiles = oneAtATime();
  const closing = new AbortController();

  async function gh(args: string[], body?: object): Promise<string> {
    const result = await ctx.deps.run('gh', args, {
      env: ctx.deps.env,
      timeoutMs: GH_TIMEOUT_MS,
      signal: closing.signal,
      ...(body && { stdin: JSON.stringify(body) }),
    });
    if (result.exitCode !== 0)
      throw new GhError(result.stderr.trim() || `gh ${args[0]} failed`);
    return result.stdout;
  }

  async function ghOrMissing(args: string[]): Promise<string | null> {
    return gh(args).catch((error) => {
      if (error instanceof GhError && error.message.includes(NOT_FOUND))
        return null;
      throw error;
    });
  }

  function saveAndEmit() {
    ctx.store.save();
    ctx.emitState();
  }

  const contentsPath = (repo: string, file?: string) =>
    ['repos', repo, 'contents', GITHUB_FOLDER, file && encodeURIComponent(file)]
      .filter(Boolean)
      .join('/');

  async function versionsOnGithub(repo: string): Promise<Versions | null> {
    const listed = await ghOrMissing(['api', contentsPath(repo)]);
    const entries = JSON.parse(listed ?? '[]') as {
      name: string;
      type: string;
      sha: string;
    }[];
    if (!entries.some(({ name }) => name === README)) await addReadme(repo);
    if (listed === null) return null;
    return Object.fromEntries(
      entries
        .filter(({ name, type }) => type === 'file' && TEAM_FILE.test(name))
        .map(({ name, sha }) => [name, sha]),
    );
  }

  async function readMine(file: string): Promise<Buffer | null> {
    return readFile(path.join(folder, file)).catch((error) => {
      if (isMissingFile(error)) return null;
      throw error;
    });
  }

  async function versionHere(file: string): Promise<string | null> {
    const contents = await readMine(file);
    return contents && gitVersion(contents);
  }

  async function versionsHere(): Promise<Versions | null> {
    const entries = await readdir(folder, { withFileTypes: true }).catch(
      (error) => {
        if (isMissingFile(error)) return null;
        throw error;
      },
    );
    if (!entries) return null;
    const files = entries
      .filter((entry) => !entry.isDirectory() && TEAM_FILE.test(entry.name))
      .map(({ name }) => name);
    const versions = await Promise.all(
      files.map(async (file) => [file, await versionHere(file)] as const),
    );
    return Object.fromEntries(
      versions.flatMap(([file, version]) => (version ? [[file, version]] : [])),
    );
  }

  async function push(
    repo: string,
    file: string,
    old: string | undefined,
    mine: string | undefined,
  ) {
    const contents = mine ? await readMine(file) : null;
    const target = contentsPath(repo, file);
    const name = path.basename(file, TEAM_EXTENSION);
    const write = (method: string, body: object) =>
      gh(['api', '--method', method, target, '--input', '-'], {
        ...body,
        ...(old && { sha: old }),
      });
    if (!contents && !old) return null;
    if (!contents) {
      await write('DELETE', { message: `Delete the team ${name}` });
      return null;
    }
    await write('PUT', {
      message: `Save the team ${name}`,
      content: contents.toString('base64'),
    });
    return gitVersion(contents);
  }

  function askBeforeItsCommands(file: string, contents: Buffer) {
    const { team, problem } = parseTeam(contents.toString('utf8'));
    if (!team)
      throw new Error(`${file} on GitHub has an error: ${problem?.message}`);
    rememberCopied(
      ctx,
      null,
      team.checks.map(({ run }) => run),
    );
  }

  async function takeFromGithub(
    file: string,
    contents: Buffer | null,
    mine: string | undefined,
  ): Promise<string | null> {
    const target = path.join(folder, file);
    const isChangedMeanwhile = (await versionHere(file)) !== (mine ?? null);
    if (isChangedMeanwhile) return mine ?? null;
    if (!contents) {
      await rm(target, { force: true });
      return null;
    }
    await mkdir(folder, { recursive: true });
    await replaceFile(await realpath(target).catch(() => target), contents);
    return gitVersion(contents);
  }

  async function pull(
    repo: string,
    file: string,
    version: string | undefined,
    mine: string | undefined,
  ) {
    const contents = version
      ? Buffer.from(
          JSON.parse(await gh(['api', `repos/${repo}/git/blobs/${version}`]))
            .content,
          'base64',
        )
      : null;
    if (contents) askBeforeItsCommands(file, contents);
    return changeFiles(() => takeFromGithub(file, contents, mine));
  }

  async function refuseUnlessPrivate(repo: string) {
    const { private: isPrivate } = JSON.parse(
      await gh(['api', `repos/${repo}`]),
    ) as { private: boolean };
    if (!isPrivate) throw new Error(NOT_PRIVATE);
  }

  // The folder must stay when the last team is deleted, so that a missing folder always means an accident.
  async function addReadme(repo: string) {
    await gh(
      ['api', '--method', 'PUT', contentsPath(repo, README), '--input', '-'],
      {
        message: 'Add the folder for Korev teams',
        content: Buffer.from(README_TEXT).toString('base64'),
      },
    );
  }

  async function syncWith(sync: TeamSync): Promise<string | null> {
    const { repo } = sync;
    await refuseUnlessPrivate(repo);
    const [mine, github] = await Promise.all([
      versionsHere(),
      versionsOnGithub(repo),
    ]);
    if (!mine || !github) sync.versions = {};
    const problems: string[] = [];
    const conflicts: SyncConflict[] = [];
    const isStopped = () =>
      closing.signal.aborted || ctx.store.state.teamSync !== sync;
    const syncFile = async (step: SyncStep) => {
      const { file } = step;
      const here = mine?.[file];
      const there = github?.[file];
      if (step.kind === 'conflict')
        return conflicts.push({ file, mine: step.mine, github: step.github });
      const version =
        step.kind === 'same'
          ? here
          : step.kind === 'push'
            ? await push(repo, file, there, here)
            : await pull(repo, file, there, here);
      if (version) sync.versions[file] = version;
      else delete sync.versions[file];
      ctx.store.save();
    };
    for (const step of syncSteps(sync.versions, mine ?? {}, github ?? {})) {
      if (isStopped()) return null;
      await syncFile(step).catch((error) => problems.push(explained(error)));
    }
    sync.conflicts = conflicts;
    sync.syncedAt = ctx.deps.now().toISOString();
    return problems[0] ?? null;
  }

  async function run() {
    const sync = ctx.store.state.teamSync;
    if (!sync || closing.signal.aborted) return;
    const problem = await syncWith(sync).catch(explained);
    if (closing.signal.aborted) return;
    sync.problem = problem;
    saveAndEmit();
  }

  function keepSide(file: string, side: SyncSide) {
    const { teamSync } = ctx.store.state;
    const conflict = teamSync?.conflicts.find((entry) => entry.file === file);
    if (!teamSync || !conflict) return;
    teamSync.versions = versionsAfterChoice(teamSync.versions, conflict, side);
  }

  async function createRepo(): Promise<string> {
    const login = (await gh(['api', 'user', '--jq', '.login'])).trim();
    const repo = `${login}/${NEW_SYNC_REPO}`;
    if (await ghOrMissing(['api', `repos/${repo}`])) return repo;
    await gh(['repo', 'create', repo, '--private']);
    return repo;
  }

  async function connect(chosen: string | null) {
    const repo = chosen ?? (await createRepo());
    await refuseUnlessPrivate(repo);
    ctx.store.state.teamSync = {
      repo,
      versions: {},
      conflicts: [],
      syncedAt: null,
      problem: null,
    };
    await inTurn(run);
  }

  async function privateRepos(): Promise<string[]> {
    const listed = JSON.parse(
      await gh([
        'repo',
        'list',
        '--visibility',
        'private',
        '--no-archived',
        '--limit',
        String(MAX_REPOS),
        '--json',
        'nameWithOwner',
      ]),
    ) as { nameWithOwner: string }[];
    return listed.map(({ nameWithOwner }) => nameWithOwner);
  }

  return {
    repos: () => privateRepos().then(ok, (error) => fail(explained(error))),
    async start(repo) {
      if (repo !== null && !REPO_NAME.test(repo))
        return fail(`${repo} is not the name of a repository`);
      return connect(repo).then(
        () => ok(undefined),
        (error) => fail(explained(error)),
      );
    },
    stop() {
      delete ctx.store.state.teamSync;
      saveAndEmit();
    },
    sync: () => inTurn(run),
    async choose(file, keep) {
      if (!ctx.store.state.teamSync) return fail(NOT_SYNCING);
      await inTurn(async () => {
        keepSide(file, keep);
        await run();
      });
      return ok(undefined);
    },
    changeFiles,
    close: () => closing.abort(),
  };
}
