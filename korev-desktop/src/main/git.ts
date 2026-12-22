import { appendFile, copyFile, mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import type {
  Checkpoint,
  FileChange,
  FileStatus,
  GitWorktree,
} from '../shared/model';
import type { CommandRunner } from './command-runner';

const GIT_TIMEOUT_MS = 120_000;
const CLONE_TIMEOUT_MS = 15 * 60_000;
export const CONTEXT_DIR = '.context';
const ORIGIN_HEAD_PREFIX = 'refs/remotes/origin/';
const FALLBACK_BRANCH = 'main';
const BINARY_STAT = '-';
const SNAPSHOT_MESSAGE = 'korev checkpoint';
const INITIAL_COMMIT_MESSAGE = 'Initial commit';
const CHECKPOINT_REF_PREFIX = 'refs/korev/checkpoints/';
const WORKTREE_LINE = 'worktree ';
const BRANCH_LINE = 'branch refs/heads/';
const MAX_ERROR_LINES = 10;
const GITHUB_REMOTE =
  /^(?:(?:https?|ssh|git):\/\/)?(?:[^@/]+@)?github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/;

function lastLines(output: string): string {
  return output
    .split(/[\r\n]+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-MAX_ERROR_LINES)
    .join('\n');
}

export class GitError extends Error {
  constructor(args: readonly string[], stderr: string) {
    super(lastLines(stderr) || `git ${args.join(' ')} failed`);
    this.name = 'GitError';
  }
}

export interface Git {
  run(cwd: string, args: string[], env?: NodeJS.ProcessEnv): Promise<string>;
  tryRun(cwd: string, args: string[]): Promise<string | null>;
  stdout(cwd: string, args: string[], stdin?: string): Promise<string>;
}

export function createGit(run: CommandRunner, env: NodeJS.ProcessEnv): Git {
  async function exec(
    cwd: string,
    args: string[],
    extraEnv: NodeJS.ProcessEnv = {},
    stdin?: string,
  ) {
    return run('git', args, {
      cwd,
      env: { ...env, ...extraEnv },
      timeoutMs: GIT_TIMEOUT_MS,
      stdin,
    });
  }
  return {
    async run(cwd, args, extraEnv) {
      const result = await exec(cwd, args, extraEnv);
      if (result.exitCode !== 0) throw new GitError(args, result.stderr);
      return result.stdout;
    },
    async tryRun(cwd, args) {
      try {
        const result = await exec(cwd, args);
        return result.exitCode === 0 ? result.stdout : null;
      } catch {
        return null;
      }
    },
    async stdout(cwd, args, stdin) {
      return (await exec(cwd, args, {}, stdin)).stdout;
    },
  };
}

export async function repoRoot(git: Git, dir: string): Promise<string | null> {
  const root = await git.tryRun(dir, ['rev-parse', '--show-toplevel']);
  return root?.trim() || null;
}

export async function defaultBranch(git: Git, repo: string): Promise<string> {
  const originHead = await git.tryRun(repo, [
    'symbolic-ref',
    'refs/remotes/origin/HEAD',
  ]);
  if (originHead?.startsWith(ORIGIN_HEAD_PREFIX)) {
    return originHead.trim().slice(ORIGIN_HEAD_PREFIX.length);
  }
  const current = await git.tryRun(repo, ['branch', '--show-current']);
  return current?.trim() || FALLBACK_BRANCH;
}

export function githubOwner(remoteUrl: string): string | null {
  return GITHUB_REMOTE.exec(remoteUrl.trim())?.[1] ?? null;
}

export function githubRepoUrl(remoteUrl: string): string | null {
  const match = GITHUB_REMOTE.exec(remoteUrl.trim());
  return match ? `https://github.com/${match[1]}/${match[2]}` : null;
}

function originRemote(git: Git, repo: string): Promise<string | null> {
  return git.tryRun(repo, ['remote', 'get-url', 'origin']);
}

export async function originOwner(
  git: Git,
  repo: string,
): Promise<string | null> {
  const url = await originRemote(git, repo);
  return url ? githubOwner(url) : null;
}

export async function originGithubUrl(
  git: Git,
  repo: string,
): Promise<string | null> {
  const url = await originRemote(git, repo);
  return url ? githubRepoUrl(url) : null;
}

export async function cloneRepo(
  run: CommandRunner,
  env: NodeJS.ProcessEnv,
  url: string,
  destination: string,
): Promise<void> {
  await mkdir(path.dirname(destination), { recursive: true });
  const result = await run('git', ['clone', url, destination], {
    env,
    timeoutMs: CLONE_TIMEOUT_MS,
  });
  if (result.exitCode !== 0) throw new GitError(['clone'], result.stderr);
}

async function hasRemoteBranch(git: Git, repo: string, branch: string) {
  const ref = `refs/remotes/origin/${branch}`;
  return (await git.tryRun(repo, ['rev-parse', '--verify', ref])) !== null;
}

export async function isEmptyRepo(git: Git, repo: string): Promise<boolean> {
  return (
    (await git.stdout(repo, ['rev-list', '-n', '1', '--all'])).trim() === ''
  );
}

async function seedBaseBranch(git: Git, repo: string, base: string) {
  const emptyTree = (await git.stdout(repo, ['mktree'], '')).trim();
  const commit = await git.run(repo, [
    'commit-tree',
    emptyTree,
    '-m',
    INITIAL_COMMIT_MESSAGE,
  ]);
  await git.tryRun(repo, [
    'update-ref',
    `refs/heads/${base}`,
    commit.trim(),
    '',
  ]);
  await git.tryRun(repo, ['push', 'origin', base]);
}

export async function startPoint(git: Git, repo: string, base: string) {
  await fetchRef(git, repo, base);
  if (await isEmptyRepo(git, repo)) await seedBaseBranch(git, repo, base);
  return (await hasRemoteBranch(git, repo, base)) ? `origin/${base}` : base;
}

export async function commitsBehind(
  git: Git,
  worktree: string,
  base: string,
): Promise<number> {
  const from = await startPoint(git, worktree, base);
  const count = await git.run(worktree, [
    'rev-list',
    '--count',
    `HEAD..${from}`,
  ]);
  return Number(count.trim());
}

export async function gitDirs(git: Git, worktree: string): Promise<string[]> {
  const output = await git.run(worktree, [
    'rev-parse',
    '--path-format=absolute',
    '--git-common-dir',
    '--absolute-git-dir',
  ]);
  return [...new Set(output.trim().split('\n'))];
}

async function excludeContextDir(git: Git, worktree: string): Promise<void> {
  const [commonDir] = await gitDirs(git, worktree);
  const excludeFile = path.join(commonDir, 'info', 'exclude');
  const existing = await readFile(excludeFile, 'utf8').catch(() => '');
  const entry = `/${CONTEXT_DIR}/`;
  if (existing.split('\n').includes(entry)) return;
  await mkdir(path.dirname(excludeFile), { recursive: true });
  const separator = existing && !existing.endsWith('\n') ? '\n' : '';
  await appendFile(excludeFile, `${separator}${entry}\n`);
}

export async function prepareWorktree(git: Git, worktree: string) {
  await mkdir(path.join(worktree, CONTEXT_DIR), { recursive: true });
  await excludeContextDir(git, worktree);
}

async function createWorktree(
  git: Git,
  repo: string,
  worktree: string,
  args: string[],
): Promise<void> {
  await mkdir(path.dirname(worktree), { recursive: true });
  await git.run(repo, ['worktree', 'add', '--quiet', ...args]);
  await prepareWorktree(git, worktree);
}

export function addWorktree(
  git: Git,
  repo: string,
  worktree: string,
  branch: string,
  from: string,
): Promise<void> {
  return createWorktree(git, repo, worktree, [
    '--no-track',
    '-b',
    branch,
    worktree,
    from,
  ]);
}

export async function addBranchWorktree(
  git: Git,
  repo: string,
  worktree: string,
  branch: string,
): Promise<void> {
  await fetchRef(git, repo, branch);
  const args = (await branchExists(git, repo, branch))
    ? [worktree, branch]
    : ['--track', '-b', branch, worktree, `origin/${branch}`];
  await createWorktree(git, repo, worktree, args);
}

export function addDetachedWorktree(
  git: Git,
  repo: string,
  worktree: string,
  from: string,
): Promise<void> {
  return createWorktree(git, repo, worktree, ['--detach', worktree, from]);
}

async function switchWorktree(git: Git, worktree: string, args: string[]) {
  // The last workspace's artifacts must not show up in the next one.
  await rm(path.join(worktree, CONTEXT_DIR), { recursive: true, force: true });
  await git.run(worktree, ['switch', '--quiet', ...args]);
  await prepareWorktree(git, worktree);
}

export function switchToNewBranch(
  git: Git,
  worktree: string,
  branch: string,
  from: string,
): Promise<void> {
  return switchWorktree(git, worktree, ['--no-track', '-c', branch, from]);
}

export function switchToBranch(
  git: Git,
  worktree: string,
  branch: string,
): Promise<void> {
  return switchWorktree(git, worktree, [branch]);
}

// No -x: gitignored caches such as node_modules are what make a reused worktree fast.
export async function cleanWorktree(git: Git, worktree: string) {
  await git.run(worktree, ['clean', '-fd']);
}

export async function detachWorktree(git: Git, worktree: string) {
  await git.tryRun(worktree, ['switch', '--detach']);
  await git.tryRun(worktree, ['reset', '--hard']);
  await git.tryRun(worktree, ['clean', '-fd']);
}

export async function isClean(git: Git, worktree: string): Promise<boolean> {
  return (await git.tryRun(worktree, ['status', '--porcelain'])) === '';
}

export async function checkoutDetached(
  git: Git,
  worktree: string,
  from: string,
): Promise<void> {
  await git.run(worktree, ['checkout', '--detach', '--force', from]);
}

export async function whyOtherCode(
  git: Git,
  worktree: string,
  pr: { number: number; headRefName: string; headRefOid: string },
): Promise<string | null> {
  if (!(await isClean(git, worktree)))
    return 'This workspace has changes that are not committed. Commit and push them, then merge';
  const contains = ['merge-base', '--is-ancestor', pr.headRefOid, 'HEAD'];
  if ((await git.tryRun(worktree, contains)) === null)
    return `#${pr.number} has commits that are not in this workspace. Pull them, then merge`;
  if ((await currentBranch(git, worktree)) !== pr.headRefName) return null;
  const head = await git.tryRun(worktree, ['rev-parse', 'HEAD']);
  return head?.trim() === pr.headRefOid
    ? null
    : `This workspace has commits that are not in #${pr.number}. Push them, then merge`;
}

const PLAIN_PATHS = ['-c', 'core.quotePath=false'];
const REMOTE_PREFIX = 'refs/remotes/origin/';
const LOCAL_PREFIX = 'refs/heads/';

export async function listBranches(git: Git, repo: string): Promise<string[]> {
  await git.tryRun(repo, ['fetch', '--prune', 'origin']);
  const output = await git.tryRun(repo, [
    'for-each-ref',
    '--sort=-committerdate',
    '--format=%(refname)',
    LOCAL_PREFIX,
    REMOTE_PREFIX,
  ]);
  const names = (output ?? '')
    .split('\n')
    .map((ref) => ref.replace(LOCAL_PREFIX, '').replace(REMOTE_PREFIX, ''))
    .filter((name) => name && name !== 'HEAD');
  return [...new Set(names)];
}

export async function restoreWorktree(
  git: Git,
  repo: string,
  worktree: string,
  branch: string,
): Promise<void> {
  await git.tryRun(repo, ['worktree', 'prune']);
  await git.run(repo, ['worktree', 'add', '--quiet', worktree, branch]);
  await prepareWorktree(git, worktree);
}

export async function removeWorktree(
  git: Git,
  repo: string,
  worktree: string,
): Promise<void> {
  await git.tryRun(repo, ['worktree', 'remove', '--force', worktree]);
  await git.tryRun(repo, ['worktree', 'prune']);
}

export async function removeCleanWorktree(
  git: Git,
  repo: string,
  worktree: string,
): Promise<boolean> {
  return (await git.tryRun(repo, ['worktree', 'remove', worktree])) !== null;
}

export async function listWorktrees(
  git: Git,
  repo: string,
): Promise<GitWorktree[]> {
  const output = await git.stdout(repo, ['worktree', 'list', '--porcelain']);
  return output.split('\n\n').flatMap((entry) => {
    const lines = entry.split('\n');
    const worktree = lines.find((line) => line.startsWith(WORKTREE_LINE));
    if (!worktree) return [];
    const branch = lines.find((line) => line.startsWith(BRANCH_LINE));
    return [
      {
        path: worktree.slice(WORKTREE_LINE.length),
        branch: branch ? branch.slice(BRANCH_LINE.length) : null,
      },
    ];
  });
}

export async function branchExists(git: Git, repo: string, branch: string) {
  const ref = `refs/heads/${branch}`;
  return (await git.tryRun(repo, ['rev-parse', '--verify', ref])) !== null;
}

// A commit made on GitHub may be unknown here, so Git ignores what it lacks.
// GitHub can also rewrite the branch, so a commit counts as pushed if the
// remote branch ever had it.
export async function hasUnpushedCommits(
  git: Git,
  repo: string,
  branch: string,
  commitOnGithub: string,
): Promise<boolean> {
  if (!(await branchExists(git, repo, branch))) return false;
  const remoteBranch = `refs/remotes/origin/${branch}`;
  const everOnRemote = await git.tryRun(repo, [
    'reflog',
    'show',
    '--format=%H',
    remoteBranch,
  ]);
  const found = await git.run(repo, [
    'rev-list',
    '-1',
    '--ignore-missing',
    `refs/heads/${branch}`,
    '--not',
    commitOnGithub,
    remoteBranch,
    ...(everOnRemote ?? '').split('\n').filter(Boolean),
  ]);
  return Boolean(found.trim());
}

export async function currentBranch(git: Git, worktree: string) {
  return (await git.tryRun(worktree, ['branch', '--show-current']))?.trim();
}

export async function mergeBase(git: Git, worktree: string, base: string) {
  for (const candidate of [`origin/${base}`, base]) {
    const sha = await git.tryRun(worktree, ['merge-base', 'HEAD', candidate]);
    if (sha?.trim()) return sha.trim();
  }
  return 'HEAD';
}

export function parseNumstat(output: string) {
  const stats = new Map<string, { additions: number; deletions: number }>();
  for (const line of output.split('\n')) {
    const [added, deleted, ...rest] = line.split('\t');
    if (!rest.length) continue;
    stats.set(rest.at(-1) ?? '', {
      additions: added === BINARY_STAT ? 0 : Number(added),
      deletions: deleted === BINARY_STAT ? 0 : Number(deleted),
    });
  }
  return stats;
}

export function parseNameStatus(output: string): Map<string, FileStatus> {
  const statuses = new Map<string, FileStatus>();
  for (const line of output.split('\n')) {
    const [code, ...paths] = line.split('\t');
    if (!code || !paths.length) continue;
    statuses.set(paths.at(-1) ?? '', code.charAt(0) as FileStatus);
  }
  return statuses;
}

function countLines(text: string): number {
  if (!text) return 0;
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
}

async function untrackedFiles(git: Git, worktree: string): Promise<string[]> {
  const output = await git.run(worktree, [
    ...PLAIN_PATHS,
    'ls-files',
    '--others',
    '--exclude-standard',
  ]);
  return output.split('\n').filter(Boolean);
}

async function untrackedChange(
  worktree: string,
  file: string,
): Promise<FileChange> {
  const text = await readFile(path.join(worktree, file), 'utf8').catch(
    () => '',
  );
  return { path: file, status: 'A', additions: countLines(text), deletions: 0 };
}

export async function changedFiles(
  git: Git,
  worktree: string,
  base: string,
): Promise<FileChange[]> {
  const from = await mergeBase(git, worktree, base);
  const [numstat, nameStatus, untracked] = await Promise.all([
    git.run(worktree, [...PLAIN_PATHS, 'diff', '--numstat', '-M', from]),
    git.run(worktree, [...PLAIN_PATHS, 'diff', '--name-status', '-M', from]),
    untrackedFiles(git, worktree),
  ]);
  const stats = parseNumstat(numstat);
  const tracked = [...parseNameStatus(nameStatus)].map(([file, status]) => ({
    path: file,
    status,
    additions: stats.get(file)?.additions ?? 0,
    deletions: stats.get(file)?.deletions ?? 0,
  }));
  const added = await Promise.all(
    untracked.map((file) => untrackedChange(worktree, file)),
  );
  return [...tracked, ...added].sort((a, b) => a.path.localeCompare(b.path));
}

export async function fileDiff(
  git: Git,
  worktree: string,
  base: string,
  file: string,
): Promise<string> {
  const from = await mergeBase(git, worktree, base);
  const tracked = await git.run(worktree, ['diff', '-M', from, '--', file]);
  if (tracked) return tracked;
  const untracked = await git.tryRun(worktree, [
    'ls-files',
    '--others',
    '--exclude-standard',
    '--',
    file,
  ]);
  if (!untracked?.trim()) return '';
  return git.stdout(worktree, ['diff', '--no-index', '/dev/null', file]);
}

export async function branchPatch(
  git: Git,
  worktree: string,
  base: string,
): Promise<string> {
  const from = await mergeBase(git, worktree, base);
  const [tracked, untracked] = await Promise.all([
    git.run(worktree, ['diff', '-M', from]),
    untrackedFiles(git, worktree),
  ]);
  const added = await Promise.all(
    untracked.map((file) =>
      git.stdout(worktree, ['diff', '--no-index', '/dev/null', file]),
    ),
  );
  return [tracked, ...added].join('');
}

export async function listFiles(git: Git, worktree: string): Promise<string[]> {
  const output = await git.run(worktree, [
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
  ]);
  return [...new Set(output.split('\n').filter(Boolean))].sort();
}

export async function createCheckpoint(
  git: Git,
  worktree: string,
): Promise<Checkpoint | null> {
  const head = (await git.tryRun(worktree, ['rev-parse', 'HEAD']))?.trim();
  if (!head) return null;
  const gitDir = (
    await git.run(worktree, ['rev-parse', '--absolute-git-dir'])
  ).trim();
  const indexFile = path.join(gitDir, 'korev-checkpoint-index');
  const env = { GIT_INDEX_FILE: indexFile };
  const seeded = await copyFile(path.join(gitDir, 'index'), indexFile).then(
    () => true,
    () => false,
  );
  if (!seeded) await git.run(worktree, ['read-tree', head], env);
  await git.run(worktree, ['add', '-A'], env);
  const tree = (await git.run(worktree, ['write-tree'], env)).trim();
  const snapshot = (
    await git.run(worktree, [
      'commit-tree',
      tree,
      '-p',
      head,
      '-m',
      SNAPSHOT_MESSAGE,
    ])
  ).trim();
  await git.run(worktree, [
    'update-ref',
    `${CHECKPOINT_REF_PREFIX}${snapshot}`,
    snapshot,
  ]);
  return { head, snapshot };
}

export async function restoreCheckpoint(
  git: Git,
  worktree: string,
  checkpoint: Checkpoint,
): Promise<void> {
  await git.run(worktree, ['reset', '--hard', checkpoint.head]);
  await git.run(worktree, ['clean', '-fd']);
  await git.run(worktree, ['checkout', checkpoint.snapshot, '--', '.']);
  await git.run(worktree, ['reset', '--mixed', checkpoint.head]);
}

export async function isIgnored(git: Git, dir: string, file: string) {
  return (await git.tryRun(dir, ['check-ignore', '-q', file])) !== null;
}

export async function renameBranch(
  git: Git,
  worktree: string,
  from: string,
  to: string,
) {
  await git.run(worktree, ['branch', '-m', from, to]);
}

export async function deleteBranch(git: Git, repo: string, branch: string) {
  await git.tryRun(repo, ['branch', '-D', branch]);
}

export async function fetchRef(git: Git, repo: string, ref: string) {
  await git.tryRun(repo, ['fetch', 'origin', ref]);
}

export async function branchIsIn(
  git: Git,
  repo: string,
  branch: string,
  commit: string,
): Promise<boolean> {
  const args = ['merge-base', '--is-ancestor', `refs/heads/${branch}`, commit];
  return (await git.tryRun(repo, args)) !== null;
}

export async function mergeBranch(
  git: Git,
  worktree: string,
  branch: string,
  env: NodeJS.ProcessEnv,
): Promise<boolean> {
  try {
    await git.run(worktree, ['merge', '--no-edit', branch], env);
    return true;
  } catch {
    await git.tryRun(worktree, ['merge', '--abort']);
    return false;
  }
}

export async function hasOwnCommits(
  git: Git,
  repo: string,
  branch: string,
  base: string,
): Promise<boolean> {
  const count = await git.tryRun(repo, [
    'rev-list',
    '--count',
    `origin/${base}..refs/heads/${branch}`,
  ]);
  return count === null
    ? branchExists(git, repo, branch)
    : Number(count.trim()) > 0;
}

export async function hasUpstream(git: Git, worktree: string) {
  return (
    (await git.tryRun(worktree, [
      'rev-parse',
      '--abbrev-ref',
      '@{upstream}',
    ])) !== null
  );
}

export async function userSlug(git: Git, dir: string): Promise<string> {
  const name = (await git.tryRun(dir, ['config', 'user.name']))?.trim() ?? '';
  return slugify(name) || 'korev';
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
