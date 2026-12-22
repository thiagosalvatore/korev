import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from 'vitest';
import {
  runProcess,
  type CommandResult,
  type CommandRunner,
} from './command-runner';
import { plainSecretBox } from './claude-accounts';
import { SIGNING_NUDGE } from './commit-signing';
import type { Notice } from './context';
import { nodeFileSystem } from './file-system';
import {
  DEFAULT_CLAUDE_ACCOUNT,
  DEFAULT_EFFORT,
  type AppState,
  type ScriptKind,
  type SendOptions,
  type Workspace,
  type WorkspaceSource,
} from '../shared/model';
import { autoTeam, DEFAULT_AUTO_TEAM } from '../shared/teams';
import { AUTOMATION_TICK_MS } from './automations';
import {
  createKorev,
  IDLE_PR_POLL_FACTOR,
  PR_POLL_MS,
  type Korev,
} from './korev';
import { mergePlan } from '../shared/merge-order';
import { missions } from '../shared/missions';
import { soloTeam, type TeamCheck } from '../shared/teams';
import { askSections } from '../shared/workspaces';
import type { RemoteSettings } from './remote-access';
import type { Release } from './updates';

const APP_VERSION = '1.2.0';
const INSTALLED_RELEASE: Release = {
  version: APP_VERSION,
  notes: '- Faster startup',
  url: 'https://github.com/thiagosalvatore/korev/releases/tag/v1.2.0',
};

const FAKE_AGENT_BIN = path.resolve(__dirname, '../../test-support/bin');
const KOREV_CLI_DIR = path.resolve(__dirname, '../../cli');
const SYSTEM_LANGUAGE = 'en-GB';
const WAIT_TIMEOUT_MS = 10_000;
const TEST_TIMEOUT_MS = 30_000;
const TEAM_TOKEN = 'sk-ant-oat01-team';
const MYTHOS = 'claude-mythos-1';

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

async function waitFor(check: () => Promise<boolean>) {
  const deadline = Date.now() + WAIT_TIMEOUT_MS;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error('Timed out waiting');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

const spawned: { args: string[]; cwd: string }[] = [];

const CONDUCTOR_SETTINGS = `
[git]
archive_on_merge = true
branch_prefix_type = "custom"
branch_prefix = "agent"
delete_branch_on_archive = true
[models]
default = "opus-5-1m"
default_plan_mode = true
[models.codex]
default_thinking_level = "high"
`;

let conductorRepos: Record<string, string | null>[] = [];
let openPr: Record<string, unknown> | null = null;
let prsByUrl: Record<string, Record<string, unknown>> = {};
let stacksByUrl: Record<string, Record<string, unknown>> = {};
let reviewsByUrl: Record<string, Record<string, unknown>> = {};
let ghMerges: string[][] = [];
let ghEdits: string[][] = [];
let onGhMerge: (args: readonly string[]) => void = () => undefined;
let ghReviews: string[][] = [];
let gitAddGate: Promise<void> | null = null;
let mergeBaseGate: Promise<void> | null = null;
let mergeBasesStarted = 0;
let agentVersionGate: Promise<void> | null = null;
let agentVersionsWaiting = 0;
let prFetchGate: Promise<void> | null = null;
let prFetchesWaiting = 0;
let ghCalls: string[][] = [];
let ghFailure: CommandResult | null = null;
let clockOffsetMs = 0;
let prDiff = '';
let prsByNumber: Record<string, Record<string, unknown>> = {};
let diffsByNumber: Record<string, string> = {};

const README_PATCH = `diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -1 +1,2 @@
 # acme
+Install it.
`;

const BRANCH_PR_URL = 'https://github.com/acme/web/pull/7';

function fakePrView(ref: string) {
  const pr = prsByNumber[ref] ?? openPr;
  return pr
    ? { exitCode: 0, stdout: JSON.stringify(pr), stderr: '' }
    : { exitCode: 1, stdout: '', stderr: 'no pull requests found' };
}

function fakePrAt(url: string) {
  const number = url.split('/').pop();
  if (prsByUrl[url]) return prsByUrl[url];
  if (number && prsByNumber[number]) return prsByNumber[number];
  return openPr && String(openPr.number) === number ? openPr : null;
}

function branchPrUrl(branch: string) {
  const pr = [openPr, ...Object.values(prsByUrl)].find(
    (entry) => entry && (entry.headRefName ?? branch) === branch,
  );
  if (!pr) return null;
  return String(pr.url ?? `https://github.com/acme/web/pull/${pr.number}`);
}

function fakePrNode(url: string) {
  const pr = fakePrAt(url);
  if (!pr) return null;
  const checks = (pr.statusCheckRollup as unknown[] | undefined) ?? [];
  return {
    url,
    ...pr,
    commits: {
      nodes: [
        {
          commit: {
            statusCheckRollup: {
              contexts: { pageInfo: { hasNextPage: false }, nodes: checks },
            },
          },
        },
      ],
    },
    ...stacksByUrl[url],
  };
}

const ALIASED_LOOKUP =
  /(q\d+): (?:resource\(url: ("[^"]*")|repository\([^)]*\) {\s*pullRequests\(headRefName: ("[^"]*"))/g;

function fakePrBatch(query: string) {
  const data: Record<string, unknown> = { viewer: { login: 'me' } };
  for (const [, alias, url, branch] of query.matchAll(ALIASED_LOOKUP)) {
    if (url) {
      data[alias] = fakePrNode(JSON.parse(url) as string);
      continue;
    }
    const found = branchPrUrl(JSON.parse(branch) as string);
    data[alias] = { pullRequests: { nodes: found ? [{ url: found }] : [] } };
  }
  return { exitCode: 0, stdout: JSON.stringify({ data }), stderr: '' };
}

function fakeReviewStatus(url: string | undefined) {
  const resource = (url && reviewsByUrl[url]) ?? null;
  return {
    exitCode: 0,
    stdout: JSON.stringify({ data: { viewer: { login: 'me' }, resource } }),
    stderr: '',
  };
}

function fakePrStack(args: readonly string[]) {
  const url = args.find((arg) => arg.startsWith('url='))?.slice('url='.length);
  if (args.some((arg) => arg.includes('viewerLatestReview')))
    return fakeReviewStatus(url);
  const resource = (url && stacksByUrl[url]) ?? {
    stackEntry: null,
    stack: null,
  };
  return {
    exitCode: 0,
    stdout: JSON.stringify({ data: { resource } }),
    stderr: '',
  };
}

function isGhMerge(args: readonly string[]) {
  return ['pr', 'stack'].includes(args[0]) && args[1] === 'merge';
}

const runWithFakeSqlite: CommandRunner = async (file, args, options) => {
  if (file === 'sqlite3')
    return { exitCode: 0, stdout: JSON.stringify(conductorRepos), stderr: '' };
  if (file === 'gh') ghCalls.push([...args]);
  if (file === 'gh' && ghFailure) return ghFailure;
  if (file === 'gh' && args[0] === 'pr' && args[1] === 'view')
    return fakePrView(args[2]);
  if (file === 'gh' && args[0] === 'repo' && args[1] === 'view')
    return { exitCode: 0, stdout: 'acme/web\n', stderr: '' };
  const query = args.find((arg) => arg.startsWith('query=')) ?? '';
  if (file === 'gh' && args.includes('graphql') && query.includes('q0:')) {
    if (prFetchGate) {
      prFetchesWaiting++;
      await prFetchGate;
    }
    return fakePrBatch(query);
  }
  if (file === 'gh' && args[0] === 'pr' && args[1] === 'diff')
    return {
      exitCode: 0,
      stdout: diffsByNumber[args[2]] ?? prDiff,
      stderr: '',
    };
  if (file === 'gh' && args[0] === 'pr' && args.includes('--head')) {
    const head = args[args.indexOf('--head') + 1];
    const found = Object.values(prsByNumber).filter(
      (pr) => pr.headRefName === head,
    );
    return { exitCode: 0, stdout: JSON.stringify(found), stderr: '' };
  }
  if (file === 'gh' && args[0] === 'api' && args[1] === 'graphql')
    return fakePrStack(args);
  if (file === 'gh' && args[0] === 'pr' && args[1] === 'review') {
    ghReviews.push([...args]);
    return { exitCode: 0, stdout: '', stderr: '' };
  }
  if (file === 'gh' && args[0] === 'pr' && args[1] === 'edit') {
    ghEdits.push([...args]);
    const edited = Object.values(prsByUrl).find(
      ({ number }) => String(number) === args[2],
    );
    if (edited) edited.baseRefName = args[args.indexOf('--base') + 1];
    return { exitCode: 0, stdout: '', stderr: '' };
  }
  if (file === 'gh' && isGhMerge(args)) {
    ghMerges.push([...args]);
    onGhMerge(args);
    return { exitCode: 0, stdout: '', stderr: '' };
  }
  if (file === 'git' && args[0] === 'add' && gitAddGate) await gitAddGate;
  if (file === 'git' && args[0] === 'merge-base') {
    mergeBasesStarted++;
    if (mergeBaseGate) await mergeBaseGate;
  }
  if (args[0] === '--version' && agentVersionGate) {
    agentVersionsWaiting++;
    await agentVersionGate;
  }
  return runProcess(file, args, options);
};

const noPty = (_file: string, args: string[], options: { cwd: string }) => {
  spawned.push({ args, cwd: options.cwd });
  return fakePty();
};

const ptyExits: ((event: { exitCode: number }) => void)[] = [];

const ptyOutputs: ((data: string) => void)[] = [];

const fakePty = () => ({
  onData: (listener: (data: string) => void) => {
    ptyOutputs.push(listener);
  },
  onExit: (listener: (event: { exitCode: number }) => void) => {
    ptyExits.push(listener);
  },
  write: () => undefined,
  resize: () => undefined,
  kill: () => undefined,
});

describe('Korev core', { timeout: TEST_TIMEOUT_MS }, () => {
  let home: string;
  let repoPath: string;
  let chosenDirectory: string;
  let chosenSoundFile: string | null;
  let korev: Korev;
  let playSound: Mock<(file: string) => void>;
  let notify: Mock<(notice: Notice) => void>;
  let windowFocused: boolean;
  let keepAwake: Mock<(on: boolean) => void>;
  let showFileMenu: Mock<(file: string) => void>;
  let applyRemote: Mock<(settings: RemoteSettings) => Promise<void>>;
  let emit: Mock<(event: string, payload: unknown) => void>;
  let fetchRelease: Mock<(which: string) => Promise<Release | null>>;

  async function initRepo(name: string) {
    const dir = path.join(home, name);
    execFileSync('git', ['init', '-q', '-b', 'main', dir]);
    git(dir, 'config', 'user.email', 'dev@example.com');
    git(dir, 'config', 'user.name', 'Dev');
    git(dir, 'config', 'commit.gpgsign', 'false');
    await writeFile(path.join(dir, 'README.md'), `# ${name}\n`);
    await writeFile(path.join(dir, '.gitignore'), '.env\n');
    await writeFile(path.join(dir, '.env'), 'SECRET=1\n');
    git(dir, 'add', 'README.md', '.gitignore');
    git(dir, 'commit', '-q', '-m', 'init');
    return dir;
  }

  function openKorev() {
    return createKorev({
      run: runWithFakeSqlite,
      env: { ...process.env, PATH: `${FAKE_AGENT_BIN}:${process.env.PATH}` },
      shell: '/bin/sh',
      home,
      userDataPath: path.join(home, 'user-data'),
      signer: path.join(home, 'korev-sign'),
      cliDir: KOREV_CLI_DIR,
      fs: nodeFileSystem,
      secrets: plainSecretBox,
      spawnPty: noPty,
      emit,
      notify,
      playSound,
      isWindowFocused: () => windowFocused,
      setBadge: () => undefined,
      keepAwake,
      systemLanguage: SYSTEM_LANGUAGE,
      now: () => new Date(Date.now() + clockOffsetMs),
      newId: () => randomUUID(),
      chooseDirectory: async () => chosenDirectory,
      chooseSoundFile: async () => chosenSoundFile,
      openPath: async () => undefined,
      showFileMenu,
      openExternal: async () => undefined,
      applyTheme: () => undefined,
      remote: {
        status: () => ({
          address: null,
          devices: [],
          loginUrl: null,
          error: null,
        }),
        pairing: async () => null,
        apply: applyRemote,
        revoke: async () => undefined,
        registerPushToken: async () => undefined,
        unregisterPushToken: async () => undefined,
      },
      dictation: {
        status: () => ({ status: 'missing' }),
        prepare: () => undefined,
        transcribe: async () => '',
        cancel: () => undefined,
      },
      appVersion: APP_VERSION,
      fetchRelease,
      installUpdate: async () => ({ ok: true, value: undefined }),
    });
  }

  beforeEach(async () => {
    home = await mkdtemp(path.join(tmpdir(), 'korev-core-'));
    repoPath = await initRepo('acme');
    chosenDirectory = repoPath;
    chosenSoundFile = null;
    playSound = vi.fn();
    notify = vi.fn();
    windowFocused = true;
    keepAwake = vi.fn();
    showFileMenu = vi.fn();
    applyRemote = vi.fn(async () => undefined);
    emit = vi.fn();
    fetchRelease = vi.fn(async () => INSTALLED_RELEASE);
    korev = await openKorev();
    await korev.api.updateSettings({
      branchPrefix: 'dev',
      autoRenameBranches: false,
    });
  });

  afterEach(async () => {
    openPr = null;
    prsByUrl = {};
    stacksByUrl = {};
    reviewsByUrl = {};
    ghMerges = [];
    ghEdits = [];
    onGhMerge = () => undefined;
    ghReviews = [];
    gitAddGate = null;
    mergeBaseGate = null;
    mergeBasesStarted = 0;
    agentVersionGate = null;
    agentVersionsWaiting = 0;
    prFetchGate = null;
    prFetchesWaiting = 0;
    ghCalls = [];
    ghFailure = null;
    clockOffsetMs = 0;
    prDiff = '';
    prsByNumber = {};
    diffsByNumber = {};
    await korev.shutdown();
    vi.useRealTimers();
    await rm(home, { recursive: true, force: true });
  });

  async function addRepo() {
    const added = await korev.api.addRepo();
    if (!added.ok || !added.value) throw new Error('repo not added');
    return added.value;
  }

  async function workspaceState(workspaceId: string) {
    const state = await korev.api.getState();
    return {
      workspace: state.workspaces.find((ws) => ws.id === workspaceId)!,
      runtime: state.runtime[workspaceId],
    };
  }

  async function waitUntilCreated(workspaceId: string) {
    await waitFor(
      async () =>
        (await workspaceState(workspaceId)).runtime.status !== 'creating',
    );
    return workspaceState(workspaceId);
  }

  async function waitForTurn(sessionId: string) {
    await waitFor(async () => {
      const items = await korev.api.transcript(sessionId);
      return items
        .slice(items.findLastIndex((item) => item.kind === 'user'))
        .some((item) => item.kind === 'result');
    });
  }

  async function createWorkspace(
    task: SendOptions | null = null,
    source?: WorkspaceSource,
  ) {
    const repo = await addRepo();
    const created = await korev.api.createWorkspaces([repo.id], task, source);
    if (!created.ok) throw new Error(created.message);
    const { workspace } = await waitUntilCreated(created.value[0].id);
    if (task) await waitForTurn(workspace.sessions[0].id);
    return workspace;
  }

  function task(text: string): SendOptions {
    return {
      text,
      agent: 'claude',
      model: 'claude-sonnet-5-5',
      effort: 'high',
      planMode: false,
      fast: false,
    };
  }

  async function sendAndWait(sessionId: string, text: string) {
    const sent = await korev.api.send(sessionId, {
      text,
      agent: 'claude',
      model: 'claude-sonnet-5-5',
      effort: 'high',
      planMode: false,
      fast: false,
    });
    expect(sent.ok).toBe(true);
    await waitFor(
      async () => (await korev.api.getState()).runningSessions.length === 0,
    );
  }

  it('restarts remote access only when a remote setting changes', async () => {
    applyRemote.mockClear();
    await korev.api.updateSettings({ theme: 'dark' });
    expect(applyRemote).not.toHaveBeenCalled();
    await korev.api.updateSettings({ remoteAccess: true });
    expect(applyRemote).toHaveBeenCalledWith(
      expect.objectContaining({ remoteAccess: true }),
    );
  });

  it('answers the user CLI at the URL in its file until shutdown', async () => {
    const urlFile = path.join(home, 'user-data', 'cli-url');
    const url = (await readFile(urlFile, 'utf8')).trim();

    const response = await fetch(url, {
      method: 'POST',
      body: new URLSearchParams([
        ['a', 'chats'],
        ['a', 'list'],
      ]),
    });
    await korev.shutdown();
    const fileAfterShutdown = existsSync(urlFile);
    korev = await openKorev();

    expect(await response.text()).toBe('No open chats.\n');
    expect(fileAfterShutdown).toBe(false);
  });

  it('shows the notes of the installed version once', async () => {
    await korev.showWhatsNew();
    expect(fetchRelease).toHaveBeenCalledWith(APP_VERSION);
    expect((await korev.api.getState()).whatsNew?.notes).toBe(
      '- Faster startup',
    );

    await korev.api.dismissWhatsNew();
    const state = await korev.api.getState();
    expect(state.whatsNew).toBeNull();
    expect(state.settings.lastSeenVersion).toBe(APP_VERSION);

    fetchRelease.mockClear();
    await korev.showWhatsNew();
    expect(fetchRelease).not.toHaveBeenCalled();
  });

  it('creates an empty workspace with .context ignored and .env copied', async () => {
    const workspace = await createWorkspace();

    expect(workspace.name).toBe('workspace');
    expect(workspace.branch).toBe('dev/workspace');
    expect(git(workspace.path, 'branch', '--show-current')).toBe(
      workspace.branch,
    );
    expect(existsSync(path.join(workspace.path, '.context'))).toBe(true);
    expect(await readFile(path.join(workspace.path, '.env'), 'utf8')).toBe(
      'SECRET=1\n',
    );
    expect(await korev.api.changes(workspace.id)).toEqual([]);
  });

  it('picks up the PR an agent opened as soon as its turn finishes', async () => {
    const workspace = await createWorkspace();
    expect((await workspaceState(workspace.id)).runtime.prs).toEqual([]);
    openPr = { number: 7, state: 'OPEN', url: BRANCH_PR_URL };

    await sendAndWait(workspace.sessions[0].id, 'Open a PR');

    await waitFor(
      async () =>
        (await workspaceState(workspace.id)).runtime.prs[0]?.number === 7,
    );
  });

  it('archives a workspace whose PR merged during an agent turn once the turn finishes', async () => {
    await korev.api.updateSettings({ archiveOnMerge: true });
    const workspace = await createWorkspace();
    openPr = {
      number: 7,
      url: BRANCH_PR_URL,
      state: 'MERGED',
      mergedAt: '2020-01-01T00:00:00Z',
    };

    await sendAndWait(workspace.sessions[0].id, 'Keep going');

    await waitFor(
      async () =>
        (await workspaceState(workspace.id)).workspace.archivedAt !== null,
    );
    expect(emit).toHaveBeenCalledWith(
      'toast',
      expect.objectContaining({ tone: 'success' }),
    );
  });

  it('checks the PR of every workspace on a timer', async () => {
    await korev.shutdown();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    korev = await openKorev();
    const workspace = await createWorkspace();
    openPr = { number: 7, url: BRANCH_PR_URL, state: 'OPEN' };

    vi.advanceTimersByTime(PR_POLL_MS);

    await waitFor(
      async () =>
        (await workspaceState(workspace.id)).runtime.prs[0]?.number === 7,
    );
  });

  async function pollingKorev() {
    await korev.shutdown();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    korev = await openKorev();
  }

  function pollAfter(ms: number) {
    clockOffsetMs += ms;
    vi.advanceTimersByTime(PR_POLL_MS);
  }

  function pollAfterIdle() {
    pollAfter(PR_POLL_MS * IDLE_PR_POLL_FACTOR);
  }

  function prBatches() {
    return ghCalls.filter((args) => args.includes('graphql'));
  }

  async function settle() {
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  async function workspaceWithOpenPr() {
    const workspace = await createWorkspace();
    openPr = {
      number: 7,
      url: BRANCH_PR_URL,
      state: 'OPEN',
      headRefName: workspace.branch,
    };
    await korev.api.prStatuses(workspace.id);
    ghCalls = [];
    return workspace;
  }

  it('checks a workspace without a running agent every 2 minutes, not every 30 seconds', async () => {
    await pollingKorev();
    await workspaceWithOpenPr();

    pollAfter(PR_POLL_MS);
    await settle();
    expect(prBatches()).toHaveLength(0);

    pollAfterIdle();
    await waitFor(async () => prBatches().length === 1);
  });

  it('checks every 30 seconds while an agent works on an open PR', async () => {
    await pollingKorev();
    const workspace = await workspaceWithOpenPr();
    const [session] = workspace.sessions;
    await korev.api.send(session.id, task('hold-turn'));
    await waitFor(async () =>
      (await korev.api.getState()).runningSessions.includes(session.id),
    );

    pollAfter(PR_POLL_MS);

    await waitFor(async () => prBatches().length === 1);
    await korev.api.stop(session.id);
  });

  it('checks the setting interval while an agent works on an open PR', async () => {
    await pollingKorev();
    await korev.api.updateSettings({ prCheckSeconds: 120 });
    const workspace = await workspaceWithOpenPr();
    const [session] = workspace.sessions;
    await korev.api.send(session.id, task('hold-turn'));
    await waitFor(async () =>
      (await korev.api.getState()).runningSessions.includes(session.id),
    );

    pollAfter(PR_POLL_MS);
    await settle();
    expect(prBatches()).toHaveLength(0);

    pollAfter(120_000);
    await waitFor(async () => prBatches().length === 1);
    await korev.api.stop(session.id);
  });

  it('does not ask GitHub about a merged PR again', async () => {
    const workspace = await createWorkspace();
    openPr = {
      number: 7,
      url: BRANCH_PR_URL,
      state: 'MERGED',
      mergedAt: '2020-01-01T00:00:00Z',
      headRefName: workspace.branch,
    };
    await korev.api.prStatuses(workspace.id);
    ghCalls = [];

    const prs = await korev.api.prStatuses(workspace.id);

    expect(ghCalls).toEqual([]);
    expect(prs.map((pr) => [pr.number, pr.state])).toEqual([[7, 'MERGED']]);
  });

  it("returns one PR's checks without asking GitHub again", async () => {
    const workspace = await createWorkspace();
    openPr = {
      number: 7,
      url: BRANCH_PR_URL,
      state: 'OPEN',
      headRefName: workspace.branch,
      statusCheckRollup: [
        {
          __typename: 'CheckRun',
          name: 'lint',
          status: 'COMPLETED',
          conclusion: 'SUCCESS',
          detailsUrl: 'https://ci/1',
        },
      ],
    };
    await korev.api.prStatuses(workspace.id);
    ghCalls = [];

    const checks = await korev.api.prChecks(workspace.id, BRANCH_PR_URL);

    expect(ghCalls).toEqual([]);
    expect(checks).toEqual([
      { name: 'lint', state: 'success', url: 'https://ci/1', required: true },
    ]);
    expect(await korev.api.prChecks(workspace.id, 'https://x/pull/1')).toEqual(
      [],
    );
  });

  it('checks the open PRs of every workspace with one gh call', async () => {
    await pollingKorev();
    for (const first of [11, 13, 15]) {
      const workspace = await createWorkspace();
      const urls = [first, first + 1].map((number) =>
        fakePr(number, 'OPEN', new Date().toISOString()),
      );
      prsByUrl[urls[0]].headRefName = workspace.branch;
      await sendAndWait(workspace.sessions[0].id, `open-pr ${urls.join(' ')}`);
      await waitFor(async () => (await trackedUrls(workspace.id)).length === 2);
      await korev.api.prStatuses(workspace.id);
    }
    ghCalls = [];

    pollAfterIdle();
    await waitFor(async () => prBatches().length === 1);
    await settle();

    expect(ghCalls).toHaveLength(1);
    const query = ghCalls[0].find((arg) => arg.startsWith('query='));
    expect(query?.match(/q\d+: resource/g)).toHaveLength(6);
  });

  it('keeps why the last PR check failed until a check works again', async () => {
    const workspace = await createWorkspace();
    openPr = { number: 7, url: BRANCH_PR_URL, state: 'OPEN' };
    await korev.api.prStatuses(workspace.id);
    const pollError = async () =>
      (await korev.api.getState()).runtime[workspace.id].prPollError;

    ghFailure = {
      exitCode: 1,
      stdout: '',
      stderr:
        'error connecting to api.github.com\ncheck your internet connection',
    };
    await korev.api.prStatuses(workspace.id);
    expect(await pollError()).toContain('error connecting to api.github.com');
    expect(await pollError()).not.toContain('check your internet');

    ghFailure = null;
    await korev.api.prStatuses(workspace.id);
    expect(await pollError()).toBeNull();
  });

  it('stops calling gh while GitHub rate-limits, until the limit resets', async () => {
    await pollingKorev();
    const workspace = await createWorkspace();
    openPr = { number: 7, url: BRANCH_PR_URL, state: 'OPEN' };
    const resetAt = Math.floor((Date.now() + 10 * 60_000) / 1000);
    ghFailure = {
      exitCode: 1,
      stdout: `HTTP/2.0 200 OK\nX-Ratelimit-Remaining: 0\nX-Ratelimit-Reset: ${resetAt}\n\n{"errors":[{"type":"RATE_LIMIT"}]}`,
      stderr: 'gh: API rate limit already exceeded for user ID 1.',
    };
    await korev.api.prStatuses(workspace.id);
    ghFailure = null;
    ghCalls = [];

    pollAfter(5 * 60_000);
    await korev.api.prStatuses(workspace.id);
    await settle();
    expect(ghCalls).toEqual([]);

    pollAfter(6 * 60_000);
    await waitFor(async () => prBatches().length > 0);
  });

  it('waits for a running PR check before it shuts down', async () => {
    await korev.shutdown();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    korev = await openKorev();
    await createWorkspace();
    let releasePrFetch!: () => void;
    prFetchGate = new Promise((resolve) => (releasePrFetch = resolve));

    vi.advanceTimersByTime(PR_POLL_MS);
    await waitFor(async () => prFetchesWaiting > 0);
    const shutdown = korev.shutdown().then(() => 'shut down');
    const stillWaiting = new Promise((resolve) =>
      setTimeout(() => resolve('waiting'), 100),
    );

    expect(await Promise.race([shutdown, stillWaiting])).toBe('waiting');
    releasePrFetch();
    await shutdown;
    korev = await openKorev();
  });

  it('saves the chats before it shuts down', async () => {
    const { writeAtomic } = nodeFileSystem;
    let unsaved = 0;
    const slowDisk = vi
      .spyOn(nodeFileSystem, 'writeAtomic')
      .mockImplementation(async (file, contents) => {
        if (!file.includes('transcripts')) return writeAtomic(file, contents);
        unsaved += 1;
        await new Promise((resolve) => setTimeout(resolve, 100));
        await writeAtomic(file, contents);
        unsaved -= 1;
      });
    const { sessions } = await createWorkspace();
    await korev.api.send(sessions[0].id, task('hello'));
    await waitFor(async () => unsaved > 0);

    await korev.shutdown();

    expect(unsaved).toBe(0);
    slowDisk.mockRestore();
    korev = await openKorev();
  });

  it('waits for agent detection before it shuts down', async () => {
    await korev.shutdown();
    let releaseAgentVersion!: () => void;
    agentVersionGate = new Promise(
      (resolve) => (releaseAgentVersion = resolve),
    );
    korev = await openKorev();

    await waitFor(async () => agentVersionsWaiting > 0);
    const shutdown = korev.shutdown().then(() => 'shut down');
    const stillWaiting = new Promise((resolve) =>
      setTimeout(() => resolve('waiting'), 100),
    );

    expect(await Promise.race([shutdown, stillWaiting])).toBe('waiting');
    releaseAgentVersion();
    await shutdown;
    korev = await openKorev();
  });

  it('keeps a restored workspace whose PR merged before the restore', async () => {
    await korev.api.updateSettings({ archiveOnMerge: true });
    const workspace = await createWorkspace();
    openPr = {
      number: 7,
      url: BRANCH_PR_URL,
      state: 'MERGED',
      mergedAt: '2020-01-01T00:00:00Z',
    };
    await korev.api.prStatuses(workspace.id);
    expect(
      (await workspaceState(workspace.id)).workspace.archivedAt,
    ).not.toBeNull();

    await korev.api.restoreWorkspace(workspace.id);
    await korev.api.prStatuses(workspace.id);

    expect(
      (await workspaceState(workspace.id)).workspace.archivedAt,
    ).toBeNull();
  });

  it('renames a workspace without moving its worktree', async () => {
    const workspace = await createWorkspace();

    await korev.api.renameWorkspace(workspace.id, '  Billing spike  ');

    const renamed = (await workspaceState(workspace.id)).workspace;
    expect(renamed.label).toBe('Billing spike');
    expect([renamed.name, renamed.path]).toEqual([
      workspace.name,
      workspace.path,
    ]);
  });

  it('goes back to the worktree name when the new name is blank', async () => {
    const workspace = await createWorkspace();
    await korev.api.renameWorkspace(workspace.id, 'Billing spike');

    await korev.api.renameWorkspace(workspace.id, ' ');

    expect((await workspaceState(workspace.id)).workspace.label).toBeNull();
  });

  it('keeps a workspace set to keep after merge when its PR merges', async () => {
    await korev.api.updateSettings({ archiveOnMerge: true });
    const workspace = await createWorkspace();
    await korev.api.setKeepAfterMerge(workspace.id, true);
    openPr = {
      number: 7,
      url: BRANCH_PR_URL,
      state: 'MERGED',
      mergedAt: '2020-01-01T00:00:00Z',
    };

    await korev.api.prStatuses(workspace.id);

    expect(
      (await workspaceState(workspace.id)).workspace.archivedAt,
    ).toBeNull();
  });

  function reviewedPr(lastCommentId: string) {
    openPr = {
      number: 7,
      url: BRANCH_PR_URL,
      state: 'OPEN',
      headRefOid: 'abc123',
    };
    const thread = {
      id: 'PRRT_1',
      path: 'README.md',
      line: 1,
      isResolved: false,
      first: {
        nodes: [
          { authorAssociation: 'MEMBER', author: { __typename: 'User' } },
        ],
      },
      last: { nodes: [{ id: lastCommentId, author: { login: 'octo' } }] },
      comments: {
        nodes: [
          {
            id: lastCommentId,
            body: `Please rename (${lastCommentId})`,
            author: { login: 'octo', __typename: 'User' },
          },
        ],
      },
    };
    stacksByUrl[BRANCH_PR_URL] = {
      stackEntry: null,
      stack: null,
      reviewThreads: { nodes: [thread] },
    };
  }

  async function waitUntilIdle(sessionId: string) {
    await waitForTurn(sessionId);
    await waitFor(
      async () =>
        !(await korev.api.getState()).runningSessions.includes(sessionId),
    );
  }

  async function userPrompts(sessionId: string) {
    return (await korev.api.transcript(sessionId)).flatMap((item) =>
      item.kind === 'user' ? [item.text] : [],
    );
  }

  it('asks the agent once about each new review comment when PRs are kept ready', async () => {
    await korev.api.updateSettings({ keepPrsReady: true });
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    reviewedPr('c1');

    await korev.api.prStatuses(workspace.id);
    await waitUntilIdle(session.id);
    await korev.api.prStatuses(workspace.id);
    expect(await userPrompts(session.id)).toEqual([
      expect.stringContaining('Please rename (c1)'),
    ]);

    reviewedPr('c2');
    await korev.api.prStatuses(workspace.id);
    await waitUntilIdle(session.id);
    const prompts = await userPrompts(session.id);
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain('Please rename (c2)');
    expect(prompts[1]).not.toContain('(c1)');
  });

  it.each([
    ['the setting is off', false, false],
    ['the workspace is paused', true, true],
  ])(
    'leaves review comments to you when %s',
    async (_case, keepPrsReady, paused) => {
      await korev.api.updateSettings({ keepPrsReady });
      const workspace = await createWorkspace();
      if (paused) await korev.api.setKeepPrReady(workspace.id, false);
      reviewedPr('c1');

      await korev.api.prStatuses(workspace.id);

      expect(await userPrompts(workspace.sessions[0].id)).toEqual([]);
    },
  );

  it('leaves a PR to Claude PR Steward while it is working on it', async () => {
    await korev.api.updateSettings({ keepPrsReady: true });
    const workspace = await createWorkspace();
    reviewedPr('c1');
    openPr = {
      ...openPr,
      labels: { nodes: [{ name: 'claude-pr-steward-watching' }] },
    };

    await korev.api.prStatuses(workspace.id);

    expect(await userPrompts(workspace.sessions[0].id)).toEqual([]);
  });

  it('asks about review comments on a workspace kept ready while the setting is off', async () => {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    await korev.api.setKeepPrReady(workspace.id, true);
    reviewedPr('c1');

    await korev.api.prStatuses(workspace.id);
    await waitUntilIdle(session.id);

    expect(await userPrompts(session.id)).toEqual([
      expect.stringContaining('Please rename (c1)'),
    ]);
  });

  it('leaves review comments to Claude Ship while its terminal is open', async () => {
    await korev.api.updateSettings({ keepPrsReady: true });
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    const shipRef = `${workspace.id}:tab-ship`;
    await korev.api.openTerminal(
      shipRef,
      workspace.id,
      'shell',
      { cols: 80, rows: 24 },
      'ship',
      '/ship',
    );
    reviewedPr('c1');

    await korev.api.prStatuses(workspace.id);
    expect(await userPrompts(session.id)).toEqual([]);

    await korev.api.closeTerminal(shipRef);
    await korev.api.prStatuses(workspace.id);
    await waitUntilIdle(session.id);
    expect(await userPrompts(session.id)).toEqual([
      expect.stringContaining('Please rename (c1)'),
    ]);
  });

  it('waits for a running turn to end before it asks about review comments', async () => {
    await korev.api.updateSettings({ keepPrsReady: true });
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    await korev.api.send(session.id, task('hold-turn'));
    await waitFor(async () =>
      (await korev.api.getState()).runningSessions.includes(session.id),
    );
    reviewedPr('c1');

    await korev.api.prStatuses(workspace.id);
    expect(await userPrompts(session.id)).toHaveLength(1);

    await korev.api.stop(session.id);
    await waitFor(async () =>
      (await userPrompts(session.id)).some((prompt) =>
        prompt.includes('Please rename (c1)'),
      ),
    );
    await korev.api.stop(session.id);
  });

  function fakePr(
    number: number,
    state: string,
    createdAt: string,
    headRefName = 'main',
  ) {
    const url = `https://github.com/acme/web/pull/${number}`;
    prsByUrl[url] = {
      number,
      url,
      state,
      createdAt,
      headRefName,
      baseRefName: 'main',
      mergedAt: null,
    };
    return url;
  }

  async function trackedUrls(workspaceId: string) {
    return (await workspaceState(workspaceId)).workspace.prs.map(
      (pr) => pr.url,
    );
  }

  it('tracks a PR the agent opened during the turn, not one it only looked at', async () => {
    const workspace = await createWorkspace();
    const opened = fakePr(8, 'OPEN', new Date().toISOString());
    const old = fakePr(3, 'MERGED', '2020-01-01T00:00:00Z');

    await sendAndWait(workspace.sessions[0].id, `open-pr ${opened} ${old}`);

    await waitFor(async () => (await trackedUrls(workspace.id)).length > 0);
    expect(await trackedUrls(workspace.id)).toEqual([opened]);
    await waitFor(
      async () => (await workspaceState(workspace.id)).runtime.prs.length > 0,
    );
    expect(
      (await workspaceState(workspace.id)).runtime.prs.map((pr) => pr.number),
    ).toEqual([8]);
  });

  it("does not track a new PR on another workspace's branch", async () => {
    const worker = await createWorkspace();
    const coordinator = await createWorkspace();
    const opened = fakePr(8, 'OPEN', new Date().toISOString());
    const workers = fakePr(9, 'OPEN', new Date().toISOString(), worker.branch);

    await sendAndWait(
      coordinator.sessions[0].id,
      `open-pr ${workers} ${opened}`,
    );

    await waitFor(async () => (await trackedUrls(coordinator.id)).length > 0);
    expect(await trackedUrls(coordinator.id)).toEqual([opened]);
  });

  it('does not track a new PR whose branch is not in the repository', async () => {
    const workspace = await createWorkspace();
    const opened = fakePr(8, 'OPEN', new Date().toISOString());
    const teammates = fakePr(9, 'OPEN', new Date().toISOString(), 'ana/fix');

    await sendAndWait(
      workspace.sessions[0].id,
      `open-pr ${teammates} ${opened}`,
    );

    await waitFor(async () => (await trackedUrls(workspace.id)).length > 0);
    expect(await trackedUrls(workspace.id)).toEqual([opened]);
  });

  it('stops tracking a PR, and the branch lookup does not add it back', async () => {
    const workspace = await createWorkspace();
    openPr = {
      number: 7,
      url: BRANCH_PR_URL,
      state: 'MERGED',
      headRefName: workspace.branch,
    };
    await korev.api.prStatuses(workspace.id);
    expect(await trackedUrls(workspace.id)).toEqual([BRANCH_PR_URL]);

    await korev.api.untrackPr(workspace.id, BRANCH_PR_URL);
    await korev.api.prStatuses(workspace.id);

    expect(await trackedUrls(workspace.id)).toEqual([]);
    expect((await workspaceState(workspace.id)).runtime.prs).toEqual([]);
  });

  it('archives only once every tracked PR has merged', async () => {
    await korev.api.updateSettings({ archiveOnMerge: true });
    const workspace = await createWorkspace();
    const second = fakePr(8, 'OPEN', new Date().toISOString());
    await sendAndWait(workspace.sessions[0].id, `open-pr ${second}`);
    await waitFor(async () => (await trackedUrls(workspace.id)).length > 0);
    openPr = {
      number: 7,
      url: BRANCH_PR_URL,
      state: 'MERGED',
      mergedAt: '2020-01-01T00:00:00Z',
    };

    await korev.api.prStatuses(workspace.id);
    expect(
      (await workspaceState(workspace.id)).workspace.archivedAt,
    ).toBeNull();

    prsByUrl[second] = { ...prsByUrl[second], state: 'MERGED' };
    await korev.api.prStatuses(workspace.id);
    expect(
      (await workspaceState(workspace.id)).workspace.archivedAt,
    ).not.toBeNull();
  });

  it('merges a PR in the middle of a stack together with the PRs below it', async () => {
    const workspace = await createWorkspace();
    const middle = fakePr(8, 'OPEN', new Date().toISOString());
    stacksByUrl[middle] = {
      stackEntry: { position: 2 },
      stack: {
        entries: {
          nodes: [1, 2, 3].map((position) => ({
            position,
            pullRequest: { number: position + 6, state: 'OPEN' },
          })),
        },
      },
    };
    await sendAndWait(workspace.sessions[0].id, `open-pr ${middle}`);
    await waitFor(async () => (await trackedUrls(workspace.id)).length > 0);
    await korev.api.prStatuses(workspace.id);

    const merged = await korev.api.mergePr(workspace.id, 8);

    expect(merged.ok).toBe(true);
    expect(ghMerges).toEqual([['stack', 'merge', '8', '--yes', '--squash']]);
  });

  async function workspaceWithPrs(...urls: string[]) {
    const workspace = await createWorkspace();
    await sendAndWait(workspace.sessions[0].id, `open-pr ${urls.join(' ')}`);
    await waitFor(
      async () => (await trackedUrls(workspace.id)).length === urls.length,
    );
    await korev.api.prStatuses(workspace.id);
    return workspace;
  }

  it('merges a mission, and archives its workspaces only after the last PR', async () => {
    await korev.api.updateSettings({ archiveOnMerge: true });
    const now = new Date().toISOString();
    await addRepo();
    git(repoPath, 'branch', 'dev/one');
    git(repoPath, 'branch', 'dev/two');
    const first = fakePr(8, 'OPEN', now, 'dev/one');
    const second = fakePr(9, 'OPEN', now, 'dev/two');
    for (const url of [first, second])
      Object.assign(prsByUrl[url], {
        mergeable: 'MERGEABLE',
        headRefOid: git(repoPath, 'rev-parse', 'dev/one'),
      });
    const workspace = await workspaceWithPrs(first, second);
    onGhMerge = ([, , number]) =>
      (prsByUrl[number === '8' ? first : second].state =
        number === '8' ? 'MERGED' : 'CLOSED');
    const state = await korev.api.getState();
    const { ready } = mergePlan(state, missions(state)[0]);

    expect((await korev.api.mergeMission(workspace.id, ready)).ok).toBe(true);
    const merge = async () => (await workspaceState(workspace.id)).workspace;
    await waitFor(async () => Boolean((await merge()).merge?.stoppedAt));

    expect(ghMerges).toHaveLength(2);
    expect(ghMerges[0]).toEqual([
      ...['pr', 'merge', '8', '--squash'],
      ...['--match-head-commit', git(repoPath, 'rev-parse', 'dev/one')],
    ]);
    expect((await merge()).merge?.prs.map((pr) => pr.state)).toEqual([
      'merged',
      'waiting',
    ]);
    expect((await merge()).archivedAt).toBeNull();

    await korev.api.stopMissionMerge(workspace.id);
    await korev.api.prStatuses(workspace.id);
    expect((await merge()).archivedAt).not.toBeNull();
  });

  it('merges the finished work after you stop a mission at its cost limit', async () => {
    await addRepo();
    git(repoPath, 'branch', 'dev/one');
    const url = fakePr(8, 'OPEN', new Date().toISOString(), 'dev/one');
    Object.assign(prsByUrl[url], {
      mergeable: 'MERGEABLE',
      headRefOid: git(repoPath, 'rev-parse', 'dev/one'),
    });
    const { id, sessions } = await workspaceWithPrs(url);
    await withCostLimit(id, 2);
    const other = await korev.api.newSession(id, 'claude');
    await korev.api.send(sessions[0].id, task('hold-turn'));
    await sendAndWait(other.id, 'total-cost-2.5');
    await korev.api.markRead(id);
    const mission = async () => missions(await korev.api.getState())[0];
    expect((await mission()).pause?.stopped).toEqual([sessions[0].id]);

    await korev.api.answerCostLimit(id, 'stop');
    expect((await mission()).status).toBe('ready-to-merge');
    onGhMerge = () => (prsByUrl[url].state = 'MERGED');
    const { ready } = mergePlan(await korev.api.getState(), await mission());
    await korev.api.mergeMission(id, ready);

    await waitFor(async () => (await mission()).status === 'merged');
    expect(ghMerges).toHaveLength(1);
  });

  it('says whether GitHub merged a PR or only accepted the merge', async () => {
    const url = fakePr(8, 'OPEN', new Date().toISOString());
    const workspace = await workspaceWithPrs(url);
    expect(await korev.api.mergePr(workspace.id, 8)).toEqual({
      ok: true,
      value: 'accepted',
    });

    onGhMerge = () => (prsByUrl[url].state = 'MERGED');
    expect(await korev.api.mergePr(workspace.id, 8)).toEqual({
      ok: true,
      value: 'merged',
    });
  });

  async function approval() {
    return (await korev.api.getState()).commandApprovals?.[0];
  }

  async function answerApproval(allow: boolean) {
    await waitFor(async () => Boolean(await approval()));
    const { repoId, commands } = (await approval())!;
    await korev.api.answerCommands(
      repoId,
      commands.map(({ id }) => id),
      allow,
    );
    return commands;
  }

  it('merges nothing when a check before the merge fails', async () => {
    await addRepo();
    git(repoPath, 'branch', 'dev/one');
    const headRefOid = git(repoPath, 'rev-parse', 'dev/one');
    const url = fakePr(8, 'OPEN', new Date().toISOString(), 'dev/one');
    Object.assign(prsByUrl[url], { mergeable: 'MERGEABLE', headRefOid });
    const created = await workspaceWithPrs(url);
    const state = await korev.api.getState();
    const workspace = state.workspaces.find(({ id }) => id === created.id)!;
    const team = autoTeam(state.settings);
    const size = { name: 'size', when: 'before-merge' } as const;
    workspace.teamCopy = { ...team, checks: [{ ...size, run: 'exit 1' }] };

    const refused = korev.api.mergePr(workspace.id, 8);
    await answerApproval(true);
    const single = await refused;
    expect(single.ok || single.message).toContain('this failed: exit 1');
    const { ready } = mergePlan(state, missions(state)[0]);
    expect(await korev.api.mergeMission(workspace.id, ready)).toMatchObject({
      ok: true,
    });
    await waitFor(async () => Boolean(workspace.merge?.stoppedAt));
    expect(workspace.merge?.error).toContain('this failed: exit 1');
    expect(ghMerges).toEqual([]);

    workspace.teamCopy = { ...team, checks: [{ ...size, run: 'true' }] };
    const merged = korev.api.mergePr(workspace.id, 8);
    await answerApproval(true);
    expect((await merged).ok).toBe(true);
    expect(ghMerges).toEqual([
      ['pr', 'merge', '8', '--squash', '--match-head-commit', headRefOid],
    ]);
  });

  async function workspaceWithUnlinkedStack(lowerState: string) {
    await korev.api.updateSettings({ archiveOnMerge: false });
    await addRepo();
    git(repoPath, 'branch', 'dev/lower');
    git(repoPath, 'branch', 'dev/upper');
    const now = new Date().toISOString();
    const lower = fakePr(7, lowerState, now, 'dev/lower');
    const upper = fakePr(8, 'OPEN', now, 'dev/upper');
    prsByUrl[upper].baseRefName = 'dev/lower';
    prsByUrl[upper].mergeable = 'MERGEABLE';
    return workspaceWithPrs(lower, upper);
  }

  it('does not merge a PR into the branch of another open PR', async () => {
    const workspace = await workspaceWithUnlinkedStack('OPEN');

    expect(await korev.api.mergePr(workspace.id, 8)).toEqual({
      ok: false,
      message: '#8 is built on #7. Merge #7 first.',
    });
    expect(ghMerges).toEqual([]);
  });

  it('does not merge when GitHub does not say what the PR is built on', async () => {
    const workspace = await workspaceWithUnlinkedStack('OPEN');
    ghFailure = { exitCode: 1, stdout: '', stderr: 'rate limit' };

    expect(await korev.api.mergePr(workspace.id, 8)).toEqual({
      ok: false,
      message: expect.stringContaining('could not read the pull request of'),
    });
    expect(ghMerges).toEqual([]);
  });

  it('leaves a PR alone when its base branch had already merged before', async () => {
    const workspace = await workspaceWithUnlinkedStack('MERGED');
    prsByUrl['https://github.com/acme/web/pull/7'].mergedAt =
      '2020-01-01T00:00:00Z';

    expect(await korev.api.mergePr(workspace.id, 8)).toEqual({
      ok: false,
      message: expect.stringContaining('had already merged dev/lower'),
    });
    expect([...ghEdits, ...ghMerges]).toEqual([]);
  });

  it('does not merge commits away that are only on this Mac', async () => {
    const workspace = await workspaceWithUnlinkedStack('CLOSED');
    const url = 'https://github.com/acme/web/pull/8';
    const rewrittenByGithub = git(repoPath, 'rev-parse', 'HEAD');
    git(repoPath, 'checkout', '-q', 'dev/upper');
    git(repoPath, 'commit', '-q', '--allow-empty', '-m', 'only here');
    git(repoPath, 'checkout', '-q', '-');
    Object.assign(prsByUrl[url], {
      baseRefName: 'main',
      headRefOid: 'f'.repeat(40),
    });
    await korev.api.prStatuses(workspace.id);
    const state = await korev.api.getState();
    const { ready } = mergePlan(state, missions(state)[0]);
    await korev.api.mergeMission(workspace.id, ready);
    const merge = async () => (await workspaceState(workspace.id)).workspace;
    await waitFor(async () => Boolean((await merge()).merge?.stoppedAt));

    expect((await merge()).merge?.error).toContain('does not have the last');
    expect(ghMerges).toEqual([]);

    const remoteBranch = 'refs/remotes/origin/dev/upper';
    git(repoPath, 'update-ref', remoteBranch, 'dev/upper');
    git(repoPath, 'update-ref', remoteBranch, rewrittenByGithub);
    await korev.api.mergeMission(workspace.id, ready);
    await waitFor(async () => ghMerges.length === 1);
    expect(await korev.api.removeRepo(workspace.repoId)).toMatchObject({
      ok: false,
    });
    expect((await korev.api.getState()).repos).toHaveLength(1);
  });

  it('points a PR at the main branch when the PR below it has merged', async () => {
    const workspace = await workspaceWithUnlinkedStack('MERGED');

    expect((await korev.api.mergePr(workspace.id, 8)).ok).toBe(true);

    expect(ghEdits).toEqual([['pr', 'edit', '8', '--base', 'main']]);
    expect(ghMerges).toEqual([['pr', 'merge', '8', '--squash']]);
  });

  it('asks for a target branch before it merges into a branch it does not know', async () => {
    const url = fakePr(8, 'OPEN', new Date().toISOString());
    prsByUrl[url].baseRefName = 'develop';
    const workspace = await workspaceWithPrs(url);
    openPr = { number: 5, state: 'OPEN', headRefName: 'develop' };

    expect(await korev.api.mergePr(workspace.id, 8)).toEqual({
      ok: false,
      message:
        '#8 goes into develop, the branch of #5, and not into main. If that is right, make develop the target branch of this workspace.',
    });

    await korev.api.setBaseBranch(workspace.id, 'develop');
    expect((await korev.api.mergePr(workspace.id, 8)).ok).toBe(true);
    expect(ghMerges).toEqual([['pr', 'merge', '8', '--squash']]);
  });

  async function workspaceWithStrayPr(strayPath: string, state = 'MERGED') {
    await korev.api.updateSettings({ archiveOnMerge: false });
    const workspace = await createWorkspace();
    git(repoPath, 'worktree', 'add', '-q', '-b', 'dev/extra', strayPath);
    const url = fakePr(8, state, new Date().toISOString());
    prsByUrl[url] = { ...prsByUrl[url], headRefName: 'dev/extra' };
    await sendAndWait(workspace.sessions[0].id, `open-pr ${url}`);
    await waitFor(async () => (await trackedUrls(workspace.id)).length > 0);
    await korev.api.prStatuses(workspace.id);
    return workspace;
  }

  it('removes the worktree an agent made for a tracked PR on archive and leaves others alone', async () => {
    const stray = path.join(home, 'stray');
    const unrelated = path.join(home, 'unrelated');
    const workspace = await workspaceWithStrayPr(stray);
    git(repoPath, 'worktree', 'add', '-q', '-b', 'dev/other', unrelated);

    const archived = await korev.api.archiveWorkspace(workspace.id);

    expect(archived.ok).toBe(true);
    expect(existsSync(stray)).toBe(false);
    expect(existsSync(unrelated)).toBe(true);
  });

  async function workspaceWithCommit() {
    await korev.api.updateSettings({
      archiveOnMerge: false,
      deleteBranchOnArchive: true,
    });
    const workspace = await createWorkspace();
    await commitIn(workspace, 'feature.txt');
    return workspace;
  }

  async function commitIn(workspace: Workspace, file: string) {
    await writeFile(path.join(workspace.path, file), 'done\n');
    git(workspace.path, 'add', file);
    git(workspace.path, 'commit', '-q', '-m', file);
  }

  async function squashMergePr(
    workspace: Workspace,
    headRefOid = git(workspace.path, 'rev-parse', 'HEAD'),
  ) {
    const url = fakePr(8, 'MERGED', new Date().toISOString(), workspace.branch);
    prsByUrl[url] = { ...prsByUrl[url], headRefOid };
    await sendAndWait(workspace.sessions[0].id, `open-pr ${url}`);
    await waitFor(async () => (await trackedUrls(workspace.id)).length > 0);
    await korev.api.prStatuses(workspace.id);
  }

  const branchOf = (workspace: Workspace) =>
    git(repoPath, 'branch', '--list', workspace.branch);

  it('keeps a branch whose work is not merged on archive and says so', async () => {
    const workspace = await workspaceWithCommit();

    await korev.api.archiveWorkspace(workspace.id);

    expect(branchOf(workspace)).toContain(workspace.branch);
    expect(emit).toHaveBeenCalledWith(
      'toast',
      expect.objectContaining({
        title: expect.stringContaining(workspace.branch),
      }),
    );
  });

  it('deletes the branch of a squash-merged pull request on archive', async () => {
    const workspace = await workspaceWithCommit();
    await squashMergePr(workspace);

    await korev.api.archiveWorkspace(workspace.id);

    expect(branchOf(workspace)).toBe('');
  });

  it('deletes a branch whose merged pull request got its last commit on GitHub', async () => {
    const workspace = await workspaceWithCommit();
    const remote = path.join(home, 'github.git');
    git(repoPath, 'init', '-q', '--bare', remote);
    git(repoPath, 'remote', 'add', 'origin', remote);
    const other = path.join(home, 'other-clone');
    git(repoPath, 'clone', '-q', workspace.path, other);
    await writeFile(path.join(other, 'update.txt'), 'from GitHub\n');
    git(other, 'add', '.');
    git(other, 'commit', '-q', '-m', 'Update branch');
    git(other, 'push', '-q', remote, 'HEAD:refs/pull/8/head');
    await squashMergePr(workspace, git(other, 'rev-parse', 'HEAD'));

    await korev.api.archiveWorkspace(workspace.id);

    expect(branchOf(workspace)).toBe('');
  });

  it('keeps a branch with a commit that its merged pull request does not have', async () => {
    const workspace = await workspaceWithCommit();
    await squashMergePr(workspace);
    await commitIn(workspace, 'after-the-merge.txt');

    await korev.api.archiveWorkspace(workspace.id);

    expect(branchOf(workspace)).toContain(workspace.branch);
  });

  it('keeps the branch of a workspace with uncommitted changes, so restoring it works', async () => {
    await korev.api.updateSettings({ deleteBranchOnArchive: true });
    const workspace = await createWorkspace();
    await writeFile(path.join(workspace.path, 'draft.txt'), 'wip\n');

    await korev.api.archiveWorkspace(workspace.id);
    const restored = await korev.api.restoreWorkspace(workspace.id);

    expect(restored.ok).toBe(true);
    expect(existsSync(path.join(workspace.path, 'draft.txt'))).toBe(true);
  });

  it('keeps a stray worktree with uncommitted work and says so', async () => {
    const stray = path.join(home, 'stray');
    const workspace = await workspaceWithStrayPr(stray);
    await writeFile(path.join(stray, 'wip.txt'), 'unsaved\n');

    await korev.api.archiveWorkspace(workspace.id);

    expect(existsSync(path.join(stray, 'wip.txt'))).toBe(true);
    expect(emit).toHaveBeenCalledWith(
      'toast',
      expect.objectContaining({ title: expect.stringContaining(stray) }),
    );
  });

  it('refuses to archive while a worktree inside it has uncommitted work', async () => {
    const workspace = await createWorkspace();
    const nested = path.join(workspace.path, '.claude', 'worktrees', 'side');
    git(repoPath, 'worktree', 'add', '-q', '-b', 'dev/side', nested);
    await writeFile(path.join(nested, 'wip.txt'), 'unsaved\n');

    const archived = await korev.api.archiveWorkspace(workspace.id);

    expect(archived.ok).toBe(false);
    expect(existsSync(path.join(nested, 'wip.txt'))).toBe(true);
    expect((await workspaceState(workspace.id)).runtime.status).toBe('idle');
  });

  it('shows the workspace as archiving until its worktree is gone', async () => {
    const workspace = await createWorkspace();
    const emitted: { status: string; worktreeExists: boolean }[] = [];
    emit.mockImplementation((event, payload) => {
      if (event !== 'state') return;
      emitted.push({
        status: (payload as AppState).runtime[workspace.id].status,
        worktreeExists: existsSync(workspace.path),
      });
    });

    await korev.api.archiveWorkspace(workspace.id);

    expect(emitted[0]).toEqual({ status: 'archiving', worktreeExists: true });
    expect(emitted.at(-1)).toEqual({ status: 'idle', worktreeExists: false });
  });

  it('opens the worktree an agent made for a PR as its own workspace, forking the chat', async () => {
    const stray = path.join(home, 'stray');
    const origin = await workspaceWithStrayPr(stray, 'OPEN');
    const originChat = await korev.api.transcript(origin.sessions[0].id);

    const opened = await korev.api.openPrAsWorkspace(origin.id, 8);

    if (!opened.ok) throw new Error(opened.message);
    const { workspace, runtime } = await waitUntilCreated(opened.value.id);
    expect(runtime.prs.map((pr) => pr.number)).toEqual([8]);
    expect(workspace.path).toBe(realpathSync(stray));
    expect(workspace.branch).toBe('dev/extra');
    expect(workspace.prs.map((pr) => pr.url)).toEqual([
      'https://github.com/acme/web/pull/8',
    ]);
    expect((await workspaceState(origin.id)).workspace.prs).toEqual([]);
    const [chat] = workspace.sessions;
    expect(chat.id).not.toBe(origin.sessions[0].id);
    expect(await korev.api.transcript(chat.id)).toEqual(originChat);

    await sendAndWait(chat.id, 'Keep going');
    const argsFile = path.join(stray, '.context', 'claude-args');
    expect(await readFile(argsFile, 'utf8')).toContain(
      '--resume fake-session --fork-session',
    );
    await sendAndWait(chat.id, 'And again');
    expect(await readFile(argsFile, 'utf8')).not.toContain('--fork-session');
  });

  it('runs an agent turn, shows its changes and reverts them from a checkpoint', async () => {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;

    await sendAndWait(session.id, 'Add a note');

    const transcript = await korev.api.transcript(session.id);
    expect(transcript.map((item) => item.kind)).toEqual([
      'user',
      'assistant',
      'tool',
      'result',
    ]);
    expect(transcript[1]).toMatchObject({ at: expect.any(String) });
    expect(transcript[3]).toMatchObject({
      kind: 'result',
      at: expect.any(String),
      turn: {
        files: [
          { path: 'agent-note.txt', status: 'A', additions: 1, deletions: 0 },
        ],
      },
    });
    expect(await korev.api.changes(workspace.id)).toEqual([
      { path: 'agent-note.txt', status: 'A', additions: 1, deletions: 0 },
    ]);
    const state = await korev.api.getState();
    expect(state.workspaces[0].sessions[0]).toMatchObject({
      title: 'Add a note',
      agentSessionId: 'fake-session',
    });

    const reverted = await korev.api.revert(session.id, transcript[0].id);

    expect(reverted).toEqual({ ok: true, value: 'Add a note' });
    expect(existsSync(path.join(workspace.path, 'agent-note.txt'))).toBe(false);
    expect(await korev.api.transcript(session.id)).toEqual([]);
  });

  it('lets a workspace agent run korev only while its turn lasts', async () => {
    const workspace = await createWorkspace();

    await sendAndWait(workspace.sessions[0].id, 'ask-korev-for-help');

    const contextDir = path.join(workspace.path, '.context');
    expect(await readFile(path.join(contextDir, 'korev-help'), 'utf8')).toMatch(
      'korev worker start',
    );
    const agentUrl = await readFile(path.join(contextDir, 'agent-url'), 'utf8');
    const afterTurn = await fetch(agentUrl.trim(), { method: 'POST' });
    expect(afterTurn.status).toBe(401);
  });

  async function contextFileOnceWritten(workspace: Workspace, name: string) {
    const file = path.join(workspace.path, '.context', name);
    await waitFor(async () => existsSync(file));
    await waitFor(
      async () => (await korev.api.getState()).runningSessions.length === 0,
    );
    return readFile(file, 'utf8');
  }

  it('starts a worker for a ready task and wakes the coordinator with its report', async () => {
    const coordinator = await createWorkspace(task('orchestrate-demo'));

    const woken = await contextFileOnceWritten(
      coordinator,
      'coordinator-woken',
    );

    expect(woken).toContain('notes written');
    expect(woken).toContain('Now ready: t2');
    expect(
      await readFile(
        path.join(coordinator.path, '.context', 't2-start'),
        'utf8',
      ),
    ).toContain('t2 waits for t1');
    const state = await korev.api.getState();
    const [run] = state.runs;
    expect(run.tasks.map((entry) => entry.status)).toEqual([
      'completed',
      'pending',
    ]);
    const worker = state.workspaces.find(
      (ws) => ws.id === run.tasks[0].workspaceId,
    );
    expect(worker?.groupId).toBe(
      state.workspaces.find((ws) => ws.id === coordinator.id)?.groupId,
    );
    expect(worker?.groupId).not.toBeNull();
  });

  it('completes the task of a mission with a team only after its checks pass', async () => {
    const repo = await addRepo();
    await korev.api.saveRepoSettings(
      repo.id,
      {
        checks: [
          {
            name: 'note',
            run: 'grep -q fixed agent-note.txt || { echo "the note is a draft"; exit 1; }',
            when: 'each-task',
          },
        ],
      },
      'app',
    );
    const created = await korev.api.createWorkspaces(
      [repo.id],
      task('orchestrate-checked'),
    );
    if (!created.ok) throw new Error(created.message);
    const [coordinator] = created.value;
    const { settings, workspaces } = await korev.api.getState();
    workspaces.find((ws) => ws.id === coordinator.id)!.teamCopy = {
      ...soloTeam(settings),
      addAgents: 'freely',
    };

    const woken = await contextFileOnceWritten(
      coordinator,
      'coordinator-woken',
    );

    expect(woken).toContain('Now ready: t2');
    const state = await korev.api.getState();
    const [first] = state.runs[0].tasks;
    expect(first).toMatchObject({
      status: 'completed',
      result: { summary: 'note written' },
    });
    const worker = await korev.api.transcript(first.sessionId!);
    expect(JSON.stringify(worker)).toContain('the note is a draft');
    const { checkRuns } = (await workspaceState(first.workspaceId!)).workspace;
    expect(checkRuns).toMatchObject([{ name: 'note', state: 'passed' }]);
    const lead = await korev.api.transcript(coordinator.sessions[0].id);
    expect(
      lead.filter(
        (item) => item.kind === 'user' && item.text.includes('worker_done'),
      ),
    ).toHaveLength(1);
  });

  it('tells the coordinator when a worker ends its turn without reporting', async () => {
    const coordinator = await createWorkspace(task('orchestrate-quiet'));

    const idle = await contextFileOnceWritten(coordinator, 'coordinator-idle');

    expect(idle).toContain('without running korev done');
    expect(idle).toContain('I added agent-note.txt.');
    const [run] = (await korev.api.getState()).runs;
    expect(run.tasks[0].status).toBe('dispatched');
  });

  it('pauses a mission, also through a restart, and continues where it stopped', async () => {
    const lead = await createWorkspace(task('orchestrate-held'));
    const running = async () => (await korev.api.getState()).runningSessions;
    const firstTask = async () => (await korev.api.getState()).runs[0].tasks[0];
    const chat = (await firstTask()).sessionId!;
    const said = async () =>
      (await korev.api.transcript(chat)).flatMap((item) =>
        item.kind === 'user' ? [{ text: item.text, queued: item.queued }] : [],
      );
    await waitFor(async () =>
      (await korev.api.transcript(chat)).some(({ kind }) => kind === 'tool'),
    );

    expect((await korev.api.pauseMission(lead.id)).ok).toBe(true);
    await waitFor(async () => !(await running()).length);
    await korev.api.send(chat, task('Use tabs'));

    expect((await said()).at(-1)).toEqual({ text: 'Use tabs', queued: true });
    expect(await running()).toEqual([]);
    expect(missions(await korev.api.getState())[0]).toMatchObject({
      status: 'paused',
      needs: [],
      tasks: [{ status: 'paused' }, { status: 'waiting' }],
    });

    await korev.shutdown();
    korev = await openKorev();
    expect((await firstTask()).status).toBe('dispatched');
    expect(await running()).toEqual([]);

    expect((await korev.api.resumeMission(lead.id)).ok).toBe(true);

    expect(await contextFileOnceWritten(lead, 'coordinator-idle')).toContain(
      'without running korev done',
    );
    const [, tabs, resumed] = await said();
    expect(tabs).toEqual({ text: 'Use tabs', queued: false });
    expect(resumed.text).toContain('Continue where you left off');
    expect((await firstTask()).status).toBe('dispatched');
  });

  async function withCostLimit(workspaceId: string, cost: number) {
    const { settings, workspaces } = await korev.api.getState();
    const team = soloTeam(settings);
    workspaces.find(({ id }) => id === workspaceId)!.teamCopy = {
      ...team,
      limits: { ...team.limits, cost },
    };
  }

  it('asks at the cost limit, and only when a new turn wants to start', async () => {
    const { id, sessions } = await createWorkspace();
    await withCostLimit(id, 2);
    windowFocused = false;
    const chat = sessions[0].id;
    const mission = async () => missions(await korev.api.getState())[0];
    const lastMessage = async () =>
      (await korev.api.transcript(chat)).findLast(
        (item) => item.kind === 'user',
      );

    await sendAndWait(chat, 'total-cost-2.5');
    expect(await mission()).toMatchObject({ pause: null, costLimit: 2 });

    await korev.api.markRead(id);
    await korev.api.send(chat, task('total-cost-3'));
    await korev.api.send(chat, task('total-cost-3'));
    expect(await lastMessage()).toMatchObject({ queued: true });
    expect(await mission()).toMatchObject({
      status: 'needs-you',
      needs: [
        { kind: 'cost-limit', text: expect.stringContaining('$2 limit') },
      ],
    });
    expect(
      notify.mock.calls.filter(([{ title }]) => title.includes('cost limit')),
    ).toHaveLength(1);

    expect((await korev.api.answerCostLimit('', 'stop')).ok).toBe(false);
    await korev.api.answerCostLimit(id, 'stop');
    expect(await mission()).toMatchObject({ status: 'paused', needs: [] });
    await korev.api.resumeMission(id);
    expect(await mission()).toMatchObject({ status: 'needs-you' });

    await Promise.all([
      korev.api.answerCostLimit(id, 'add'),
      korev.api.answerCostLimit(id, 'add'),
    ]);
    await waitFor(async () => (await lastMessage())?.queued === false);
    expect(await mission()).toMatchObject({ pause: null, costLimit: 7.5 });
  });

  it('stops the other agents when one turn reaches the cost limit', async () => {
    const { id, sessions } = await createWorkspace();
    await withCostLimit(id, 2);
    await korev.api.send(sessions[0].id, task('hold-turn'));
    const other = await korev.api.newSession(id, 'claude');
    await sendAndWait(other.id, 'total-cost-2.5');

    expect((await workspaceState(id)).workspace.pause).toMatchObject({
      by: 'cost-limit',
      stopped: [sessions[0].id],
    });
    await korev.api.answerCostLimit(id, 'stop');
    await korev.api.resumeMission(id);
    expect((await workspaceState(id)).workspace.pause).toMatchObject({
      by: 'cost-limit',
      stopped: [sessions[0].id],
    });

    await korev.api.answerCostLimit(id, 'no-limit');
    expect(missions(await korev.api.getState())[0]).toMatchObject({
      pause: null,
      costLimit: null,
    });
  });

  it('gives an agent the message that it did not get before the pause', async () => {
    const workspace = await createWorkspace(task('Add a note'));
    const [session] = workspace.sessions;
    await korev.api.send(session.id, task('write-v2'));

    await korev.api.pauseMission(workspace.id);
    await korev.api.resumeMission(workspace.id);

    const note = path.join(workspace.path, 'agent-note.txt');
    await waitFor(async () => (await readFile(note, 'utf8')) === 'v2\n');
  });

  it('keeps the question of a chat open during a pause, and leaves out a chat you took back', async () => {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    await korev.api.send(session.id, task('ask-two-questions'));
    const waiting = async () => (await korev.api.getState()).waitingSessions;
    await waitFor(async () => (await waiting()).includes(session.id));

    await korev.api.pauseMission(workspace.id);

    expect((await workspaceState(workspace.id)).workspace.pause).toMatchObject({
      by: 'you',
      stopped: [],
    });
    expect((await korev.api.send(session.id, task('SQLite'))).ok).toBe(false);
    expect(await waiting()).toEqual([session.id]);

    await korev.shutdown();
    korev = await openKorev();
    expect(
      (await workspaceState(workspace.id)).workspace.pause?.stopped,
    ).toEqual([session.id]);
    await korev.api.revert(
      session.id,
      (await korev.api.transcript(session.id))[0].id,
    );
    expect(
      (await workspaceState(workspace.id)).workspace.pause?.stopped,
    ).toEqual([]);
  });

  it('runs one change check at a time for a workspace', async () => {
    const workspace = await createWorkspace();
    await writeFile(path.join(workspace.path, 'note.txt'), 'hi\n');
    mergeBasesStarted = 0;
    await korev.api.changes(workspace.id);
    const mergeBasesPerCheck = mergeBasesStarted;
    mergeBasesStarted = 0;
    let releaseMergeBase!: () => void;
    mergeBaseGate = new Promise((resolve) => (releaseMergeBase = resolve));

    const checks = [1, 2, 3].map(() => korev.api.changes(workspace.id));
    await waitFor(async () => mergeBasesStarted > 0);
    releaseMergeBase();

    for (const files of await Promise.all(checks))
      expect(files.map((file) => file.path)).toEqual(['note.txt']);
    expect(mergeBasesStarted).toBe(mergeBasesPerCheck);
  });

  it('shows the user message before the checkpoint is taken', async () => {
    const workspace = await createWorkspace();
    let releaseGitAdd!: () => void;
    gitAddGate = new Promise((resolve) => (releaseGitAdd = resolve));
    const userMessageShown = () =>
      emit.mock.calls.some(
        ([event, payload]) =>
          event === 'chat' &&
          (payload as { item: { kind: string } }).item.kind === 'user',
      );

    const sent = sendAndWait(workspace.sessions[0].id, 'Add a note');
    await waitFor(async () => userMessageShown());
    releaseGitAdd();
    await sent;
  });

  it('plays a sound when a turn finishes in a workspace you are not looking at', async () => {
    const workspace = await createWorkspace();

    await sendAndWait(workspace.sessions[0].id, 'Add a note');

    expect(playSound).toHaveBeenCalledExactlyOnceWith('');
  });

  it('plays the chosen sound file when a turn finishes', async () => {
    chosenSoundFile = '/Users/dev/Music/ding.mp3';
    await korev.api.chooseNotificationSound();
    playSound.mockClear();
    const workspace = await createWorkspace();

    await sendAndWait(workspace.sessions[0].id, 'Add a note');

    expect(playSound).toHaveBeenCalledExactlyOnceWith(chosenSoundFile);
  });

  it('previews a chosen sound file and keeps the sound when the picker is cancelled', async () => {
    chosenSoundFile = '/Users/dev/Music/ding.mp3';
    await korev.api.chooseNotificationSound();
    chosenSoundFile = null;
    await korev.api.chooseNotificationSound();

    expect(playSound).toHaveBeenCalledExactlyOnceWith(
      '/Users/dev/Music/ding.mp3',
    );
    expect(korev.settings().notificationSoundFile).toBe(
      '/Users/dev/Music/ding.mp3',
    );
  });

  it('notifies that the agent finished, naming the workspace, when Korev is not in focus', async () => {
    const workspace = await createWorkspace();
    windowFocused = false;

    await sendAndWait(workspace.sessions[0].id, 'Add a note');

    expect(notify).toHaveBeenCalledWith({
      title: 'Agent finished',
      body: workspace.name,
      workspaceId: workspace.id,
      sessionId: workspace.sessions[0].id,
    });
  });

  it('keeps the Mac awake only while a turn is running', async () => {
    const workspace = await createWorkspace();

    await sendAndWait(workspace.sessions[0].id, 'Add a note');

    expect(keepAwake).toHaveBeenCalledWith(true);
    expect(keepAwake).toHaveBeenLastCalledWith(false);
  });

  it('stays quiet when a turn finishes in any workspace you are looking at', async () => {
    const workspace = await createWorkspace();
    await korev.api.focusWorkspaces(['other-workspace', workspace.id]);

    await sendAndWait(workspace.sessions[0].id, 'Add a note');

    expect(playSound).not.toHaveBeenCalled();
  });

  it('clears the unread mark of a workspace opened on the phone', async () => {
    const workspace = await createWorkspace();
    await sendAndWait(workspace.sessions[0].id, 'Add a note');
    const unread = async () =>
      (await korev.api.getState()).runtime[workspace.id].unread;
    expect(await unread()).toBe(true);

    await korev.api.markRead(workspace.id);

    expect(await unread()).toBe(false);
  });

  it('archives a question and opens it again', async () => {
    const { id } = await korev.api.createAskChat([]);
    const archivedAt = async () =>
      (await korev.api.getState()).askChats.find((ask) => ask.id === id)
        ?.archivedAt;

    await korev.api.archiveAskChat(id);
    expect(await archivedAt()).toEqual(expect.any(String));

    await korev.api.restoreAskChat(id);
    expect(await archivedAt()).toBeUndefined();
  });

  it('keeps the turn in a chat that is read while its first message is sent', async () => {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;

    await Promise.all([
      sendAndWait(session.id, 'Add a note'),
      korev.api.transcript(session.id),
    ]);

    expect(
      (await korev.api.transcript(session.id)).map((item) => item.kind),
    ).toEqual(['user', 'assistant', 'tool', 'result']);
  });

  it('switches a chat to another agent and starts a fresh agent session', async () => {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    await sendAndWait(session.id, 'Add a note');

    await korev.api.updateSession(session.id, {
      agent: 'codex',
      model: 'gpt-6.1-sol',
    });

    const state = await korev.api.getState();
    expect(state.workspaces[0].sessions[0]).toMatchObject({
      agent: 'codex',
      model: 'gpt-6.1-sol',
      effort: DEFAULT_EFFORT.codex,
      agentSessionId: null,
    });
  });

  it('runs Codex at the default effort when the model does not offer the chosen one', async () => {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    await waitFor(async () =>
      (await korev.api.getState()).agents.some(
        (entry) => entry.agent === 'codex' && entry.models.length,
      ),
    );

    await korev.api.send(session.id, {
      ...task('Add a note'),
      agent: 'codex',
      model: 'gpt-fake',
      effort: 'ultra',
    });

    const { workspace: after } = await workspaceState(workspace.id);
    expect(after.sessions[0].effort).toBe(DEFAULT_EFFORT.codex);
  });

  it('starts reviews on the review model when one is set', async () => {
    await korev.api.updateSettings({
      reviewModel: {
        agent: 'claude',
        model: 'claude-haiku-4-5',
        effort: 'low',
      },
    });
    const workspace = await createWorkspace();

    const review = await korev.api.startReview(workspace.id);

    if (!review.ok) throw new Error(review.message);
    const state = await korev.api.getState();
    expect(
      state.workspaces[0].sessions.find((entry) => entry.id === review.value),
    ).toMatchObject({ model: 'claude-haiku-4-5', effort: 'low' });
  });

  it('marks the prompts Korev writes, not the ones the user types', async () => {
    const workspace = await createWorkspace(task('typed by me'));

    const review = await korev.api.startReview(workspace.id);

    if (!review.ok) throw new Error(review.message);
    const [typed] = await korev.api.transcript(workspace.sessions[0].id);
    const [written] = await korev.api.transcript(review.value);
    expect(typed).toMatchObject({ kind: 'user', text: 'typed by me' });
    expect(typed).not.toHaveProperty('fromKorev');
    expect(written).toMatchObject({ kind: 'user', fromKorev: true });
  });

  it('starts explanations on the explain model, not the review model', async () => {
    await korev.api.updateSettings({
      reviewModel: {
        agent: 'claude',
        model: 'claude-haiku-4-5',
        effort: 'low',
      },
      explainModel: {
        agent: 'claude',
        model: 'claude-sonnet-5-5',
        effort: 'medium',
      },
    });
    const workspace = await createWorkspace();
    await writeFile(path.join(workspace.path, 'NOTES.md'), 'draft\n');

    const started = await korev.api.startExplainer({
      kind: 'workspace',
      workspaceId: workspace.id,
    });

    if (!started.ok) throw new Error(started.message);
    const state = await korev.api.getState();
    expect(
      state.workspaces[0].sessions.find(
        (entry) => entry.id === started.value.sessionId,
      ),
    ).toMatchObject({ model: 'claude-sonnet-5-5', effort: 'medium' });
  });

  it('renames the placeholder branch after the first message', async () => {
    await korev.api.updateSettings({ autoRenameBranches: true });
    const workspace = await createWorkspace();

    await sendAndWait(workspace.sessions[0].id, 'Add a note');
    await waitFor(
      async () =>
        (await korev.api.getState()).workspaces[0].branch ===
        'dev/add-agent-note',
    );

    expect(git(workspace.path, 'branch', '--show-current')).toBe(
      'dev/add-agent-note',
    );
  });

  it('titles a workspace chat tab from its first message', async () => {
    await korev.api.updateSettings({ autoRenameBranches: true });
    const workspace = await createWorkspace();

    await sendAndWait(workspace.sessions[0].id, 'Add a note');

    await waitFor(
      async () =>
        (await korev.api.getState()).workspaces[0].sessions[0].title ===
        'Finding the README',
    );
  });

  it('finds a chat by a PR number in its history, also after a restart', async () => {
    const workspace = await createWorkspace();
    await sendAndWait(
      workspace.sessions[0].id,
      'Fix the build of https://github.com/acme/web/pull/292',
    );
    const found = [
      {
        sessionId: workspace.sessions[0].id,
        owner: { kind: 'workspace', id: workspace.id },
        title: expect.any(String),
        snippet: expect.stringContaining('acme/web/pull/292'),
      },
    ];

    expect(await korev.api.searchChats('#292')).toEqual(found);
    await korev.shutdown();
    korev = await openKorev();

    expect(await korev.api.searchChats('WEB/PULL/292')).toEqual(found);
    expect(await korev.api.searchChats('292')).toEqual(found);
    expect(await korev.api.searchChats('#29')).toEqual([]);
    expect(await korev.api.searchChats('29')).toEqual([]);
  });

  it('returns before the worktree exists, then names it from the task and sends the task', async () => {
    await korev.api.updateSettings({ autoRenameBranches: true });
    const repo = await addRepo();

    const created = await korev.api.createWorkspaces(
      [repo.id],
      task('Add a note'),
    );

    if (!created.ok) throw new Error(created.message);
    const pending = await workspaceState(created.value[0].id);
    expect(pending.runtime).toMatchObject({
      status: 'creating',
      pendingPrompt: 'Add a note',
    });
    const { workspace, runtime } = await waitUntilCreated(created.value[0].id);
    expect(runtime.pendingPrompt).toBeNull();
    expect(workspace).toMatchObject({
      name: 'add-agent-note',
      branch: 'dev/add-agent-note',
    });
    expect(path.basename(workspace.path)).toBe('add-agent-note');
    expect(git(workspace.path, 'branch', '--show-current')).toBe(
      'dev/add-agent-note',
    );
    await waitForTurn(workspace.sessions[0].id);
  });

  it('names the workspace from the first words of the task when AI naming is off', async () => {
    const workspace = await createWorkspace(
      task('Fix the login redirect loop on Safari please'),
    );

    expect(workspace.name).toBe('fix-the-login-redirect-loop');
    expect(workspace.branch).toBe('dev/fix-the-login-redirect-loop');
  });

  it('skips names whose branch already exists', async () => {
    const repo = await addRepo();
    git(repoPath, 'branch', 'dev/workspace');

    const created = await korev.api.createWorkspaces([repo.id], null);

    if (!created.ok) throw new Error(created.message);
    const { workspace } = await waitUntilCreated(created.value[0].id);
    expect(workspace).toMatchObject({
      name: 'workspace-2',
      branch: 'dev/workspace-2',
    });
  });

  it('reports a worktree that cannot be created', async () => {
    const repo = await addRepo();
    const settings = (await korev.api.getState()).settings;
    await mkdir(path.join(settings.workspacesRoot, 'acme', 'workspace', 'x'), {
      recursive: true,
    });

    const created = await korev.api.createWorkspaces([repo.id], null);

    if (!created.ok) throw new Error(created.message);
    const { runtime } = await waitUntilCreated(created.value[0].id);
    expect(runtime.status).toBe('failed');
    expect(runtime.message).toMatch(/Could not create the worktree/);
  });

  it('creates a failed workspace again in place and sends its task on retry', async () => {
    const repo = await addRepo();
    const settings = (await korev.api.getState()).settings;
    const blocker = path.join(settings.workspacesRoot, 'acme', 'retry-me');
    await mkdir(path.join(blocker, 'x'), { recursive: true });
    const created = await korev.api.createWorkspaces(
      [repo.id],
      task('retry me'),
    );
    if (!created.ok) throw new Error(created.message);
    const id = created.value[0].id;
    expect((await waitUntilCreated(id)).runtime.status).toBe('failed');
    await rm(blocker, { recursive: true });

    expect(await korev.api.retryWorkspace(id)).toEqual({
      ok: true,
      value: undefined,
    });

    const { workspace, runtime } = await waitUntilCreated(id);
    expect(runtime.status).not.toBe('failed');
    expect(workspace.archivedAt).toBeNull();
    await waitForTurn(workspace.sessions[0].id);
    const [prompt] = (
      await korev.api.transcript(workspace.sessions[0].id)
    ).filter((item) => item.kind === 'user');
    expect(prompt.kind === 'user' && prompt.text).toBe('retry me');
  });

  it('keeps a workspace whose post-checkout hook fails, warns with the end of its output, runs setup and sends the task', async () => {
    const hook = path.join(repoPath, '.git', 'hooks', 'post-checkout');
    await writeFile(
      hook,
      '#!/bin/sh\nfor i in $(seq 200); do echo "installing $i"; done\necho "hook broke"\nexit 1\n',
      { mode: 0o755 },
    );
    const repo = await addRepo();
    await korev.api.saveRepoSettings(repo.id, { setup: 'npm ci' }, 'app');
    spawned.length = 0;

    const workspace = await createWorkspace(task('hooked'));

    const { runtime } = await workspaceState(workspace.id);
    expect(runtime.status).not.toBe('failed');
    expect(git(workspace.path, 'branch', '--show-current')).toBe(
      workspace.branch,
    );
    expect(existsSync(path.join(workspace.path, '.context'))).toBe(true);
    expect(spawned).toContainEqual({
      args: ['-lc', 'npm ci'],
      cwd: workspace.path,
    });
    const [prompt] = (
      await korev.api.transcript(workspace.sessions[0].id)
    ).filter((item) => item.kind === 'user');
    expect(prompt.kind === 'user' && prompt.text).toBe('hooked');
    const warning = emit.mock.calls.find(
      ([event, payload]) =>
        event === 'toast' &&
        (payload as { title: string }).title.includes('hook broke'),
    );
    expect(warning).toBeDefined();
    const { title } = warning![1] as { title: string };
    expect(title).not.toMatch(/installing 1\b/);
    expect(title.split('\n').length).toBeLessThanOrEqual(10);
  });

  async function askAndWait(repoIds: string[], text: string) {
    const ask = await korev.api.createAskChat(repoIds);
    await sendAndWait(ask.session.id, text);
    return ask;
  }

  it('answers questions in a read-only checkout of the default branch without a workspace', async () => {
    const repo = await addRepo();
    const askDir = path.join(home, 'korev', 'workspaces', 'acme', '.ask');

    const ask = await askAndWait([repo.id], 'Where is the README?');

    const state = await korev.api.getState();
    expect(state.workspaces).toEqual([]);
    expect(state.askChats.map((entry) => entry.id)).toEqual([ask.id]);
    expect(git(askDir, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('HEAD');
    const args = await readFile(
      path.join(askDir, '.context', 'claude-args'),
      'utf8',
    );
    expect(args).toContain('--permission-mode default');
    expect(args).toContain('--disallowedTools Edit Write NotebookEdit');
    expect(
      (await korev.api.transcript(ask.session.id)).map((item) => item.kind),
    ).toEqual(['user', 'assistant', 'tool', 'result']);
  });

  it('reads a file that an answer names, and nothing outside its repositories', async () => {
    const repo = await addRepo();
    const ask = await askAndWait([repo.id], 'Where is the README?');
    const checkout = path.join(home, 'korev', 'workspaces', 'acme', '.ask');
    const read = (file: string) => korev.api.readAskFile(ask.id, file);

    const readme = await read('README.md');
    expect(readme).toMatchObject({ repoId: repo.id, path: 'README.md' });
    expect(await read(path.join(checkout, 'README.md'))).toEqual(readme);
    expect(await read(`${repo.name}/README.md`)).toEqual(readme);
    expect(await read('../../../.shrc')).toBeNull();
    expect(await read('missing.ts')).toBeNull();

    await writeFile(path.join(repo.path, 'README.md'), 'A later text\n');
    git(repo.path, 'commit', '-qam', 'Change the README');
    git(checkout, 'checkout', '-q', '--detach', 'main');
    expect(await read('README.md')).toEqual(readme);
  });

  it('answers an Ask chat without a repository in an empty folder', async () => {
    const askDir = path.join(home, 'korev', 'workspaces', '.ask');
    await mkdir(path.join(askDir, '.context'), { recursive: true });

    const ask = await askAndWait([], 'What is a monad?');

    const args = await readFile(
      path.join(askDir, '.context', 'claude-args'),
      'utf8',
    );
    expect(args).toContain('--disallowedTools Edit Write NotebookEdit');
    expect(await korev.api.startFromAsk(ask.id)).toMatchObject({ ok: false });
  });

  it('keeps an Ask chat without a repository when a repository is removed', async () => {
    const repo = await addRepo();
    const ask = await korev.api.createAskChat([]);

    await korev.api.removeRepo(repo.id);

    expect(
      (await korev.api.getState()).askChats.map((entry) => entry.id),
    ).toEqual([ask.id]);
  });

  it('titles an Ask chat from its first question', async () => {
    const repo = await addRepo();

    const ask = await askAndWait([repo.id], 'Where is the README?');

    await waitFor(
      async () =>
        (await korev.api.getState()).askChats.find(
          (entry) => entry.id === ask.id,
        )?.session.title === 'Finding the README',
    );
  });

  it('marks the answer to a question as new until you open the question', async () => {
    const repo = await addRepo();
    const unread = async (id: string) =>
      (await korev.api.getState()).askChats.find((entry) => entry.id === id)
        ?.unread;

    const elsewhere = await askAndWait([repo.id], 'Where is the README?');
    await waitFor(async () => (await unread(elsewhere.id)) === true);
    await korev.api.focusAsk(elsewhere.id);
    expect(await unread(elsewhere.id)).toBeUndefined();

    await sendAndWait(elsewhere.session.id, 'And the license?');
    expect(await unread(elsewhere.id)).toBeUndefined();
  });

  it('stamps an Ask chat with the time of its last message', async () => {
    const repo = await addRepo();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T10:00:00Z'));
    const older = await korev.api.createAskChat([repo.id]);
    vi.setSystemTime(new Date('2026-01-01T11:00:00Z'));
    const newer = await korev.api.createAskChat([repo.id]);
    vi.setSystemTime(new Date('2026-01-01T12:00:00Z'));

    await sendAndWait(older.session.id, 'Where is the README?');

    const lastMessageAt = new Map(
      (await korev.api.getState()).askChats.map((ask) => [
        ask.id,
        ask.lastMessageAt,
      ]),
    );
    expect(lastMessageAt.get(older.id)).toBe('2026-01-01T12:00:00.000Z');
    expect(lastMessageAt.get(newer.id)).toBe('2026-01-01T11:00:00.000Z');
  });

  it('asks the user before an Ask chat runs a command, even with tool approvals off', async () => {
    const repo = await addRepo();
    const askDir = path.join(home, 'korev', 'workspaces', 'acme', '.ask');
    const ask = await korev.api.createAskChat([repo.id]);
    await korev.api.send(ask.session.id, {
      text: 'needs-approval',
      agent: 'claude',
      model: 'claude-sonnet-5-5',
      effort: 'high',
      planMode: false,
      fast: false,
    });
    let permissionId = '';
    await waitFor(async () => {
      const pending = (await korev.api.transcript(ask.session.id)).find(
        (item) => item.kind === 'permission',
      );
      permissionId = pending?.id ?? '';
      return Boolean(pending);
    });

    await korev.api.respondPermission(ask.session.id, permissionId, {
      allow: true,
    });
    await waitFor(
      async () => (await korev.api.getState()).runningSessions.length === 0,
    );

    expect(existsSync(path.join(askDir, 'approved.txt'))).toBe(true);
  });

  it('runs an Ask chat command without asking when Ask chats follow tool approvals off', async () => {
    await korev.api.updateSettings({ askFollowsToolApprovals: true });
    const repo = await addRepo();
    const askDir = path.join(home, 'korev', 'workspaces', 'acme', '.ask');
    const ask = await korev.api.createAskChat([repo.id]);
    await korev.api.send(ask.session.id, {
      text: 'needs-approval',
      agent: 'claude',
      model: 'claude-sonnet-5-5',
      effort: 'high',
      planMode: false,
      fast: false,
    });
    await waitFor(
      async () => (await korev.api.getState()).runningSessions.length === 0,
    );

    expect(existsSync(path.join(askDir, 'approved.txt'))).toBe(true);
    expect(
      (await korev.api.transcript(ask.session.id)).some(
        (item) => item.kind === 'permission',
      ),
    ).toBe(false);
  });

  async function explainerOf(sessionId: string) {
    const explainer = await korev.api.explainer(sessionId);
    if (!explainer) throw new Error('no explainer');
    return explainer;
  }

  async function waitForExplainer(sessionId: string, status: string) {
    await waitFor(
      async () => (await explainerOf(sessionId)).ref.status === status,
    );
    return explainerOf(sessionId);
  }

  it('explains the changes of a workspace and notices when they move on', async () => {
    const workspace = await createWorkspace();
    await writeFile(
      path.join(workspace.path, 'README.md'),
      '# acme\nInstall it.\n',
    );
    git(workspace.path, 'commit', '-qam', 'install steps');
    await writeFile(path.join(workspace.path, 'NOTES.md'), 'draft\n');

    const started = await korev.api.startExplainer({
      kind: 'workspace',
      workspaceId: workspace.id,
    });
    if (!started.ok) throw new Error(started.message);
    const ready = await waitForExplainer(started.value.sessionId, 'ready');

    expect(started.value.askChatId).toBeNull();
    expect(ready.content?.headline).toBe(
      'The README now says how to install the app.',
    );
    expect(ready.patch).toContain('+Install it.');
    expect(ready.patch).toContain('+++ b/NOTES.md');
    expect(ready.latestRevision).toBe(ready.ref.revision);
    expect(ready.content?.briefing?.language).toBe(SYSTEM_LANGUAGE);

    await writeFile(
      path.join(workspace.path, 'README.md'),
      '# acme\nInstall it now.\n',
    );
    expect(
      (await explainerOf(started.value.sessionId)).latestRevision,
    ).not.toBe(ready.ref.revision);
    const updated = await korev.api.updateExplainer(started.value.sessionId);
    expect(updated.ok).toBe(true);
    const fresh = await waitForExplainer(started.value.sessionId, 'ready');
    expect(fresh.patch).toContain('+Install it now.');
    expect(fresh.latestRevision).toBe(fresh.ref.revision);
  });

  it('explains a mission as one change, with a part for each workspace', async () => {
    chosenDirectory = await initRepo('api');
    const api = await addRepo();
    chosenDirectory = await initRepo('web');
    const web = await addRepo();
    const created = await korev.api.createWorkspaces([api.id, web.id], null);
    if (!created.ok) throw new Error(created.message);
    const [lead, worker] = created.value;
    await waitUntilCreated(lead.id);
    await waitUntilCreated(worker.id);
    for (const [workspace, text] of [
      [lead, 'the endpoint'],
      [worker, 'the menu'],
    ] as const)
      await writeFile(path.join(workspace.path, 'NOTES.md'), `${text}\n`);
    const target = { kind: 'mission', missionId: lead.id } as const;

    const started = await korev.api.startExplainer(target);
    if (!started.ok) throw new Error(started.message);
    const ready = await waitForExplainer(started.value.sessionId, 'ready');

    expect(started.value.askChatId).not.toBeNull();
    expect(ready.ref.parts?.map((part) => part.workspaceId)).toEqual([
      lead.id,
      worker.id,
    ]);
    expect(ready.patch).toMatch(
      /### Part 1: .*\+the endpoint.*### Part 2: .*\+the menu/s,
    );
    expect(ready.latestRevision).toBe(ready.ref.revision);
    expect(await korev.api.startExplainer(target)).toEqual(started);

    await writeFile(path.join(worker.path, 'NOTES.md'), 'another menu\n');
    const later = await explainerOf(started.value.sessionId);
    expect(later.latestRevision).not.toBe(ready.ref.revision);

    await korev.api.updateSettings({ briefingFocus: 'hold-turn' });
    await korev.api.updateExplainer(started.value.sessionId);
    await korev.api.stop(started.value.sessionId);
    const failed = await waitForExplainer(started.value.sessionId, 'failed');
    expect(failed.patch).toBe(ready.patch);
    expect(failed.writtenAt).toBe(ready.writtenAt);

    await korev.api.archiveWorkspace(lead.id);
    await waitFor(async () =>
      Boolean((await korev.api.getState()).workspaces[0].archivedAt),
    );
    await korev.api.deleteWorkspace(lead.id);
    await korev.api.updateSettings({ briefingFocus: 'Tests' });
    const updated = await korev.api.updateExplainer(started.value.sessionId);
    expect(updated.ok).toBe(true);
    const rest = await waitForExplainer(started.value.sessionId, 'ready');
    expect(rest.ref.parts).toHaveLength(1);
    expect(rest.patch).toContain('+another menu');
  });

  it('asks for the audio briefing in the chosen language and focus areas', async () => {
    await korev.api.updateSettings({
      briefingFocus: 'Error handling\n\nTests\n',
      briefingLanguage: 'pt-BR',
    });
    const workspace = await createWorkspace();
    await writeFile(path.join(workspace.path, 'NOTES.md'), 'draft\n');

    const started = await korev.api.startExplainer({
      kind: 'workspace',
      workspaceId: workspace.id,
    });
    if (!started.ok) throw new Error(started.message);
    const ready = await waitForExplainer(started.value.sessionId, 'ready');

    const [prompt] = (await korev.api.transcript(started.value.sessionId))
      .filter((item) => item.kind === 'user')
      .map((item) => (item.kind === 'user' ? item.text : ''));
    expect(prompt).toContain(
      'cover these focus areas, in this order: Error handling; Tests.',
    );
    expect(prompt).toContain('Write the briefing in pt-BR.');
    expect(ready.content?.briefing?.language).toBe('pt-BR');
  });

  it('explains a pull request in an Ask chat and reopens it for the same commit', async () => {
    const repo = await addRepo();
    openPr = {
      number: 42,
      url: 'https://github.com/acme/web/pull/42',
      title: 'Add install steps',
      author: { login: 'octo' },
      headRefOid: 'abc123',
      body: 'Adds the steps.',
    };
    prDiff = README_PATCH;

    const started = await korev.api.startExplainer({
      kind: 'pr',
      repoId: repo.id,
      number: 42,
    });
    if (!started.ok) throw new Error(started.message);
    const ready = await waitForExplainer(started.value.sessionId, 'ready');
    const again = await korev.api.startExplainer({
      kind: 'pr',
      repoId: repo.id,
      number: 42,
    });

    const ask = (await korev.api.getState()).askChats.find(
      (entry) => entry.id === started.value.askChatId,
    );
    expect(ask?.session.title).toBe('#42 Add install steps');
    expect(ready.ref).toMatchObject({ author: 'octo', revision: 'abc123' });
    expect(again).toEqual(started);
  });

  it('reviews a pull request in an Ask chat with the repository review prompt, once', async () => {
    const repo = await addRepo();
    await korev.api.saveRepoSettings(
      repo.id,
      { 'prompts.code_review': 'Use the house review skill.' },
      'app',
    );
    openPr = {
      number: 42,
      url: 'https://github.com/acme/web/pull/42',
      title: 'Add install steps',
      state: 'OPEN',
      headRefName: 'octo/install',
      baseRefName: 'main',
    };

    const started = await korev.api.reviewPullRequest(repo.id, 42);
    if (!started.ok) throw new Error(started.message);
    const ask = (await korev.api.getState()).askChats.find(
      (entry) => entry.id === started.value.askChatId,
    );
    await waitForTurn(ask!.session.id);
    const again = await korev.api.reviewPullRequest(repo.id, 42);

    const prompts = (await korev.api.transcript(ask!.session.id)).filter(
      (item) => item.kind === 'user',
    );
    expect(ask?.session.title).toBe('Review #42 Add install steps');
    expect(prompts).toHaveLength(1);
    expect(prompts[0].kind === 'user' && prompts[0].text).toEqual(
      expect.stringContaining('https://github.com/acme/web/pull/42'),
    );
    expect(prompts[0].kind === 'user' && prompts[0].text).toEqual(
      expect.stringContaining('Use the house review skill.'),
    );
    expect(again).toEqual(started);
    expect(
      (await korev.api.getState()).askChats.some(
        (entry) => entry.session.explainer,
      ),
    ).toBe(false);
  });

  it('explains the pull request next to its review when explaining reviews is on', async () => {
    const repo = await addRepo();
    await korev.api.updateSettings({ explainReviews: true });
    openPr = {
      number: 42,
      url: 'https://github.com/acme/web/pull/42',
      title: 'Add install steps',
      state: 'OPEN',
      headRefName: 'octo/install',
      baseRefName: 'main',
      headRefOid: 'abc123',
    };
    prDiff = README_PATCH;

    const started = await korev.api.reviewPullRequest(repo.id, 42);
    if (!started.ok) throw new Error(started.message);

    const explaining = await vi.waitFor(async () => {
      const found = (await korev.api.getState()).askChats.find(
        (entry) => entry.session.explainer,
      );
      if (!found) throw new Error('no explainer chat yet');
      return found;
    });
    const ready = await waitForExplainer(explaining.session.id, 'ready');

    expect(ready.ref.target).toEqual({
      kind: 'pr',
      repoId: repo.id,
      number: 42,
    });
  });

  it('archives a review chat once you approve the pull request, and brings it back on the next review', async () => {
    await korev.shutdown();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    korev = await openKorev();
    await korev.api.updateSettings({ archiveReviews: true });
    const repo = await addRepo();
    const url = 'https://github.com/acme/web/pull/42';
    openPr = { number: 42, url, title: 'Add install steps', state: 'OPEN' };
    const started = await korev.api.reviewPullRequest(repo.id, 42);
    if (!started.ok) throw new Error(started.message);
    const askOf = async () =>
      (await korev.api.getState()).askChats.find(
        (entry) => entry.id === started.value.askChatId,
      );
    await waitForTurn((await askOf())!.session.id);
    reviewsByUrl[url] = {
      state: 'OPEN',
      headRefOid: 'head1',
      viewerLatestReview: {
        id: 'r1',
        state: 'APPROVED',
        commit: { oid: 'head1' },
      },
      reviewRequests: { nodes: [] },
    };

    await waitFor(async () => {
      pollAfterIdle();
      return !!(await askOf())?.archivedAt;
    });
    const sections = askSections(await korev.api.getState());
    await korev.api.reviewPullRequest(repo.id, 42);

    expect(sections.byRepo.get(repo.id) ?? []).toEqual([]);
    expect((await askOf())?.archivedAt).toBeUndefined();
  });

  describe('when the pull request you review moves', () => {
    const url = 'https://github.com/acme/web/pull/42';
    const reviewedAt = '2026-12-01T10:00:00Z';

    async function reviewedChat() {
      await korev.shutdown();
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      korev = await openKorev();
      const repo = await addRepo();
      openPr = {
        number: 42,
        url,
        title: 'Add install steps',
        state: 'OPEN',
        headRefOid: 'head1',
      };
      const started = await korev.api.reviewPullRequest(repo.id, 42);
      if (!started.ok) throw new Error(started.message);
      const ask = (await korev.api.getState()).askChats.find(
        (entry) => entry.id === started.value.askChatId,
      )!;
      await waitForTurn(ask.session.id);
      return ask;
    }

    function prMoves({
      headRefOid = 'head1',
      review = null as string | null,
      repliedAt = [] as string[],
    } = {}) {
      reviewsByUrl[url] = {
        state: 'OPEN',
        headRefOid,
        viewerLatestReview: review && {
          id: 'r1',
          state: review,
          commit: { oid: 'head1' },
        },
        comments: {
          nodes: repliedAt.map((createdAt) => ({
            author: { login: 'author', __typename: 'User' },
            createdAt,
          })),
        },
      };
    }

    async function prompts(sessionId: string) {
      return (await korev.api.transcript(sessionId)).filter(
        (item) => item.kind === 'user',
      );
    }

    async function pollUntilPrompts(sessionId: string, count: number) {
      await waitFor(async () => {
        pollAfterIdle();
        return (await prompts(sessionId)).length === count;
      });
      await waitForTurn(sessionId);
    }

    async function askOf(askChatId: string) {
      return (await korev.api.getState()).askChats.find(
        (entry) => entry.id === askChatId,
      );
    }

    it('re-checks new commits even without a review of yours on GitHub', async () => {
      const ask = await reviewedChat();
      await korev.api.updateSettings({ reReviews: 'check' });
      prMoves({ headRefOid: 'head2' });

      await pollUntilPrompts(ask.session.id, 2);

      const sent = await prompts(ask.session.id);
      expect(sent[1].kind === 'user' && sent[1].text).toEqual(
        expect.stringContaining('compare/head1...head2'),
      );
      expect(ghReviews).toEqual([]);
    });

    it('re-checks each new reply at the same commit', async () => {
      const ask = await reviewedChat();
      await korev.api.updateSettings({ reReviews: 'check' });
      prMoves({ repliedAt: ['2099-01-01T10:00:00Z'] });
      await pollUntilPrompts(ask.session.id, 2);

      prMoves({ repliedAt: ['2099-01-01T10:00:00Z', '2099-01-02T10:00:00Z'] });
      await pollUntilPrompts(ask.session.id, 3);

      const sent = await prompts(ask.session.id);
      expect(sent[2].kind === 'user' && sent[2].text).toEqual(
        expect.stringContaining('new replies'),
      );
    });

    it('approves when every finding is addressed and you reviewed on GitHub', async () => {
      const ask = await reviewedChat();
      await korev.api.updateSettings({ reReviews: 'approve' });
      prMoves({ headRefOid: 'head2', review: 'CHANGES_REQUESTED' });

      await pollUntilPrompts(ask.session.id, 2);
      await waitFor(async () => ghReviews.length > 0);
      pollAfterIdle();
      pollAfterIdle();

      expect(await prompts(ask.session.id)).toHaveLength(2);
      expect(ghReviews).toEqual([['pr', 'review', url, '--approve']]);
    });

    it('does not approve a pull request you never reviewed on GitHub', async () => {
      const ask = await reviewedChat();
      await korev.api.updateSettings({ reReviews: 'approve' });
      prMoves({ headRefOid: 'head2' });

      await pollUntilPrompts(ask.session.id, 2);
      await waitFor(async () =>
        emit.mock.calls.some(
          ([event, payload]) =>
            event === 'toast' &&
            String((payload as { title: string }).title).includes(
              'did not approve',
            ),
        ),
      );

      expect(ghReviews).toEqual([]);
    });

    it('only records where an older review chat stands on its first poll', async () => {
      const ask = await reviewedChat();
      const state = await korev.api.getState();
      delete state.askChats.find((entry) => entry.id === ask.id)!.reReview;
      await korev.api.updateSettings({ reReviews: 'check' });
      prMoves({ headRefOid: 'head2', repliedAt: [reviewedAt] });

      await waitFor(async () => {
        pollAfterIdle();
        return (await askOf(ask.id))?.reReview?.headRefOid === 'head2';
      });

      expect(await prompts(ask.session.id)).toHaveLength(1);
      expect((await askOf(ask.id))?.reReview).toEqual({
        headRefOid: 'head2',
        lastReplyAt: reviewedAt,
        pending: false,
      });
    });

    it('tells you when a re-check finishes until you open the chat', async () => {
      const ask = await reviewedChat();
      await korev.api.updateSettings({ reReviews: 'check' });
      windowFocused = false;
      prMoves({ headRefOid: 'head2' });

      await pollUntilPrompts(ask.session.id, 2);
      await waitFor(async () => !!(await askOf(ask.id))?.unread);

      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Review #42 Add install steps',
          askChatId: ask.id,
        }),
      );
      expect(playSound).toHaveBeenCalled();
      await korev.api.focusAsk(ask.id);
      expect((await askOf(ask.id))?.unread).toBeUndefined();
    });
  });

  it('keeps plan mode on in a chat the Korev chat messages', async () => {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    await korev.api.updateSession(session.id, { planMode: true });

    const korevChat = await korev.api.openKorevChat();
    await sendAndWait(korevChat.session.id, 'message-every-chat');
    await waitForTurn(session.id);

    const prompts = (await korev.api.transcript(session.id)).filter(
      (item) => item.kind === 'user',
    );
    expect(prompts.map((item) => item.kind === 'user' && item.text)).toEqual([
      'hello from Korev',
    ]);
    const state = await korev.api.getState();
    expect(state.workspaces[0].sessions[0].planMode).toBe(true);
  });

  it('re-runs every open review from the Korev chat', async () => {
    const repo = await addRepo();
    const numbers = [41, 42];
    const urlOf = (number: number) =>
      `https://github.com/acme/web/pull/${number}`;
    prsByNumber = Object.fromEntries(
      numbers.map((number) => [
        String(number),
        {
          number,
          url: urlOf(number),
          title: `PR ${number}`,
          state: 'OPEN',
          headRefOid: 'head1',
        },
      ]),
    );
    const reviewSessions: string[] = [];
    for (const number of numbers) {
      const started = await korev.api.reviewPullRequest(repo.id, number);
      if (!started.ok) throw new Error(started.message);
      const ask = (await korev.api.getState()).askChats.find(
        (entry) => entry.id === started.value.askChatId,
      )!;
      await waitForTurn(ask.session.id);
      reviewSessions.push(ask.session.id);
      reviewsByUrl[urlOf(number)] = {
        state: 'OPEN',
        headRefOid: 'head2',
        viewerLatestReview: {
          id: `r${number}`,
          state: 'CHANGES_REQUESTED',
          commit: { oid: 'head1' },
        },
        reviewRequests: { nodes: [] },
      };
    }

    const korevChat = await korev.api.openKorevChat();
    await sendAndWait(korevChat.session.id, 'rerun-all-reviews');

    for (const sessionId of reviewSessions) {
      await waitForTurn(sessionId);
      const prompts = (await korev.api.transcript(sessionId)).filter(
        (item) => item.kind === 'user',
      );
      expect(prompts).toHaveLength(2);
      expect(prompts[1].kind === 'user' && prompts[1].text).toEqual(
        expect.stringContaining('compare/head1...head2'),
      );
    }
    expect((await korev.api.openKorevChat()).id).toBe(korevChat.id);
  });

  it('explains a pull request together with the open ones it builds on', async () => {
    const repo = await addRepo();
    prsByNumber = {
      '41': {
        number: 41,
        url: 'https://github.com/acme/web/pull/41',
        title: 'Add the install section',
        headRefName: 'octo/install',
        baseRefName: 'main',
        headRefOid: 'aaa',
      },
      '42': {
        number: 42,
        url: 'https://github.com/acme/web/pull/42',
        title: 'Mention the CLI',
        headRefName: 'octo/install-cli',
        baseRefName: 'octo/install',
        headRefOid: 'bbb',
      },
    };
    diffsByNumber = {
      '41': README_PATCH,
      '42': README_PATCH.replace('+Install it.', '+Put the CLI on your PATH.'),
    };

    const started = await korev.api.startExplainer({
      kind: 'pr',
      repoId: repo.id,
      number: 42,
    });
    if (!started.ok) throw new Error(started.message);
    const ready = await waitForExplainer(started.value.sessionId, 'ready');
    const [prompt] = (
      await korev.api.transcript(started.value.sessionId)
    ).filter((item) => item.kind === 'user');

    expect(ready.ref.stack?.map((layer) => layer.number)).toEqual([41, 42]);
    expect(ready.ref.revision).toBe('aaa bbb');
    expect(ready.patch).toMatch(
      /### Pull request #41[\s\S]*### Pull request #42/,
    );
    expect(prompt.kind === 'user' && prompt.text).toContain(
      'top of a stack of 2 pull requests',
    );
  });

  it('asks once for a corrected block, then marks the explanation failed', async () => {
    const repo = await addRepo();
    openPr = { number: 9, title: 'broken-explainer', headRefOid: 'def456' };
    prDiff = README_PATCH;

    const started = await korev.api.startExplainer({
      kind: 'pr',
      repoId: repo.id,
      number: 9,
    });
    if (!started.ok) throw new Error(started.message);
    const failed = await waitForExplainer(started.value.sessionId, 'failed');

    const messages = (
      await korev.api.transcript(started.value.sessionId)
    ).filter((item) => item.kind === 'user');
    expect(messages).toHaveLength(2);
    expect(failed.ref.error).toContain('no ```korev-explainer block');
  });

  async function createAutomation(prompt: string, unattended = false) {
    const repo = await addRepo();
    return korev.api.createAutomation({
      unattended,
      name: 'Tickets',
      prompt,
      schedule: {
        kind: 'interval',
        minutes: 10,
        days: [0, 1, 2, 3, 4, 5, 6],
        window: null,
      },
      repoIds: [repo.id],
      enabled: true,
    });
  }

  async function automationRuns(automationId: string) {
    return (await korev.api.getState()).askChats.filter(
      (ask) => ask.automationRun?.automationId === automationId,
    );
  }

  async function runAutomationUntil(automationId: string, note: string) {
    const started = await korev.api.runAutomation(automationId);
    if (!started.ok) throw new Error(started.message);
    const run = async () =>
      (await korev.api.getState()).askChats.find(
        (ask) => ask.id === started.value,
      )!.automationRun!;
    await waitFor(async () =>
      (await run()).notes.some((entry) => entry.includes(note)),
    );
    return run();
  }

  it('counts an enabled automation as background work', async () => {
    expect(korev.hasBackgroundWork()).toBe(false);
    const automation = await createAutomation('say hello');
    expect(korev.hasBackgroundWork()).toBe(true);
    await korev.api.updateAutomation(automation.id, { enabled: false });
    expect(korev.hasBackgroundWork()).toBe(false);
  });

  it('opens a workspace for each new key a run asks for, only in its own repositories', async () => {
    const automation = await createAutomation('sweep-tickets');

    const first = await runAutomationUntil(automation.id, 'elsewhere');
    const second = await runAutomationUntil(automation.id, 'T-1');

    const { workspaces } = await korev.api.getState();
    expect(workspaces).toHaveLength(1);
    expect(first.workspaceIds).toEqual([workspaces[0].id]);
    expect(second.workspaceIds).toEqual([]);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceId: workspaces[0].id }),
    );
  });

  it('opens every workspace a run asks for, on the PR branch when it names an open PR', async () => {
    const elsewhere = path.join(home, 'elsewhere');
    git(repoPath, 'worktree', 'add', elsewhere, '-b', 'feature/login');
    prsByNumber = {
      '7': {
        number: 7,
        state: 'OPEN',
        url: BRANCH_PR_URL,
        headRefName: 'feature/login',
        baseRefName: 'main',
      },
      '8': {
        number: 8,
        state: 'MERGED',
        url: 'https://github.com/acme/web/pull/8',
      },
    };
    const automation = await createAutomation('sweep-prs');

    const run = await runAutomationUntil(automation.id, 'PR-8');

    const { workspace } = await waitUntilCreated(run.workspaceIds[0]);
    expect(run.workspaceIds).toHaveLength(6);
    expect(workspace).toMatchObject({
      branch: 'feature/login',
      path: realpathSync(elsewhere),
    });
    expect(run.notes).toEqual(['Skipped PR-8: pull request #8 is merged.']);
  });

  it('queues the workspaces of an unattended automation and starts them without plan mode', async () => {
    await korev.api.updateSettings({ defaultPlanMode: true });
    const automation = await createAutomation('sweep-tickets', true);

    const run = await runAutomationUntil(automation.id, 'elsewhere');

    const { workspaces } = await korev.api.getState();
    expect(run).toMatchObject({ workspaceIds: [], queued: 1 });
    expect(workspaces).toHaveLength(1);
    expect(workspaces[0].unattended).toBe(true);
    await waitFor(
      async () =>
        (await workspaceState(workspaces[0].id)).workspace.sessions[0]
          .planMode === false,
    );
  });

  it('queues unattended work on an open PR, and starts it on the branch of that PR', async () => {
    git(
      repoPath,
      'worktree',
      'add',
      path.join(home, 'elsewhere'),
      '-b',
      'feature/login',
    );
    prsByNumber = {
      '7': {
        number: 7,
        state: 'OPEN',
        url: BRANCH_PR_URL,
        headRefName: 'feature/login',
        baseRefName: 'main',
      },
      '8': {
        number: 8,
        state: 'MERGED',
        url: 'https://github.com/acme/web/pull/8',
      },
    };
    await korev.api.updateSettings({ maxUnattended: 10 });
    const automation = await createAutomation('sweep-prs', true);

    const run = await runAutomationUntil(automation.id, 'PR-8');

    expect(run).toMatchObject({ workspaceIds: [], queued: 6 });
    const onPr = async () =>
      (await korev.api.getState()).workspaces.find(
        ({ branch }) => branch === 'feature/login',
      );
    await waitFor(async () => Boolean(await onPr()));
    expect(await onPr()).toMatchObject({ unattended: true });
  });

  it('notes a run whose reply has no automation block', async () => {
    const automation = await createAutomation('say hello');

    const run = await runAutomationUntil(automation.id, 'korev-automation');

    expect(run.workspaceIds).toEqual([]);
  });

  it('does not start a run while the last one is still going', async () => {
    const automation = await createAutomation('hold-turn');
    const started = await korev.api.runAutomation(automation.id);
    if (!started.ok) throw new Error(started.message);

    const again = await korev.api.runAutomation(automation.id);

    expect(again.ok).toBe(false);
  });

  it('runs an automation on the timer once it is due', async () => {
    await korev.shutdown();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    korev = await openKorev();
    const automation = await createAutomation('say hello');

    vi.advanceTimersByTime(AUTOMATION_TICK_MS);
    await waitFor(
      async () =>
        (await automationRuns(automation.id))[0]?.automationRun?.notes
          .length === 1,
    );
    vi.advanceTimersByTime(AUTOMATION_TICK_MS);

    expect(await automationRuns(automation.id)).toHaveLength(1);
  });

  it('moves the read-only checkout to the latest default branch before each question', async () => {
    const repo = await addRepo();
    const askDir = path.join(home, 'korev', 'workspaces', 'acme', '.ask');
    const ask = await askAndWait([repo.id], 'First question');
    await writeFile(path.join(repoPath, 'NEW.md'), 'new\n');
    git(repoPath, 'add', 'NEW.md');
    git(repoPath, 'commit', '-q', '-m', 'new');

    await sendAndWait(ask.session.id, 'Second question');

    expect(existsSync(path.join(askDir, 'NEW.md'))).toBe(true);
  });

  it('lets one question read several repositories', async () => {
    const acme = await addRepo();
    chosenDirectory = await initRepo('api');
    const api = await addRepo();

    await askAndWait([acme.id, api.id], 'How do these talk?');

    const root = path.join(home, 'korev', 'workspaces');
    expect(
      await readFile(
        path.join(root, 'acme', '.ask', '.context', 'claude-args'),
        'utf8',
      ),
    ).toContain(`--add-dir ${path.join(root, 'api', '.ask')}`);
  });

  const SCREENSHOT_BASE64 = Buffer.from('png bytes').toString('base64');

  it('saves attachments outside any workspace and lets a question read them', async () => {
    const repo = await addRepo();
    const attachments = path.join(home, 'user-data', 'attachments');

    const saved = await korev.api.saveAttachment(
      null,
      'my shot.png',
      SCREENSHOT_BASE64,
    );
    await askAndWait([repo.id], 'What is in this screenshot?');

    expect(saved.ok && path.dirname(saved.value)).toBe(attachments);
    expect(saved.ok && (await readFile(saved.value, 'utf8'))).toBe('png bytes');
    expect(
      await readFile(
        path.join(
          home,
          'korev',
          'workspaces',
          'acme',
          '.ask',
          '.context',
          'claude-args',
        ),
        'utf8',
      ),
    ).toContain(`--add-dir ${attachments}`);
  });

  it('lets a new workspace read attachments picked before it existed', async () => {
    const workspace = await createWorkspace(task('Fix the screenshot'));

    const saved = await korev.api.saveAttachment(
      workspace.id,
      'shot.png',
      SCREENSHOT_BASE64,
    );

    expect(saved.ok && path.dirname(saved.value)).toBe(
      path.join('.context', 'attachments'),
    );
    expect(
      await readFile(
        path.join(workspace.path, '.context', 'claude-args'),
        'utf8',
      ),
    ).toContain(`--add-dir ${path.join(home, 'user-data', 'attachments')}`);
  });

  it('gives agents the Korev signing key once commit signing is on', async () => {
    await korev.api.updateSettings({ signAgentCommits: true });
    const workspace = await createWorkspace();

    await sendAndWait(workspace.sessions[0].id, 'show-signing-key');

    expect(
      await readFile(
        path.join(workspace.path, '.context', 'signing-key'),
        'utf8',
      ),
    ).toBe(`${path.join(home, 'user-data', 'signing-key')}\n`);
  });

  async function claudeTokenSeenBy(workspace: Workspace) {
    await sendAndWait(workspace.sessions[0].id, 'show-claude-token');
    return readFile(
      path.join(workspace.path, '.context', 'claude-token'),
      'utf8',
    );
  }

  async function addTeamAccount() {
    const added = await korev.api.addClaudeAccount('Team', TEAM_TOKEN);
    if (!added.ok) throw new Error(added.message);
    return added.value;
  }

  it('runs Claude chats on the default Claude account, without showing its token', async () => {
    const team = await addTeamAccount();
    await korev.api.updateSettings({ claudeAccount: team.id });
    const workspace = await createWorkspace();

    expect(await claudeTokenSeenBy(workspace)).toBe(`${TEAM_TOKEN}\n`);
    expect(JSON.stringify(await korev.api.getState())).not.toContain(
      TEAM_TOKEN,
    );
  });

  it('goes back to the Claude login when the account in use is removed', async () => {
    const team = await addTeamAccount();
    await korev.api.updateSettings({ claudeAccount: team.id });
    const workspace = await createWorkspace();
    await korev.api.updateSession(workspace.sessions[0].id, {
      claudeAccount: team.id,
    });

    await korev.api.removeClaudeAccount(team.id);

    const { settings, workspaces } = await korev.api.getState();
    expect(settings.claudeAccounts).toEqual([]);
    expect(settings.claudeAccount).toBeNull();
    expect(workspaces[0].sessions[0].claudeAccount).toBeUndefined();
    expect(await claudeTokenSeenBy(workspace)).toBe('none\n');
  });

  it('runs a chat on the Claude account picked for it, whatever the default is', async () => {
    const team = await addTeamAccount();
    const workspace = await createWorkspace();
    const sessionId = workspace.sessions[0].id;

    await korev.api.updateSession(sessionId, { claudeAccount: team.id });
    expect(await claudeTokenSeenBy(workspace)).toBe(`${TEAM_TOKEN}\n`);

    await korev.api.updateSettings({ claudeAccount: team.id });
    await korev.api.updateSession(sessionId, { claudeAccount: null });
    expect(await claudeTokenSeenBy(workspace)).toBe('none\n');

    await korev.api.updateSession(sessionId, {
      claudeAccount: DEFAULT_CLAUDE_ACCOUNT,
    });
    expect(await claudeTokenSeenBy(workspace)).toBe(`${TEAM_TOKEN}\n`);
  });

  it('starts a new workspace on the Claude account picked with its task', async () => {
    const team = await addTeamAccount();

    await createWorkspace({
      ...task('show-claude-token'),
      claudeAccount: team.id,
    });

    const [workspace] = (await korev.api.getState()).workspaces;
    expect(workspace.sessions[0].claudeAccount).toBe(team.id);
    expect(
      await readFile(
        path.join(workspace.path, '.context', 'claude-token'),
        'utf8',
      ),
    ).toBe(`${TEAM_TOKEN}\n`);
  });

  it('keeps the Claude account and the folder of an Ask when it moves to a workspace', async () => {
    const team = await addTeamAccount();
    const repo = await addRepo();
    const ask = await korev.api.createAskChat([repo.id]);
    const folder = await korev.api.createWorkspaceFolder(null, 'Launch');
    await korev.api.moveMission(ask.id, folder.id);
    await korev.api.updateSession(ask.session.id, { claudeAccount: team.id });
    await sendAndWait(ask.session.id, 'Where is the README?');

    const started = await korev.api.startFromAsk(ask.id);

    if (!started.ok) throw new Error(started.message);
    const { workspace } = await waitUntilCreated(started.value[0].id);
    const sessionId = workspace.sessions[0].id;
    await waitFor(async () => (await userMessages(sessionId)).length === 2);
    await waitForTurn(sessionId);
    const state = await korev.api.getState();
    expect(state.workspaces[0].sessions[0].claudeAccount).toBe(team.id);
    expect(state.workspaces[0].folderId).toBe(folder.id);
  });

  it('titles a chat on the Claude account picked for it', async () => {
    await korev.api.updateSettings({ autoRenameBranches: true });
    const team = await addTeamAccount();
    const workspace = await createWorkspace();
    const sessionId = workspace.sessions[0].id;
    await korev.api.updateSession(sessionId, { claudeAccount: team.id });

    await sendAndWait(sessionId, 'Add a note');

    await waitFor(
      async () =>
        (await korev.api.getState()).workspaces[0].sessions[0].title ===
        'Finding the README as Team',
    );
  });

  function claudeLoginModels(state: AppState) {
    const claude = state.agents.find((entry) => entry.agent === 'claude');
    return (claude?.models ?? []).map((model) => model.id);
  }

  it('lists the models each Claude account can use', async () => {
    const team = await addTeamAccount();
    await waitFor(
      async () => claudeLoginModels(await korev.api.getState()).length > 0,
    );

    const state = await korev.api.getState();
    expect(claudeLoginModels(state)).not.toContain(MYTHOS);
    expect(
      state.claudeAccountModels[team.id].map((model) => model.id),
    ).toContain(MYTHOS);
  });

  it('moves a chat to the default model when its new account cannot use its model', async () => {
    const team = await addTeamAccount();
    const workspace = await createWorkspace();
    const sessionId = workspace.sessions[0].id;
    await waitFor(
      async () => claudeLoginModels(await korev.api.getState()).length > 0,
    );
    await korev.api.updateSession(sessionId, {
      claudeAccount: team.id,
      model: MYTHOS,
    });

    await korev.api.updateSession(sessionId, { claudeAccount: null });

    const { settings, workspaces } = await korev.api.getState();
    expect(workspaces[0].sessions[0].model).toBe(settings.defaultModels.claude);
  });

  it('starts reviews on the Claude account picked for the review model', async () => {
    const team = await addTeamAccount();
    await korev.api.updateSettings({
      reviewModel: {
        agent: 'claude',
        model: MYTHOS,
        effort: 'high',
        claudeAccount: team.id,
      },
    });
    const workspace = await createWorkspace();

    const review = await korev.api.startReview(workspace.id);

    if (!review.ok) throw new Error(review.message);
    const state = await korev.api.getState();
    expect(
      state.workspaces[0].sessions.find((entry) => entry.id === review.value),
    ).toMatchObject({ model: MYTHOS, claudeAccount: team.id });
  });

  it('moves the review model and the builder off a Claude account when the account is removed', async () => {
    const team = await addTeamAccount();
    await waitFor(
      async () => claudeLoginModels(await korev.api.getState()).length > 0,
    );
    const onTeamAccount = {
      agent: 'claude' as const,
      model: MYTHOS,
      effort: 'high',
      claudeAccount: team.id,
    };
    await korev.api.updateSettings({
      reviewModel: { ...onTeamAccount },
      autoTeam: { ...DEFAULT_AUTO_TEAM, builder: { ...onTeamAccount } },
    });

    await korev.api.removeClaudeAccount(team.id);

    const { settings } = await korev.api.getState();
    for (const task of [settings.reviewModel, settings.autoTeam.builder]) {
      expect(task).not.toHaveProperty('claudeAccount');
      expect(task?.model).toBe(settings.defaultModels.claude);
    }
  });

  it('refuses a Claude account token that claude setup-token did not print', async () => {
    const added = await korev.api.addClaudeAccount('Team', 'sk-ant-api03-key');

    expect(added.ok).toBe(false);
    expect((await korev.api.getState()).settings.claudeAccounts).toEqual([]);
  });

  it('suggests the Korev signing key once when an agent cannot sign', async () => {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;

    await sendAndWait(session.id, 'signing-fails');
    await sendAndWait(session.id, 'signing-fails');

    const nudges = (await korev.api.transcript(session.id)).filter(
      (item) => item.kind === 'notice' && item.text === SIGNING_NUDGE,
    );
    expect(nudges).toHaveLength(1);
  });

  it('nests a sub-agent tool call under its Task in the transcript', async () => {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;

    await sendAndWait(session.id, 'run-subagent');

    const tools = (await korev.api.transcript(session.id)).filter(
      (item) => item.kind === 'tool',
    );
    const task = tools.find((item) => item.name === 'Task');
    const child = tools.find((item) => item.name === 'Bash');
    expect(child).toMatchObject({ output: 'README.md' });
    expect(child?.parentToolId).toBe(task?.id);
  });

  it('reads an image the agent saved as a data URL', async () => {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    await writeFile(
      path.join(workspace.path, 'shot.png'),
      Buffer.from(SCREENSHOT_BASE64, 'base64'),
    );
    await writeFile(path.join(workspace.path, 'notes.txt'), 'hello');

    expect(await korev.api.readImage(session.id, 'shot.png')).toBe(
      `data:image/png;base64,${SCREENSHOT_BASE64}`,
    );
    expect(await korev.api.readImage(session.id, 'notes.txt')).toBeNull();
  });

  it('lists the artifacts agents saved in .context, without attachments', async () => {
    const workspace = await createWorkspace();
    const context = path.join(workspace.path, '.context');
    await mkdir(path.join(context, 'plans'), { recursive: true });
    await mkdir(path.join(context, 'attachments'), { recursive: true });
    await writeFile(path.join(context, 'plans', 'login.md'), '# Login');
    await writeFile(path.join(context, 'shot.png'), 'png');
    await writeFile(path.join(context, 'attachments', 'upload.txt'), 'in');
    await writeFile(path.join(context, '.DS_Store'), '');

    expect(await korev.api.listArtifacts(workspace.id)).toEqual([
      '.context/plans/login.md',
      '.context/shot.png',
    ]);
  });

  it('lists no artifacts when .context is missing', async () => {
    const workspace = await createWorkspace();
    await rm(path.join(workspace.path, '.context'), { recursive: true });

    expect(await korev.api.listArtifacts(workspace.id)).toEqual([]);
  });

  it('shows the file menu for a workspace file at its full path', async () => {
    const workspace = await createWorkspace();

    await korev.api.showFileMenu(workspace.id, '.context/plans/login.md');

    expect(showFileMenu).toHaveBeenCalledWith(
      path.join(workspace.path, '.context', 'plans', 'login.md'),
    );
  });

  it('reads an image from a workspace as a data URL', async () => {
    const workspace = await createWorkspace();
    await writeFile(
      path.join(workspace.path, '.context', 'shot.png'),
      Buffer.from(SCREENSHOT_BASE64, 'base64'),
    );

    expect(
      await korev.api.readWorkspaceImage(workspace.id, '.context/shot.png'),
    ).toBe(`data:image/png;base64,${SCREENSHOT_BASE64}`);
  });

  async function userMessages(sessionId: string) {
    return (await korev.api.transcript(sessionId)).flatMap((item) =>
      item.kind === 'user' ? [item.text] : [],
    );
  }

  async function waitForLinkedTurns(workspaces: Workspace[]) {
    for (const workspace of workspaces) {
      await waitUntilCreated(workspace.id);
      await waitForTurn(workspace.sessions[0].id);
    }
    const state = await korev.api.getState();
    return workspaces.map(
      (workspace) => state.workspaces.find((ws) => ws.id === workspace.id)!,
    );
  }

  async function createAcrossRepos(text: string) {
    const acme = await addRepo();
    chosenDirectory = await initRepo('api');
    const api = await addRepo();
    const created = await korev.api.createWorkspaces(
      [acme.id, api.id],
      task(text),
    );
    if (!created.ok) throw new Error(created.message);
    const [lead, member] = created.value;
    return { api, lead, member };
  }

  async function waitForPermission(sessionId: string) {
    let permissionId = '';
    await waitFor(async () => {
      const pending = (await korev.api.transcript(sessionId)).find(
        (item) => item.kind === 'permission',
      );
      permissionId = pending?.id ?? '';
      return Boolean(pending);
    });
    return permissionId;
  }

  it('starts only the lead agent, in plan mode, for a task across repositories', async () => {
    await korev.api.updateSettings({ autoRenameBranches: true });
    const { lead, member } = await createAcrossRepos('Add a note');
    const drafts = (await korev.api.getState()).runtime;
    expect([
      drafts[lead.id].pendingPrompt,
      drafts[member.id].pendingPrompt,
    ]).toEqual(['Add a note', null]);

    await waitUntilCreated(member.id);
    await waitUntilCreated(lead.id);
    await waitForTurn(lead.sessions[0].id);

    const front = (await workspaceState(lead.id)).workspace;
    const back = (await workspaceState(member.id)).workspace;
    expect(front.groupId).not.toBeNull();
    expect(back.groupId).toBe(front.groupId);
    expect([front.branch, back.branch]).toEqual([
      'dev/add-agent-note',
      'dev/add-agent-note',
    ]);
    expect(
      await readFile(path.join(front.path, '.context', 'claude-args'), 'utf8'),
    ).toContain(`--add-dir ${back.path}`);
    expect(front.sessions[0].planMode).toBe(true);
    expect(await userMessages(front.sessions[0].id)).toEqual([
      expect.stringContaining('Read all of them to explore and plan'),
    ]);
    expect(await userMessages(back.sessions[0].id)).toEqual([]);
    expect([front.awaitsLane, back.awaitsLane]).toEqual([false, true]);

    await sendAndWait(back.sessions[0].id, 'Start here');
    expect((await workspaceState(member.id)).workspace.awaitsLane).toBe(false);
  });

  it('sends a lane to the linked workspace of its repository', async () => {
    const { api, lead, member } = await createAcrossRepos('make-plan billing');
    await waitUntilCreated(member.id);
    const permissionId = await waitForPermission(lead.sessions[0].id);

    await korev.api.respondPermission(lead.sessions[0].id, permissionId, {
      allow: true,
      lanes: [{ name: 'Billing API', body: 'Add it.', repoId: api.id }],
    });

    await waitFor(
      async () => (await userMessages(member.sessions[0].id)).length === 2,
    );
    const { workspaces } = await korev.api.getState();
    expect(workspaces.map((ws) => ws.id)).toEqual([lead.id, member.id]);
    const lanePrompt = (await userMessages(member.sessions[0].id)).at(-1);
    expect(lanePrompt).toContain('Implement the Billing API lane');
    expect(lanePrompt).toContain('<plan>\n1. Add the login page\n</plan>');
    expect((await workspaceState(member.id)).workspace.awaitsLane).toBe(false);
  });

  it('sends a lane without a repository to the repository its name matches', async () => {
    const { lead, member } = await createAcrossRepos('make-plan billing');
    await waitUntilCreated(member.id);
    const permissionId = await waitForPermission(lead.sessions[0].id);

    await korev.api.respondPermission(lead.sessions[0].id, permissionId, {
      allow: true,
      lanes: [{ name: 'API', body: 'Add it.' }],
    });

    await waitFor(
      async () => (await userMessages(member.sessions[0].id)).length === 2,
    );
    const { workspaces } = await korev.api.getState();
    expect(workspaces.map((ws) => ws.id)).toEqual([lead.id, member.id]);
  });

  it('stops a linked workspace waiting when the approved plan has no lane for it', async () => {
    const { lead, member } = await createAcrossRepos('make-lanes billing');
    await waitUntilCreated(member.id);
    const permissionId = await waitForPermission(lead.sessions[0].id);

    await korev.api.respondPermission(lead.sessions[0].id, permissionId, {
      allow: true,
    });

    await waitFor(
      async () => !(await workspaceState(member.id)).workspace.awaitsLane,
    );
    expect(await userMessages(member.sessions[0].id)).toEqual([]);
  });

  it('keeps linked workspaces waiting when the approved plan has no Lanes section', async () => {
    const { lead, member } = await createAcrossRepos('make-plan billing');
    await waitUntilCreated(member.id);
    const permissionId = await waitForPermission(lead.sessions[0].id);

    await korev.api.respondPermission(lead.sessions[0].id, permissionId, {
      allow: true,
    });

    expect((await workspaceState(member.id)).workspace.awaitsLane).toBe(true);
  });

  it('starts a new workspace for a second lane in the same repository', async () => {
    const { api, lead, member } = await createAcrossRepos('make-plan billing');
    await waitUntilCreated(member.id);
    const permissionId = await waitForPermission(lead.sessions[0].id);

    await korev.api.respondPermission(lead.sessions[0].id, permissionId, {
      allow: true,
      lanes: [
        { name: 'Billing API', body: 'Add it.', repoId: api.id },
        { name: 'Billing jobs', body: 'Add them.', repoId: api.id },
      ],
    });

    const { workspaces } = await korev.api.getState();
    const added = workspaces.filter(
      (ws) => ws.id !== lead.id && ws.id !== member.id,
    );
    expect(added.map((ws) => [ws.repoId, ws.groupId])).toEqual([
      [api.id, lead.groupId],
    ]);
    await waitFor(
      async () => (await userMessages(member.sessions[0].id)).length === 2,
    );
    await waitFor(
      async () => (await userMessages(added[0].sessions[0].id)).length === 2,
    );
    expect((await userMessages(member.sessions[0].id)).at(-1)).toContain(
      'Implement the Billing API lane',
    );
    expect((await userMessages(added[0].sessions[0].id)).at(-1)).toContain(
      'Implement the Billing jobs lane',
    );
  });

  it('starts a new workspace for a lane whose linked workspace is archived', async () => {
    const { api, lead, member } = await createAcrossRepos('make-plan billing');
    await waitUntilCreated(member.id);
    const permissionId = await waitForPermission(lead.sessions[0].id);
    await korev.api.archiveWorkspace(member.id);

    await korev.api.respondPermission(lead.sessions[0].id, permissionId, {
      allow: true,
      lanes: [{ name: 'Billing API', body: 'Add it.', repoId: api.id }],
    });

    const { workspaces } = await korev.api.getState();
    const lane = workspaces.find(
      (ws) => ws.id !== lead.id && ws.id !== member.id,
    );
    expect(lane?.repoId).toBe(api.id);
    expect(lane?.groupId).toBe(lead.groupId);
  });

  it('starts linked workspaces from the plan in an Ask chat', async () => {
    const acme = await addRepo();
    chosenDirectory = await initRepo('api');
    const api = await addRepo();
    const ask = await askAndWait([acme.id, api.id], 'Plan the change');

    const started = await korev.api.startFromAsk(ask.id);

    if (!started.ok) throw new Error(started.message);
    for (const workspace of started.value) {
      await waitFor(
        async () => (await userMessages(workspace.sessions[0].id)).length === 2,
      );
    }
    const [front, back] = await waitForLinkedTurns(started.value);
    expect(back.groupId).toBe(front.groupId);
    const [question, firstPrompt] = await userMessages(back.sessions[0].id);
    expect(question).toBe('Plan the change');
    expect(firstPrompt).toContain('<plan>\nI added agent-note.txt.\n</plan>');
    expect(
      await readFile(path.join(back.path, '.context', 'claude-args'), 'utf8'),
    ).not.toContain('--resume');
  });

  it('removes the Ask once its conversation is in the new workspace', async () => {
    const repo = await addRepo();
    const ask = await askAndWait([repo.id], 'Where is the README?');

    const started = await korev.api.startFromAsk(ask.id);

    if (!started.ok) throw new Error(started.message);
    const [workspace] = started.value;
    await waitFor(
      async () => (await userMessages(workspace.sessions[0].id)).length === 2,
    );
    expect((await korev.api.getState()).askChats).toEqual([]);
    expect((await userMessages(workspace.sessions[0].id))[0]).toBe(
      'Where is the README?',
    );
  });

  it('keeps the Ask when the worktree cannot be created', async () => {
    const repo = await addRepo();
    const ask = await askAndWait([repo.id], 'Where is the README?');
    const settings = (await korev.api.getState()).settings;
    await mkdir(
      path.join(
        settings.workspacesRoot,
        'acme',
        'implement-your-part-of-the',
        'x',
      ),
      { recursive: true },
    );

    const started = await korev.api.startFromAsk(ask.id);

    if (!started.ok) throw new Error(started.message);
    const { runtime } = await waitUntilCreated(started.value[0].id);
    expect(runtime.status).toBe('failed');
    expect(
      (await korev.api.getState()).askChats.map((entry) => entry.id),
    ).toEqual([ask.id]);
  });

  it('archives a workspace and restores its uncommitted work', async () => {
    const workspace = await createWorkspace();
    await writeFile(path.join(workspace.path, 'draft.txt'), 'wip\n');

    const archived = await korev.api.archiveWorkspace(workspace.id);

    expect(archived.ok).toBe(true);
    expect(existsSync(workspace.path)).toBe(false);
    expect(git(repoPath, 'branch', '--list', workspace.branch)).toContain(
      workspace.branch,
    );

    const restored = await korev.api.restoreWorkspace(workspace.id);

    expect(restored.ok).toBe(true);
    expect(await readFile(path.join(workspace.path, 'draft.txt'), 'utf8')).toBe(
      'wip\n',
    );
  });

  async function usePool(size: number) {
    const repo = await addRepo();
    await korev.api.saveRepoSettings(
      repo.id,
      { worktreePoolSize: size },
      'app',
    );
    return repo;
  }

  function slot(index: number) {
    return path.join(
      home,
      'korev',
      'workspaces',
      'acme',
      '.pool',
      String(index),
    );
  }

  it('reuses a free pool worktree on a new branch from the latest base, keeping only gitignored files', async () => {
    await writeFile(path.join(repoPath, '.gitignore'), '.env\ncache/\n');
    git(repoPath, 'commit', '-q', '-am', 'ignore cache');
    await usePool(1);
    const first = await createWorkspace();
    expect(realpathSync(first.path)).toBe(realpathSync(slot(1)));
    await writeFile(path.join(first.path, 'README.md'), 'changed\n');
    await writeFile(path.join(first.path, 'draft.txt'), 'wip\n');
    await mkdir(path.join(first.path, 'cache'));
    await writeFile(path.join(first.path, 'cache', 'warm.txt'), 'warm\n');
    await writeFile(path.join(first.path, '.context', 'notes.md'), 'old\n');

    expect((await korev.api.archiveWorkspace(first.id)).ok).toBe(true);

    expect(existsSync(slot(1))).toBe(true);
    expect(git(slot(1), 'branch', '--show-current')).toBe('');
    expect(git(repoPath, 'branch', '--list', first.branch)).toContain(
      first.branch,
    );
    await writeFile(path.join(repoPath, 'NEW.md'), 'new\n');
    git(repoPath, 'add', 'NEW.md');
    git(repoPath, 'commit', '-q', '-m', 'new base');

    const second = await createWorkspace();

    expect(realpathSync(second.path)).toBe(realpathSync(slot(1)));
    expect(second.branch).toBe('dev/workspace-2');
    expect(git(second.path, 'branch', '--show-current')).toBe(second.branch);
    expect(git(second.path, 'rev-parse', 'HEAD')).toBe(
      git(repoPath, 'rev-parse', 'main'),
    );
    expect(git(second.path, 'status', '--porcelain')).toBe('');
    expect(existsSync(path.join(second.path, 'draft.txt'))).toBe(false);
    expect(
      await readFile(path.join(second.path, 'cache', 'warm.txt'), 'utf8'),
    ).toBe('warm\n');
    expect(existsSync(path.join(second.path, '.context'))).toBe(true);
    expect(existsSync(path.join(second.path, '.context', 'notes.md'))).toBe(
      false,
    );
  });

  it('deletes the branch of an archived pool workspace and keeps its worktree when set to', async () => {
    await usePool(1);
    await korev.api.updateSettings({ deleteBranchOnArchive: true });
    const workspace = await createWorkspace();

    await korev.api.archiveWorkspace(workspace.id);

    expect(existsSync(slot(1))).toBe(true);
    expect(git(repoPath, 'branch', '--list', workspace.branch)).toBe('');
  });

  it('leaves a pool worktree with uncommitted changes alone and adds a new one', async () => {
    await usePool(2);
    const first = await createWorkspace();
    await korev.api.archiveWorkspace(first.id);
    await writeFile(path.join(slot(1), 'leftover.txt'), 'mine\n');

    const second = await createWorkspace();

    expect(realpathSync(second.path)).toBe(realpathSync(slot(2)));
    expect(await readFile(path.join(slot(1), 'leftover.txt'), 'utf8')).toBe(
      'mine\n',
    );
  });

  it('grows the pool up to its size, then creates worktrees outside it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await usePool(2);

    const first = await createWorkspace();
    const second = await createWorkspace();
    const third = await createWorkspace();

    expect(realpathSync(first.path)).toBe(realpathSync(slot(1)));
    expect(realpathSync(second.path)).toBe(realpathSync(slot(2)));
    expect(third.path).toBe(
      path.join(home, 'korev', 'workspaces', 'acme', third.name),
    );
    expect(git(third.path, 'branch', '--show-current')).toBe(third.branch);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('full'));
    warn.mockRestore();
  });

  it('gives two workspaces created at once their own pool worktrees', async () => {
    const repo = await usePool(2);

    const created = await Promise.all([
      korev.api.createWorkspaces([repo.id], null),
      korev.api.createWorkspaces([repo.id], null),
    ]);

    const paths = await Promise.all(
      created.map(async (result) => {
        if (!result.ok) throw new Error(result.message);
        return (await waitUntilCreated(result.value[0].id)).workspace.path;
      }),
    );
    expect(paths.map((entry) => realpathSync(entry)).sort()).toEqual(
      [realpathSync(slot(1)), realpathSync(slot(2))].sort(),
    );
  });

  it('restores an archived pool workspace into a free pool worktree', async () => {
    await usePool(1);
    const workspace = await createWorkspace();
    await writeFile(path.join(workspace.path, 'draft.txt'), 'wip\n');
    await korev.api.archiveWorkspace(workspace.id);

    expect((await korev.api.restoreWorkspace(workspace.id)).ok).toBe(true);

    const { workspace: restored } = await workspaceState(workspace.id);
    expect(realpathSync(restored.path)).toBe(realpathSync(slot(1)));
    expect(git(restored.path, 'branch', '--show-current')).toBe(
      workspace.branch,
    );
    expect(await readFile(path.join(restored.path, 'draft.txt'), 'utf8')).toBe(
      'wip\n',
    );
  });

  it('restores an archived pool workspace into a new pool worktree when its own is taken', async () => {
    await usePool(2);
    const workspace = await createWorkspace();
    await writeFile(path.join(workspace.path, 'draft.txt'), 'wip\n');
    await korev.api.archiveWorkspace(workspace.id);
    const other = await createWorkspace();
    expect(realpathSync(other.path)).toBe(realpathSync(slot(1)));

    expect((await korev.api.restoreWorkspace(workspace.id)).ok).toBe(true);

    const { workspace: restored } = await workspaceState(workspace.id);
    expect(realpathSync(restored.path)).toBe(realpathSync(slot(2)));
    expect(git(restored.path, 'branch', '--show-current')).toBe(
      workspace.branch,
    );
    expect(await readFile(path.join(restored.path, 'draft.txt'), 'utf8')).toBe(
      'wip\n',
    );
  });

  it('reads files outside the workspace but only writes inside it', async () => {
    const workspace = await createWorkspace();
    await mkdir(path.join(home, '.claude', 'plans'), { recursive: true });
    const plan = path.join(home, '.claude', 'plans', 'crab.md');
    await writeFile(plan, '# Plan\n');

    expect(
      await korev.api.readFile(workspace.id, '~/.claude/plans/crab.md'),
    ).toEqual({ kind: 'text', text: '# Plan\n' });
    expect(await korev.api.readFile(workspace.id, plan)).toEqual({
      kind: 'text',
      text: '# Plan\n',
    });
    expect((await korev.api.writeFile(workspace.id, plan, 'x')).ok).toBe(false);
  });

  it('tells missing files apart from files it cannot show as text', async () => {
    const workspace = await createWorkspace();
    const contextDir = path.join(workspace.path, '.context');
    await mkdir(contextDir, { recursive: true });
    await writeFile(path.join(contextDir, 'big.log'), 'x'.repeat(2_000_000));
    await writeFile(path.join(contextDir, 'doc.pdf'), Buffer.from([37, 0, 80]));

    const read = (file: string) => korev.api.readFile(workspace.id, file);

    expect(await read('.context/big.log')).toEqual({ kind: 'not-text' });
    expect(await read('.context/doc.pdf')).toEqual({ kind: 'not-text' });
    expect(await read('.context')).toEqual({ kind: 'not-text' });
    expect(await read('.context/gone.md')).toEqual({ kind: 'missing' });
  });

  it('copies only the gitignored files that .worktreeinclude names', async () => {
    await mkdir(path.join(repoPath, 'config'));
    await writeFile(path.join(repoPath, 'config', 'app.local.json'), '{}');
    await writeFile(
      path.join(repoPath, '.gitignore'),
      '.env\nconfig/*.local.json\n',
    );
    await writeFile(
      path.join(repoPath, '.worktreeinclude'),
      'config/*.local.json\n',
    );

    const workspace = await createWorkspace();

    expect(
      existsSync(path.join(workspace.path, 'config', 'app.local.json')),
    ).toBe(true);
    expect(existsSync(path.join(workspace.path, '.env'))).toBe(false);
  });

  it('copies the gitignored files listed in the repository settings', async () => {
    await mkdir(path.join(repoPath, 'config'));
    await writeFile(path.join(repoPath, 'config', 'app.local.json'), '{}');
    await writeFile(
      path.join(repoPath, '.gitignore'),
      '.env\nconfig/*.local.json\n',
    );
    await korev.api.saveRepoSettings(
      (await addRepo()).id,
      { fileIncludeGlobs: 'config/*.local.json' },
      'app',
    );

    const workspace = await createWorkspace();

    expect(
      existsSync(path.join(workspace.path, 'config', 'app.local.json')),
    ).toBe(true);
    expect(existsSync(path.join(workspace.path, '.env'))).toBe(false);
  });

  it('checks out an existing branch instead of creating one', async () => {
    git(repoPath, 'branch', 'feature/login');

    const workspace = await createWorkspace(null, {
      kind: 'branch',
      branch: 'feature/login',
    });

    expect(workspace).toMatchObject({ name: 'login', branch: 'feature/login' });
    expect(git(workspace.path, 'branch', '--show-current')).toBe(
      'feature/login',
    );
  });

  it('adopts the worktree that already has the branch checked out', async () => {
    const elsewhere = path.join(home, 'elsewhere');
    git(repoPath, 'worktree', 'add', elsewhere, '-b', 'feature/login');
    await writeFile(path.join(repoPath, '.gitignore'), '.env\n');
    await writeFile(path.join(repoPath, '.env'), 'FROM=main\n');
    await writeFile(path.join(elsewhere, '.env'), 'FROM=mine\n');
    await writeFile(path.join(elsewhere, 'draft.txt'), 'wip\n');

    const workspace = await createWorkspace(null, {
      kind: 'branch',
      branch: 'feature/login',
    });

    const { runtime } = await workspaceState(workspace.id);
    expect(runtime.status).toBe('idle');
    expect(workspace.path).toBe(realpathSync(elsewhere));
    expect(await readFile(path.join(elsewhere, 'draft.txt'), 'utf8')).toBe(
      'wip\n',
    );
    expect(await readFile(path.join(elsewhere, '.env'), 'utf8')).toBe(
      'FROM=mine\n',
    );
  });

  it('adopts the worktree that already has the PR branch checked out', async () => {
    const elsewhere = path.join(home, 'elsewhere');
    git(repoPath, 'worktree', 'add', elsewhere, '-b', 'feature/login');

    const workspace = await createWorkspace(null, {
      kind: 'pr',
      number: 7,
      branch: 'feature/login',
      baseBranch: 'main',
    });

    const { runtime } = await workspaceState(workspace.id);
    expect(runtime.status).toBe('idle');
    expect(workspace).toMatchObject({
      path: realpathSync(elsewhere),
      branch: 'feature/login',
    });
  });

  it('does not adopt the main checkout', async () => {
    const workspace = await createWorkspace(null, {
      kind: 'branch',
      branch: git(repoPath, 'branch', '--show-current'),
    });

    const { runtime } = await workspaceState(workspace.id);
    expect(runtime.status).toBe('failed');
    expect(workspace.path).not.toBe(repoPath);
  });

  it('creates a workspace in a repo with no commits and pushes its first commit', async () => {
    const origin = path.join(home, 'empty-origin.git');
    const empty = path.join(home, 'empty');
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
    execFileSync('git', ['init', '-q', '-b', 'main', empty]);
    git(empty, 'config', 'user.email', 'dev@example.com');
    git(empty, 'config', 'user.name', 'Dev');
    git(empty, 'config', 'commit.gpgsign', 'false');
    git(empty, 'remote', 'add', 'origin', origin);
    chosenDirectory = empty;

    const workspace = await createWorkspace();

    const { runtime } = await workspaceState(workspace.id);
    expect(runtime.status).toBe('idle');
    expect(git(workspace.path, 'rev-parse', 'HEAD')).toBe(
      git(origin, 'rev-parse', 'main'),
    );
  });

  it('names the workspace and branch after the issue it starts from', async () => {
    const workspace = await createWorkspace(null, {
      kind: 'issue',
      number: 12,
      title: 'Fix the login bug!',
    });

    expect(workspace).toMatchObject({
      name: '12-fix-the-login-bug',
      branch: 'dev/12-fix-the-login-bug',
    });
  });

  it('refuses a branch, PR or issue source for several repositories', async () => {
    const repo = await addRepo();
    chosenDirectory = await initRepo('web');
    const other = await addRepo();

    const created = await korev.api.createWorkspaces(
      [repo.id, other.id],
      null,
      {
        kind: 'branch',
        branch: 'main',
      },
    );

    expect(created.ok).toBe(false);
  });

  it('answers a plan in an Ask chat itself, so the chat ends and the plan can start workspaces', async () => {
    const repo = await addRepo();
    const askDir = path.join(home, 'korev', 'workspaces', 'acme', '.ask');

    const ask = await askAndWait([repo.id], 'make-plan for the login page');

    const items = await korev.api.transcript(ask.session.id);
    expect(items.some((item) => item.kind === 'permission')).toBe(false);
    expect(
      await readFile(path.join(askDir, '.context', 'plan-answer'), 'utf8'),
    ).toContain('"behavior":"deny"');
    const started = await korev.api.startFromAsk(ask.id);
    expect(started.ok).toBe(true);
  });

  it('reads a script terminal for the phone but never a shell', async () => {
    const workspace = await createWorkspace();
    await korev.api.saveRepoSettings(
      workspace.repoId,
      {
        runScripts: [
          { id: 'dev', command: 'npm run dev', cwd: null, isDefault: true },
        ],
      },
      'app',
    );
    const shellRef = `${workspace.id}:shell`;
    await korev.api.openTerminal(shellRef, workspace.id, 'shell', {
      cols: 80,
      rows: 24,
    });
    ptyOutputs.at(-1)!('secret');
    await korev.api.startScript(workspace.id, 'run');
    ptyOutputs.at(-1)!('ready on :3000');

    expect(await korev.api.scriptOutput(workspace.id, 'run')).toBe(
      'ready on :3000',
    );
    expect(
      await korev.api.scriptOutput(workspace.id, 'shell' as ScriptKind),
    ).toBeNull();
    await korev.api.stopScript(workspace.id, 'shell');
    expect((await korev.api.getState()).runningTerminals).toContain(shellRef);
  });

  it('keeps the workspace working when its setup script finishes during a turn', async () => {
    const repo = await addRepo();
    await korev.api.saveRepoSettings(repo.id, { setup: 'npm ci' }, 'app');
    ptyExits.length = 0;
    const created = await korev.api.createWorkspaces([repo.id], {
      text: 'hold-turn',
      agent: 'claude',
      model: 'claude-sonnet-5-5',
      effort: 'high',
      planMode: false,
      fast: false,
    });
    if (!created.ok) throw new Error(created.message);
    const [workspace] = created.value;
    const [session] = workspace.sessions;
    await waitFor(async () =>
      (await korev.api.getState()).runningSessions.includes(session.id),
    );

    ptyExits[0]({ exitCode: 0 });

    await waitFor(
      async () =>
        (await workspaceState(workspace.id)).runtime.status !== 'setting-up',
    );
    expect((await workspaceState(workspace.id)).runtime.status).toBe('working');
    await korev.api.stop(session.id);
  });

  it('keeps the workspace working when its setup script fails during a turn', async () => {
    const repo = await addRepo();
    await korev.api.saveRepoSettings(repo.id, { setup: 'npm ci' }, 'app');
    ptyExits.length = 0;
    const created = await korev.api.createWorkspaces([repo.id], {
      text: 'hold-turn',
      agent: 'claude',
      model: 'claude-sonnet-5-5',
      effort: 'high',
      planMode: false,
      fast: false,
    });
    if (!created.ok) throw new Error(created.message);
    const [workspace] = created.value;
    const [session] = workspace.sessions;
    await waitFor(async () =>
      (await korev.api.getState()).runningSessions.includes(session.id),
    );

    ptyExits[0]({ exitCode: 1 });

    await waitFor(
      async () =>
        (await workspaceState(workspace.id)).runtime.status !== 'setting-up',
    );
    const { runtime } = await workspaceState(workspace.id);
    expect(runtime.status).toBe('working');
    expect(runtime.setupError).toBe('Setup script failed (exit 1)');
    await korev.api.stop(session.id);
  });

  it('waits for the user to approve a tool call when approvals are on', async () => {
    await korev.api.updateSettings({ toolApprovals: true });
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    await korev.api.send(session.id, {
      text: 'needs-approval',
      agent: 'claude',
      model: 'claude-sonnet-5-5',
      effort: 'high',
      planMode: false,
      fast: false,
    });
    let permissionId = '';
    await waitFor(async () => {
      const pending = (await korev.api.transcript(session.id)).find(
        (item) => item.kind === 'permission',
      );
      permissionId = pending?.id ?? '';
      return Boolean(pending);
    });
    const waitingState = await korev.api.getState();
    expect(waitingState.runtime[workspace.id].status).toBe('waiting');
    expect(waitingState.waitingSessions).toEqual([session.id]);

    expect(
      await korev.api.respondPermission(session.id, permissionId, {
        allow: true,
      }),
    ).toEqual({ ok: true, value: undefined });
    expect((await korev.api.getState()).waitingSessions).toEqual([]);
    await waitFor(
      async () => (await korev.api.getState()).runningSessions.length === 0,
    );

    expect(existsSync(path.join(workspace.path, 'approved.txt'))).toBe(true);
    expect(
      (await korev.api.transcript(session.id)).find(
        (item) => item.id === permissionId,
      ),
    ).toMatchObject({
      kind: 'permission',
      tool: 'Bash',
      summary: 'touch approved.txt',
      status: 'allowed',
    });
  });

  it('stops waiting for the user when the agent withdraws its tool call request', async () => {
    await korev.api.updateSettings({ toolApprovals: true });
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    await korev.api.send(session.id, {
      text: 'withdrawn-approval',
      agent: 'claude',
      model: 'claude-sonnet-5-5',
      effort: 'high',
      planMode: false,
      fast: false,
    });
    await waitFor(async () =>
      (await korev.api.transcript(session.id)).some(
        (item) => item.kind === 'permission' && item.status === 'expired',
      ),
    );

    const state = await korev.api.getState();
    expect(state.waitingSessions).toEqual([]);
    expect(state.runningSessions).toEqual([session.id]);
    expect(state.runtime[workspace.id].status).toBe('working');
    await korev.api.stop(session.id);
  });

  it('still takes approvals after a background task ends the first result', async () => {
    await korev.api.updateSettings({ toolApprovals: true });
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    await korev.api.send(session.id, {
      text: 'background-approval',
      agent: 'claude',
      model: 'claude-sonnet-5-5',
      effort: 'high',
      planMode: false,
      fast: false,
    });
    let permissionId = '';
    await waitFor(async () => {
      const pending = (await korev.api.transcript(session.id)).find(
        (item) => item.kind === 'permission',
      );
      permissionId = pending?.id ?? '';
      return Boolean(pending);
    });

    await korev.api.respondPermission(session.id, permissionId, {
      allow: true,
    });
    await waitFor(
      async () => (await korev.api.getState()).runningSessions.length === 0,
    );

    expect(existsSync(path.join(workspace.path, 'approved.txt'))).toBe(true);
  });

  it('saves a Claude plan under a name taken from its heading', async () => {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    await korev.api.send(session.id, {
      ...task('make-lanes billing'),
      planMode: true,
    });

    const saved = path.join(workspace.path, '.context', 'plans', 'billing.md');
    await waitFor(async () => existsSync(saved));
    expect(await readFile(saved, 'utf8')).toContain('### acme-web');
  });

  it('leaves plan mode once the user approves the plan', async () => {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    await korev.api.send(session.id, {
      text: 'make-plan for the login page',
      agent: 'claude',
      model: 'claude-sonnet-5-5',
      effort: 'high',
      planMode: true,
      fast: false,
    });
    let permissionId = '';
    await waitFor(async () => {
      const pending = (await korev.api.transcript(session.id)).find(
        (item) => item.kind === 'permission',
      );
      permissionId = pending?.id ?? '';
      return Boolean(pending);
    });
    const planning = await workspaceState(workspace.id);
    expect(planning.workspace.sessions[0].planMode).toBe(true);

    await korev.api.respondPermission(session.id, permissionId, {
      allow: true,
    });

    const approved = await workspaceState(workspace.id);
    expect(approved.workspace.sessions[0].planMode).toBe(false);
  });

  async function holdTurn() {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    const context = path.join(workspace.path, '.context');
    await mkdir(context, { recursive: true });
    await korev.api.send(session.id, task('hold-turn'));
    await waitFor(async () => existsSync(path.join(context, 'claude-args')));
    return { session, steered: path.join(context, 'steered') };
  }

  async function queuedMessages(sessionId: string) {
    return (await korev.api.transcript(sessionId)).filter(
      (item) => item.kind === 'user' && item.queued,
    );
  }

  it('queues a message sent while Claude Code works', async () => {
    const { session } = await holdTurn();

    await korev.api.send(session.id, task('Also add tests'));

    expect(await queuedMessages(session.id)).toMatchObject([
      { text: 'Also add tests' },
    ]);
    await korev.api.stop(session.id);
  });

  it('starts no queued message in a question you archive', async () => {
    const { id, session } = await korev.api.createAskChat([]);
    const isRunning = async () =>
      (await korev.api.getState()).runningSessions.includes(session.id);
    await korev.api.send(session.id, task('hold-turn'));
    await waitFor(isRunning);
    await korev.api.send(session.id, task('Also add tests'));

    await korev.api.archiveAskChat(id);
    await waitFor(async () => !(await isRunning()));
    await settle();

    expect(await isRunning()).toBe(false);
    expect(await queuedMessages(session.id)).toMatchObject([
      { text: 'Also add tests' },
    ]);
  });

  it('keeps a queued message queued when Korev shuts down', async () => {
    const { session } = await holdTurn();
    await korev.api.send(session.id, task('Also add tests'));

    await korev.shutdown();
    await settle();

    expect(await queuedMessages(session.id)).toMatchObject([
      { text: 'Also add tests' },
    ]);
  });

  it('steers the running agent with a queued message sent now', async () => {
    const { session, steered } = await holdTurn();
    await korev.api.send(session.id, task('Also add tests'));
    const [queued] = await queuedMessages(session.id);

    const sent = await korev.api.sendQueuedNow(session.id, queued.id);

    expect(sent.ok).toBe(true);
    await waitFor(async () => existsSync(steered));
    expect(await readFile(steered, 'utf8')).toContain('Also add tests');
    expect(await queuedMessages(session.id)).toEqual([]);
    expect((await userMessages(session.id)).at(-1)).toBe('Also add tests');
  });

  it('steers the running agent when queuing is off', async () => {
    await korev.api.updateSettings({ queueWhileRunning: false });
    const { session, steered } = await holdTurn();

    await korev.api.send(session.id, task('Also add tests'));

    await waitFor(async () => existsSync(steered));
    expect(await queuedMessages(session.id)).toEqual([]);
  });

  it('marks a message as unread until the agent reads it', async () => {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    const context = path.join(workspace.path, '.context');
    await mkdir(context, { recursive: true });
    const report = async () =>
      (await korev.api.transcript(session.id)).find(
        (item) => item.kind === 'user' && item.text === 'The worker is done',
      );
    await korev.api.send(session.id, task('read-later'));
    await waitFor(async () => existsSync(path.join(context, 'claude-args')));

    await korev.api.send(session.id, {
      ...task('The worker is done'),
      fromKorev: true,
    });
    expect(await report()).toMatchObject({ unread: true });

    await writeFile(path.join(context, 'read-now'), '');
    await waitFor(async () => {
      const item = await report();
      return item?.kind === 'user' && !item.unread;
    });
    expect((await korev.api.getState()).runningSessions).toContain(session.id);
    await korev.api.stop(session.id);
  });

  async function waitInBackground() {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    const context = path.join(workspace.path, '.context');
    await mkdir(context, { recursive: true });
    await korev.api.send(session.id, task('wait-in-background'));
    await waitFor(async () => existsSync(path.join(context, 'claude-args')));
    return {
      session,
      steered: path.join(context, 'steered'),
      reply: () => writeFile(path.join(context, 'reply-now'), ''),
    };
  }

  it('sends a queued message once the agent only waits for a background task', async () => {
    const { session, steered, reply } = await waitInBackground();
    await korev.api.send(session.id, task('Also add tests'));
    expect(await queuedMessages(session.id)).toHaveLength(1);

    await reply();

    await waitFor(async () => existsSync(steered));
    expect(await readFile(steered, 'utf8')).toContain('Also add tests');
    expect(await queuedMessages(session.id)).toEqual([]);
    expect(
      (await userMessages(session.id)).filter(
        (text) => text === 'Also add tests',
      ),
    ).toHaveLength(1);
  });

  it('does not queue a message while the agent only waits for a background task', async () => {
    const { session, steered, reply } = await waitInBackground();
    await reply();
    await waitFor(async () =>
      (await korev.api.transcript(session.id)).some(
        (item) => item.kind === 'result',
      ),
    );

    await korev.api.send(session.id, task('Also add tests'));

    await waitFor(async () => existsSync(steered));
    expect(await readFile(steered, 'utf8')).toContain('Also add tests');
  });

  it('shows that the agent only waits for a background task, also after it answers', async () => {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    const shownState = () =>
      emit.mock.calls.findLast(([event]) => event === 'state')?.[1] as AppState;
    const onlyWaits = async () =>
      Boolean(shownState().backgroundSessions?.includes(session.id));
    await korev.api.send(session.id, task('answer-in-background'));
    await waitFor(onlyWaits);

    await korev.api.send(session.id, task('Are you done?'));
    await waitFor(async () =>
      (await korev.api.transcript(session.id)).some(
        (item) => item.kind === 'assistant' && item.text === 'Still waiting.',
      ),
    );
    await waitFor(onlyWaits);

    await korev.api.send(session.id, task('Finish'));
    await waitFor(async () => !shownState().runningSessions.length);
    expect(shownState().backgroundSessions).toEqual([]);
  });

  it('removes a queued message', async () => {
    const { session } = await holdTurn();
    await korev.api.send(session.id, task('Also add tests'));
    const [queued] = await queuedMessages(session.id);

    await korev.api.removeQueued(session.id, queued.id);

    expect(await userMessages(session.id)).not.toContain('Also add tests');
    expect(emit).toHaveBeenCalledWith('chat', {
      sessionId: session.id,
      item: queued,
      removed: true,
    });
    await korev.api.stop(session.id);
  });

  it('sends a message typed while a plan waits as feedback on the plan', async () => {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    await korev.api.send(session.id, {
      ...task('make-plan for the login page'),
      planMode: true,
    });
    await waitFor(async () =>
      (await korev.api.transcript(session.id)).some(
        (item) => item.kind === 'permission',
      ),
    );
    await mkdir(path.join(workspace.path, '.context'), { recursive: true });

    await korev.api.send(session.id, {
      ...task('Split step 2'),
      planMode: true,
    });

    const answer = path.join(workspace.path, '.context', 'plan-answer');
    await waitFor(async () => existsSync(answer));
    expect(await readFile(answer, 'utf8')).toContain('Split step 2');
    const items = await korev.api.transcript(session.id);
    expect(items.find((item) => item.kind === 'permission')).toMatchObject({
      status: 'denied',
    });
    expect(await userMessages(session.id)).toContain('Split step 2');
    const { workspace: after } = await workspaceState(workspace.id);
    expect(after.sessions[0].planMode).toBe(true);
  });

  it('answers a waiting question with the picks and the typed reply', async () => {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    await korev.api.send(session.id, task('ask-two-questions'));
    await waitFor(async () =>
      (await korev.api.transcript(session.id)).some(
        (item) => item.kind === 'permission',
      ),
    );
    await mkdir(path.join(workspace.path, '.context'), { recursive: true });

    await korev.api.send(session.id, {
      ...task('Only smoke tests'),
      answers: { 'Which database?': ['Postgres'] },
    });

    const answer = path.join(workspace.path, '.context', 'question-answer');
    await waitFor(async () => existsSync(answer));
    const written = await readFile(answer, 'utf8');
    expect(written).toContain('"Which database?":"Postgres"');
    expect(written).toContain('"Which tests?":"Only smoke tests"');
    expect(await userMessages(session.id)).toContain('Only smoke tests');
  });

  it('keeps a question open for the user when another agent sends a message', async () => {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    const question = async () =>
      (await korev.api.transcript(session.id)).find(
        (item) => item.kind === 'permission',
      );
    await korev.api.send(session.id, task('ask-two-questions'));
    await waitFor(async () => Boolean(await question()));

    await korev.api.send(session.id, {
      ...task('The worker is done'),
      fromKorev: true,
    });

    expect(await question()).toMatchObject({ status: 'pending' });
    expect(await userMessages(session.id)).toContain('The worker is done');
    await korev.api.stop(session.id);
  });

  it('answers a waiting question with the picks alone when the message is empty', async () => {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    await korev.api.send(session.id, task('ask-two-questions'));
    await waitFor(async () =>
      (await korev.api.transcript(session.id)).some(
        (item) => item.kind === 'permission',
      ),
    );
    await mkdir(path.join(workspace.path, '.context'), { recursive: true });

    await korev.api.send(session.id, {
      ...task(''),
      answers: {
        'Which database?': ['SQLite'],
        'Which tests?': ['Unit', 'E2E'],
      },
    });

    const answer = path.join(workspace.path, '.context', 'question-answer');
    await waitFor(async () => existsSync(answer));
    const written = await readFile(answer, 'utf8');
    expect(written).toContain('"Which database?":"SQLite"');
    expect(written).toContain('"Which tests?":"Unit, E2E"');
    expect(await userMessages(session.id)).toEqual(['ask-two-questions']);
  });

  it('announces a waiting question and answers it with the option spoken back', async () => {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    await korev.api.send(session.id, task('ask-two-questions'));
    await waitFor(async () =>
      emit.mock.calls.some(([event]) => event === 'announce'),
    );
    await mkdir(path.join(workspace.path, '.context'), { recursive: true });

    await korev.api.runVoiceCommand('Korev, option two');

    expect(emit).toHaveBeenCalledWith('announce', {
      workspaceId: workspace.id,
      text: expect.stringContaining(
        'asks: Which database? Option 1, Postgres.',
      ),
    });
    const answer = path.join(workspace.path, '.context', 'question-answer');
    await waitFor(async () => existsSync(answer));
    expect(await readFile(answer, 'utf8')).toContain(
      '"Which database?":"SQLite"',
    );
  });

  it('splits the approved plan into a linked unattended workspace for each lane', async () => {
    const origin = await createWorkspace();
    const [session] = origin.sessions;
    await korev.api.send(session.id, {
      ...task('make-plan for the settings page'),
      planMode: true,
    });
    let permissionId = '';
    await waitFor(async () => {
      const pending = (await korev.api.transcript(session.id)).find(
        (item) => item.kind === 'permission',
      );
      permissionId = pending?.id ?? '';
      return Boolean(pending);
    });

    await korev.api.renameWorkspace(origin.id, 'Settings page');
    await korev.api.respondPermission(session.id, permissionId, {
      allow: true,
      lanes: [
        { name: 'Settings API', body: 'Add the endpoint.' },
        { name: 'ui', body: 'Build the page.' },
      ],
      unattended: true,
    });

    const created = (await korev.api.getState()).workspaces;
    for (const lane of created.filter((ws) => ws.id !== origin.id)) {
      await waitFor(
        async () => (await userMessages(lane.sessions[0].id)).length === 2,
      );
    }
    const { workspaces } = await korev.api.getState();
    const [api, ui] = workspaces.filter((ws) => ws.id !== origin.id);
    const groupId = workspaces.find((ws) => ws.id === origin.id)!.groupId;
    expect(groupId).not.toBeNull();
    expect([api.groupId, ui.groupId]).toEqual([groupId, groupId]);
    const folderId = workspaces.find((ws) => ws.id === origin.id)!.folderId;
    expect(workspaces.find((ws) => ws.id === origin.id)!.coordinatesLanes).toBe(
      true,
    );
    expect((await korev.api.getState()).workspaceFolders).toEqual([
      {
        id: folderId,
        repoId: origin.repoId,
        name: 'Settings page',
        forLanes: true,
      },
    ]);
    expect([api.folderId, ui.folderId]).toEqual([folderId, folderId]);
    expect([api.workflow, ui.workflow]).toEqual([
      expect.objectContaining({
        armed: true,
        builderSessionId: api.sessions[0].id,
      }),
      expect.objectContaining({
        armed: true,
        builderSessionId: ui.sessions[0].id,
      }),
    ]);
    expect([api.unattended, ui.unattended]).toEqual([true, true]);
    expect(workspaces.find((ws) => ws.id === origin.id)!.unattended).toBe(
      undefined,
    );
    expect([api.branch, ui.branch]).toEqual(['dev/settings-api', 'dev/ui']);
    expect([api.repoId, api.baseBranch]).toEqual([origin.repoId, 'main']);
    const apiPrompt = (await userMessages(api.sessions[0].id)).at(-1);
    expect(apiPrompt).toContain('Implement the Settings API lane');
    expect(apiPrompt).toContain('<plan>\n1. Add the login page\n</plan>');
    expect(
      await readFile(path.join(origin.path, '.context', 'plan-answer'), 'utf8'),
    ).toContain('Do not build any lane here');
  });

  async function coordinateTwoLanes() {
    const coordinator = await createWorkspace();
    const [session] = coordinator.sessions;
    await korev.api.send(session.id, {
      ...task('make-plan for the settings page'),
      planMode: true,
    });
    await korev.api.respondPermission(
      session.id,
      await waitForPermission(session.id),
      {
        allow: true,
        lanes: [
          { name: 'api', body: 'Add the endpoint.' },
          { name: 'ui', body: 'Build the page.' },
        ],
      },
    );
    const lanes = (await korev.api.getState()).workspaces.filter(
      (ws) => ws.id !== coordinator.id,
    );
    await waitFor(async () => {
      const { runtime, runningSessions } = await korev.api.getState();
      const finished = lanes.every(({ id }) => runtime[id].lastTurn);
      return finished && runningSessions.length === 0;
    });
    return { coordinator, lanes };
  }

  it('archives the coordinator once its last lane is archived', async () => {
    await korev.api.updateSettings({ archiveOnMerge: true });
    const { coordinator, lanes } = await coordinateTwoLanes();

    await korev.api.archiveWorkspace(lanes[0].id);
    expect(
      (await workspaceState(coordinator.id)).workspace.archivedAt,
    ).toBeNull();

    await korev.api.archiveWorkspace(lanes[1].id);
    expect(
      (await workspaceState(coordinator.id)).workspace.archivedAt,
    ).not.toBeNull();
  });

  it('keeps the coordinator when archive on merge is off', async () => {
    await korev.api.updateSettings({ archiveOnMerge: false });
    const { coordinator, lanes } = await coordinateTwoLanes();

    for (const lane of lanes) await korev.api.archiveWorkspace(lane.id);

    expect(
      (await workspaceState(coordinator.id)).workspace.archivedAt,
    ).toBeNull();
  });

  it('archives a whole mission and reopens what was archived with it', async () => {
    const { coordinator, lanes } = await coordinateTwoLanes();
    const [released, lane] = lanes;
    await korev.api.archiveWorkspace(released.id);
    const all = [coordinator.id, released.id, lane.id];
    const archived = async () =>
      (await korev.api.getState()).workspaces
        .filter((ws) => all.includes(ws.id) && ws.archivedAt)
        .map((ws) => ws.id);

    expect(await korev.api.archiveMission(all)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(await archived()).toHaveLength(3);

    expect(await korev.api.restoreMission(all)).toMatchObject({ ok: true });
    expect(await archived()).toEqual([released.id]);
  });

  it('reopens a mission whose workspaces were archived one at a time', async () => {
    const { coordinator, lanes } = await coordinateTwoLanes();
    const all = [coordinator.id, ...lanes.map((lane) => lane.id)];
    for (const id of all) await korev.api.archiveWorkspace(id);

    expect(await korev.api.restoreMission(all)).toMatchObject({ ok: true });

    const { workspaces } = await korev.api.getState();
    expect(workspaces.filter((ws) => ws.archivedAt)).toEqual([]);
  });

  it('reopens a whole mission after its archive failed halfway', async () => {
    const { coordinator, lanes } = await coordinateTwoLanes();
    const [first, blocked] = lanes;
    const nested = path.join(blocked.path, 'nested');
    execFileSync('git', ['worktree', 'add', '-b', 'nested', nested], {
      cwd: blocked.path,
    });
    const unsaved = path.join(nested, 'unsaved.txt');
    await writeFile(unsaved, 'work');
    const all = [coordinator.id, first.id, blocked.id];
    const archived = async () =>
      (await korev.api.getState()).workspaces
        .filter((ws) => ws.archivedAt)
        .map((ws) => ws.id);

    expect(await korev.api.archiveMission(all)).toMatchObject({ ok: false });
    expect(await archived()).not.toContain(blocked.id);

    await rm(unsaved);
    expect(await korev.api.archiveMission(all)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(await archived()).toHaveLength(3);

    expect(await korev.api.restoreMission(all)).toMatchObject({ ok: true });
    expect(await archived()).toEqual([]);
  });

  it('reviews the build of an approved plan in an Agent review chat', async () => {
    await mkdir(path.join(repoPath, '.korev'));
    await writeFile(
      path.join(repoPath, '.korev', 'settings.local.toml'),
      '[workflow]\nagent_review = true\n',
    );
    const origin = await createWorkspace();
    const [session] = origin.sessions;
    await korev.api.send(session.id, {
      ...task('make-plan for the settings page'),
      planMode: true,
    });
    let permissionId = '';
    await waitFor(async () => {
      const pending = (await korev.api.transcript(session.id)).find(
        (item) => item.kind === 'permission',
      );
      permissionId = pending?.id ?? '';
      return Boolean(pending);
    });
    await korev.api.respondPermission(session.id, permissionId, {
      allow: true,
    });
    await waitFor(
      async () => (await korev.api.getState()).runningSessions.length === 0,
    );
    notify.mockClear();
    windowFocused = false;

    await sendAndWait(session.id, 'build it');
    await waitFor(async () => {
      const ws = (await korev.api.getState()).workspaces[0];
      return ws.workflow?.reason?.code === 'clean';
    });

    const { workspaces, runtime } = await korev.api.getState();
    const { workflow, sessions } = workspaces[0];
    const review = sessions.find((s) => s.id === workflow?.reviewSessionId);
    expect(review?.title).toBe('Agent review');
    expect(workflow).toMatchObject({ stage: 'idle', armed: false, round: 1 });
    expect(runtime[origin.id].unread).toBe(true);
    expect(notify.mock.calls.map(([notice]) => notice.body)).toEqual([
      origin.name,
      `${origin.name}: Agent review: no blocking findings`,
    ]);
  });

  it('approves a Codex plan and splits off its lanes', async () => {
    const origin = await createWorkspace();
    const [session] = origin.sessions;
    const codex = {
      ...task('make-plan for the settings page'),
      agent: 'codex' as const,
      model: 'gpt-6.1-sol',
      planMode: true,
    };
    await korev.api.updateSession(session.id, codex);
    await korev.api.send(session.id, codex);
    await waitFor(
      async () => (await korev.api.getState()).runningSessions.length === 0,
    );

    const approved = await korev.api.approvePlan(session.id, [
      { name: 'api', body: 'Add the endpoint.' },
      { name: 'ui', body: 'Build the page.' },
    ]);

    expect(approved).toEqual({ ok: true, value: undefined });
    await waitFor(async () => (await userMessages(session.id)).length === 2);
    await waitForTurn(session.id);
    const { workspaces } = await korev.api.getState();
    const lanes = workspaces.filter((ws) => ws.id !== origin.id);
    const updated = workspaces.find((ws) => ws.id === origin.id)!;
    expect(lanes.map((lane) => lane.branch)).toEqual(['dev/api', 'dev/ui']);
    expect(lanes[1].groupId).toBe(updated.groupId);
    expect(updated.sessions[0].planMode).toBe(false);
    const prompt = await readFile(
      path.join(origin.path, '.context', 'codex-prompt'),
      'utf8',
    );
    expect(prompt).not.toContain('Implement the plan.');
    expect(prompt).toContain('You coordinate the lanes');
    expect(
      await readFile(
        path.join(origin.path, '.context', 'plans', 'settings.md'),
        'utf8',
      ),
    ).toContain('### api');
  });

  it('approves a finished opencode plan and resumes its session', async () => {
    const origin = await createWorkspace();
    const [session] = origin.sessions;
    const opencode = {
      ...task('make-plan for the settings page'),
      agent: 'opencode' as const,
      model: 'opencode/fake-free',
      planMode: true,
    };
    await korev.api.updateSession(session.id, opencode);
    await korev.api.send(session.id, opencode);
    await waitFor(
      async () => (await korev.api.getState()).runningSessions.length === 0,
    );
    const contextFile = (name: string) =>
      readFile(path.join(origin.path, '.context', name), 'utf8');
    expect(await contextFile('opencode-args')).toContain('--agent plan');

    const approved = await korev.api.approvePlan(session.id, []);

    expect(approved).toEqual({ ok: true, value: undefined });
    await waitFor(async () => (await userMessages(session.id)).length === 2);
    await waitForTurn(session.id);
    expect(await contextFile('opencode-prompt')).toContain(
      'Implement the plan.',
    );
    const approvedOrigin = (await korev.api.getState()).workspaces.find(
      (ws) => ws.id === origin.id,
    );
    expect(approvedOrigin?.coordinatesLanes).toBe(false);
    const args = await contextFile('opencode-args');
    expect(args).toContain('--session ses_fake');
    expect(args).not.toContain('--agent plan');
  });

  it('approves a finished Antigravity plan and resumes its conversation', async () => {
    const origin = await createWorkspace();
    const [session] = origin.sessions;
    const antigravity = {
      ...task('make-plan for the settings page'),
      agent: 'antigravity' as const,
      model: 'gemini-fake',
      planMode: true,
    };
    await korev.api.updateSession(session.id, antigravity);
    await korev.api.send(session.id, antigravity);
    await waitFor(
      async () => (await korev.api.getState()).runningSessions.length === 0,
    );
    const contextFile = (name: string) =>
      readFile(path.join(origin.path, '.context', name), 'utf8');
    expect(await contextFile('agy-args')).toContain('--mode plan');
    expect(JSON.parse(await contextFile('agy-prompt'))).toMatchObject({
      event: 'user',
      message: { content: expect.stringContaining('make-plan') },
    });

    const approved = await korev.api.approvePlan(session.id, []);

    expect(approved).toEqual({ ok: true, value: undefined });
    await waitFor(async () => (await userMessages(session.id)).length === 2);
    await waitForTurn(session.id);
    expect(await contextFile('agy-prompt')).toContain('Implement the plan.');
    const args = await contextFile('agy-args');
    expect(args).toContain('--conversation conv_fake');
    expect(args).toContain('--dangerously-skip-permissions');
  });

  it('hands a Claude plan off to a new tab that implements it', async () => {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    await korev.api.send(session.id, {
      ...task('make-plan for the login page'),
      planMode: true,
    });
    await waitFor(async () =>
      (await korev.api.transcript(session.id)).some(
        (item) => item.kind === 'permission',
      ),
    );

    const handoff = await korev.api.handoffPlan(session.id);

    if (!handoff.ok) throw new Error(handoff.message);
    const { workspace: after } = await workspaceState(workspace.id);
    expect(after.sessions.map((entry) => entry.id)).toEqual([
      session.id,
      handoff.value,
    ]);
    expect(after.sessions[1]).toMatchObject({
      planMode: false,
      pendingPlan: { plan: '1. Add the login page', from: session.title },
    });
    expect(await userMessages(handoff.value)).toEqual([]);
    const card = (await korev.api.transcript(session.id)).find(
      (item) => item.kind === 'permission',
    );
    expect(card).toMatchObject({ status: 'handed-off' });
    const answerFile = path.join(workspace.path, '.context', 'plan-answer');
    await waitFor(async () => existsSync(answerFile));
    expect(await readFile(answerFile, 'utf8')).toContain('"behavior":"deny"');
  });

  it('hands a finished Codex plan off to a new tab', async () => {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    const codex = {
      ...task('make-plan for the settings page'),
      agent: 'codex' as const,
      model: 'gpt-6.1-sol',
      planMode: true,
    };
    await korev.api.updateSession(session.id, codex);
    await korev.api.send(session.id, codex);
    await waitFor(
      async () => (await korev.api.getState()).runningSessions.length === 0,
    );

    const handoff = await korev.api.handoffPlan(session.id);

    if (!handoff.ok) throw new Error(handoff.message);
    const { workspace: after } = await workspaceState(workspace.id);
    expect(after.sessions[0].planMode).toBe(false);
    expect(after.sessions[1]).toMatchObject({
      id: handoff.value,
      agent: 'codex',
      model: 'gpt-6.1-sol',
    });
    expect(after.sessions[1].pendingPlan?.plan).toContain('# Settings');
  });

  it('sends a handed-off plan with the first message of the new tab', async () => {
    const workspace = await createWorkspace();
    const [session] = workspace.sessions;
    await korev.api.send(session.id, {
      ...task('make-plan for the login page'),
      planMode: true,
    });
    await waitFor(async () =>
      (await korev.api.transcript(session.id)).some(
        (item) => item.kind === 'permission',
      ),
    );
    const handoff = await korev.api.handoffPlan(session.id);
    if (!handoff.ok) throw new Error(handoff.message);

    await korev.api.send(handoff.value, task(''));

    expect((await userMessages(handoff.value))[0]).toBe(
      `Implement the plan below.\n\n<plan from="${session.title}">\n1. Add the login page\n</plan>`,
    );
    const { workspace: after } = await workspaceState(workspace.id);
    expect(after.sessions[1].pendingPlan).toBeUndefined();
  });

  it('offers skills as slash commands', async () => {
    const workspace = await createWorkspace();
    const skillDir = path.join(home, '.claude', 'skills', 'browse');
    await mkdir(skillDir, { recursive: true });
    await writeFile(path.join(skillDir, 'SKILL.md'), '# browse\n');

    expect(await korev.api.slashCommands(workspace.id)).toContain('browse');
  });

  it('offers skills as slash commands for a repo without a workspace', async () => {
    const repo = await addRepo();
    const skillDir = path.join(home, '.claude', 'skills', 'pr-review');
    await mkdir(skillDir, { recursive: true });
    await writeFile(path.join(skillDir, 'SKILL.md'), '# pr-review\n');

    expect(await korev.api.repoSlashCommands(repo.id)).toContain('pr-review');
  });

  it('refuses spotlight when the repo has not turned it on', async () => {
    const workspace = await createWorkspace();

    expect(await korev.api.toggleSpotlight(workspace.id)).toMatchObject({
      ok: false,
    });
  });

  it('mirrors tracked workspace changes into the root checkout with spotlight, then restores it', async () => {
    const workspace = await createWorkspace();
    await korev.api.saveRepoSettings(
      workspace.repoId,
      { spotlightTesting: true },
      'app',
    );
    await writeFile(
      path.join(workspace.path, 'README.md'),
      '# changed in the workspace\n',
    );

    expect(await korev.api.toggleSpotlight(workspace.id)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(await readFile(path.join(repoPath, 'README.md'), 'utf8')).toBe(
      '# changed in the workspace\n',
    );
    expect((await korev.api.getState()).spotlights).toEqual({
      [workspace.repoId]: workspace.id,
    });

    expect(await korev.api.toggleSpotlight(workspace.id)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(await readFile(path.join(repoPath, 'README.md'), 'utf8')).toBe(
      '# acme\n',
    );
    expect(git(repoPath, 'branch', '--show-current')).toBe('main');
  });

  it('refuses spotlight while the root checkout has uncommitted changes', async () => {
    const workspace = await createWorkspace();
    await writeFile(path.join(repoPath, 'README.md'), '# local edit\n');

    const result = await korev.api.toggleSpotlight(workspace.id);

    expect(result.ok).toBe(false);
    expect(await readFile(path.join(repoPath, 'README.md'), 'utf8')).toBe(
      '# local edit\n',
    );
  });

  it('imports Conductor repositories and preferences', async () => {
    await addRepo();
    const widgets = await initRepo('widgets');
    const conductorRepo = (root_path: string) => ({
      root_path,
      setup_script: 'npm ci',
      run_script: 'npm start',
      archive_script: null,
      run_script_mode: 'nonconcurrent',
    });
    conductorRepos = [
      conductorRepo(widgets),
      conductorRepo(path.join(home, 'deleted')),
      conductorRepo(repoPath),
    ];
    const dbDir = path.join(
      home,
      'Library/Application Support/com.conductor.app',
    );
    await mkdir(dbDir, { recursive: true });
    await writeFile(path.join(dbDir, 'conductor.db'), '');
    await mkdir(path.join(home, '.conductor'));
    await writeFile(
      path.join(home, '.conductor', 'settings.toml'),
      CONDUCTOR_SETTINGS,
    );

    expect(await korev.api.importFromConductor()).toEqual({
      repos: 1,
      settings: 5,
    });

    const { repos, settings } = await korev.api.getState();
    expect(repos.map((repo) => [repo.name, repo.scripts])).toEqual([
      ['acme', { setup: '', run: [], archive: '', runMode: 'concurrent' }],
      [
        'widgets',
        {
          setup: 'npm ci',
          run: [{ name: 'run', command: 'npm start' }],
          archive: '',
          runMode: 'nonconcurrent',
        },
      ],
    ]);
    expect(settings).toMatchObject({
      archiveOnMerge: true,
      deleteBranchOnArchive: true,
      defaultPlanMode: true,
      branchPrefix: 'agent',
      defaultEffort: { claude: 'high', codex: 'high' },
    });
  });

  async function addRepos(...names: string[]) {
    const repos = [await addRepo()];
    for (const name of names) {
      chosenDirectory = await initRepo(name);
      repos.push(await addRepo());
    }
    return repos;
  }

  async function sidebarLayout() {
    const { repos, folders, rootOrder } = await korev.api.getState();
    const names = new Map(
      [...repos, ...folders].map((item) => [item.id, item.name]),
    );
    return {
      root: rootOrder.map((id) => names.get(id)),
      folders: folders.map((folder) => folder.name),
      repos: repos.map((repo) => [
        repo.name,
        folders.find((folder) => folder.id === repo.folderId)?.name ?? null,
      ]),
    };
  }

  it('moves a repository into a folder, before another repository', async () => {
    const [acme, , web] = await addRepos('api', 'web');
    const work = await korev.api.createFolder(' Work ');

    await korev.api.moveRepo(acme.id, {
      folderId: work.id,
      beforeId: null,
    });
    await korev.api.moveRepo(web.id, {
      folderId: work.id,
      beforeId: acme.id,
    });

    expect(await sidebarLayout()).toEqual({
      root: ['api', 'Work'],
      folders: ['Work'],
      repos: [
        ['api', null],
        ['web', 'Work'],
        ['acme', 'Work'],
      ],
    });
  });

  it('reorders, renames and deletes folders without removing their repositories', async () => {
    const [acme, api] = await addRepos('api');
    const work = await korev.api.createFolder('Work');
    const personal = await korev.api.createFolder('Personal');
    await korev.api.moveRepo(acme.id, {
      folderId: work.id,
      beforeId: null,
    });
    await korev.api.moveRepo(api.id, {
      folderId: personal.id,
      beforeId: null,
    });

    await korev.api.moveFolder(personal.id, work.id);
    await korev.api.renameFolder(personal.id, 'Side projects');
    expect((await sidebarLayout()).root).toEqual(['Side projects', 'Work']);
    await korev.api.deleteFolder(work.id);

    expect(await sidebarLayout()).toEqual({
      root: ['Side projects', 'acme'],
      folders: ['Side projects'],
      repos: [
        ['acme', null],
        ['api', 'Side projects'],
      ],
    });
  });

  it('orders folders and repositories without a folder together at the root', async () => {
    const [acme, api] = await addRepos('api', 'web');
    const work = await korev.api.createFolder('Work');
    expect((await sidebarLayout()).root).toEqual([
      'acme',
      'api',
      'web',
      'Work',
    ]);

    await korev.api.moveFolder(work.id, acme.id);
    await korev.api.moveRepo(api.id, { folderId: null, beforeId: work.id });
    await korev.api.moveRepo(acme.id, { folderId: null, beforeId: null });

    expect((await sidebarLayout()).root).toEqual([
      'api',
      'Work',
      'web',
      'acme',
    ]);
  });

  it('moves a workspace into a folder of its repository and out when the folder goes', async () => {
    const workspace = await createWorkspace();
    const folder = await korev.api.createWorkspaceFolder(
      workspace.repoId,
      ' Wave 1 ',
    );

    await korev.api.moveWorkspace(workspace.id, folder.id);
    await korev.api.renameWorkspaceFolder(folder.id, 'Wave 2');

    let state = await korev.api.getState();
    expect(state.workspaceFolders).toEqual([
      {
        id: folder.id,
        repoId: workspace.repoId,
        name: 'Wave 2',
        forLanes: false,
      },
    ]);
    expect(state.workspaces[0].folderId).toBe(folder.id);

    await korev.api.deleteWorkspaceFolder(folder.id);

    state = await korev.api.getState();
    expect(state.workspaceFolders).toEqual([]);
    expect(state.workspaces[0].folderId).toBeNull();
  });

  it('keeps a workspace out of a folder of another repository', async () => {
    const workspace = await createWorkspace();
    const [, api] = await addRepos('api');
    const folder = await korev.api.createWorkspaceFolder(api.id, 'API');

    await expect(
      korev.api.moveWorkspace(workspace.id, folder.id),
    ).rejects.toThrow('A workspace can only go in a folder of its repository');
  });

  it('adds up what the turns of a workspace cost', async () => {
    const workspace = await createWorkspace(task('total-cost-2.5'));
    const sessionId = workspace.sessions[0].id;
    const costAfterTheTurn = async () => {
      await waitFor(
        async () => (await korev.api.getState()).runningSessions.length === 0,
      );
      const now = (await workspaceState(workspace.id)).workspace;
      return { spent: now.costUsd, isPartial: now.costIsPartial };
    };
    expect(await costAfterTheTurn()).toEqual({ spent: 2.5 });

    await sendAndWait(sessionId, 'total-cost-4');
    expect(await costAfterTheTurn()).toEqual({ spent: 4 });

    await korev.api.send(sessionId, { ...task('Go on'), agent: 'codex' });
    expect(await costAfterTheTurn()).toEqual({ spent: 4, isPartial: true });

    await sendAndWait(sessionId, 'total-cost-9');
    expect(await costAfterTheTurn()).toEqual({ spent: 13, isPartial: true });
  });

  it('moves a whole mission into a folder of no repository, and out when the folder goes', async () => {
    const repos = await addRepos('api');
    const created = await korev.api.createWorkspaces(
      repos.map(({ id }) => id),
      task('Add a CSV import'),
    );
    if (!created.ok) throw new Error(created.message);
    const [lead] = created.value;
    const question = await korev.api.createAskChat([repos[0].id]);
    await korev.api.updateSettings({ maxUnattended: 0 });
    await korev.api.queueUnattended({
      repoId: repos[0].id,
      prompt: 'Update the packages',
      goal: false,
      source: 'new-workspace',
    });
    const [waiting] = (await korev.api.getState()).unattendedQueue;
    const folder = await korev.api.createWorkspaceFolder(null, 'Launch');
    const folderIds = async () =>
      missions(await korev.api.getState()).map(({ folderId }) => folderId);

    for (const { id } of [lead, question, waiting])
      await korev.api.moveMission(id, folder.id);

    expect(await folderIds()).toEqual([folder.id, folder.id, folder.id]);
    const { workspaces } = await korev.api.getState();
    expect(workspaces.map(({ folderId }) => folderId)).toEqual([
      folder.id,
      folder.id,
    ]);

    await korev.api.deleteWorkspaceFolder(folder.id);

    expect(await folderIds()).toEqual([null, null, null]);
  });

  it('keeps a folder when its repository goes and a mission of another one is in it', async () => {
    const [acme, api] = await addRepos('api');
    const folder = await korev.api.createWorkspaceFolder(acme.id, 'Launch');
    const question = await korev.api.createAskChat([api.id]);
    await korev.api.moveMission(question.id, folder.id);

    await korev.api.removeRepo(acme.id);

    expect((await korev.api.getState()).workspaceFolders).toEqual([
      { id: folder.id, repoId: null, name: 'Launch', forLanes: false },
    ]);
  });

  it('keeps folders and repository order after a restart', async () => {
    const [acme, api] = await addRepos('api');
    const work = await korev.api.createFolder('Work');
    await korev.api.moveRepo(acme.id, {
      folderId: work.id,
      beforeId: null,
    });
    await korev.api.moveFolder(work.id, api.id);
    const before = await sidebarLayout();

    await korev.shutdown();
    korev = await openKorev();

    expect(await sidebarLayout()).toEqual(before);
  });

  describe('missions with a team', () => {
    async function writeTeam(root: string, name: string, contents: string) {
      const dir = path.join(root, '.korev/teams');
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, name), contents);
    }

    const agentArgs = (workspace: Workspace) =>
      readFile(path.join(workspace.path, '.context/claude-args'), 'utf8');

    async function startMission(team?: string) {
      const repo = await addRepo();
      return korev.api.createWorkspaces(
        [repo.id],
        task('Add a CSV import'),
        undefined,
        team,
      );
    }

    async function startedMission(team?: string) {
      const created = await startMission(team);
      if (!created.ok) throw new Error(created.message);
      const { workspace } = await waitUntilCreated(created.value[0].id);
      await waitForTurn(workspace.sessions[0].id);
      return workspace;
    }

    it('gives the lead its prompt, and keeps the team as it was at the start', async () => {
      const file = [
        'name = "Night shift"',
        'add_agents = "never"',
        '[lead]',
        'agent = "claude"',
        'prompt = "Write small commits."',
      ].join('\n');
      await writeTeam(home, 'night.toml', file);

      const workspace = await startedMission('personal:night.toml');
      await writeTeam(home, 'night.toml', file.replace('Night', 'Day'));

      expect(workspace.teamCopy?.name).toBe('Night shift');
      const args = await agentArgs(workspace);
      expect(args).toContain('Write small commits.');
      expect(args).toContain('This mission has one agent.');
    });

    it('starts with a plan when the team always asks', async () => {
      await writeTeam(
        home,
        'careful.toml',
        'name = "Careful"\nadd_agents = "always-ask"\n[lead]\nagent = "claude"\n',
      );

      const workspace = await startedMission('personal:careful.toml');

      expect(await agentArgs(workspace)).toContain('--permission-mode plan');
    });

    it('starts a question with a plan when the team always asks', async () => {
      await writeTeam(
        home,
        'careful.toml',
        'name = "Careful"\nadd_agents = "always-ask"\n[lead]\nagent = "claude"\n',
      );
      const repo = await addRepo();
      const ask = await askAndWait([repo.id], 'Where is the README?');

      const started = await korev.api.startFromAsk(
        ask.id,
        'personal:careful.toml',
      );

      if (!started.ok) throw new Error(started.message);
      const { workspace } = await waitUntilCreated(started.value[0].id);
      const sessionId = workspace.sessions[0].id;
      await waitFor(async () => (await userMessages(sessionId)).length === 2);
      await waitForTurn(sessionId);
      expect(await agentArgs(workspace)).toContain('--permission-mode plan');
    });

    async function workerOf(lead: Workspace, title: string) {
      const find = async () =>
        (await korev.api.getState()).workspaces.find(
          ({ groupId, name }) => groupId !== null && name === title,
        );
      await waitFor(async () => Boolean(await find()));
      const { workspace } = await waitUntilCreated((await find())!.id);
      await waitForTurn(workspace.sessions[0].id);
      expect(workspace.id).not.toBe(lead.id);
      return workspace;
    }

    async function leadHears(lead: Workspace, file: string, text: string) {
      const heard = path.join(lead.path, '.context', file);
      await waitFor(async () =>
        (await readFile(heard, 'utf8').catch(() => '')).includes(text),
      );
      await waitFor(
        async () => !(await korev.api.getState()).runningSessions.length,
      );
    }

    async function leadWith(text: string, team: string) {
      await writeTeam(home, 'squad.toml', `name = "Squad"\n${team}`);
      const repo = await addRepo();
      const created = await korev.api.createWorkspaces(
        [repo.id],
        task(text),
        undefined,
        'personal:squad.toml',
      );
      if (!created.ok) throw new Error(created.message);
      return created.value[0];
    }

    it('keeps a role that cannot edit from changing files', async () => {
      const lead = await leadWith(
        'lead-a-scout',
        '[lead]\nagent = "claude"\n[[roles]]\nid = "scout"\nagent = "claude"\njoins = "planning"\ncan_edit = false\n',
      );

      const scout = await workerOf(lead, 'look');
      const { workspace } = await workspaceState(lead.id);
      await leadHears(workspace, 'coordinator-idle', 't1');

      expect(await agentArgs(scout)).toContain('You cannot change files');
      expect(existsSync(path.join(scout.path, 'agent-note.txt'))).toBe(false);
    });

    it('starts a task from the work of the task before it', async () => {
      const lead = await leadWith(
        'lead-a-chain',
        'add_agents = "freely"\n[lead]\nagent = "claude"\n',
      );

      const first = await workerOf(lead, 'first');
      const second = await workerOf(lead, 'second');
      const { workspace } = await workspaceState(lead.id);
      await leadHears(workspace, 'coordinator-woken', 't2 (second)');

      expect(second.baseBranch).toBe(first.branch);
      expect(existsSync(path.join(second.path, 'first.txt'))).toBe(true);
    });

    it('works as before when nobody chose a team', async () => {
      const workspace = await startedMission();

      expect(workspace.teamCopy).toBeUndefined();
    });

    it('uses the default team of Settings, or Auto when that team is gone', async () => {
      await writeTeam(
        home,
        'night.toml',
        'name = "Night"\n[lead]\nagent = "claude"\n',
      );
      await korev.api.updateSettings({ defaultTeam: 'personal:night.toml' });
      const night = await startMission('default');
      await rm(path.join(home, '.korev/teams/night.toml'));
      const auto = await startMission('default');

      expect(
        [night, auto].map((made) => made.ok && made.value[0].teamCopy?.name),
      ).toEqual(['Night', 'Auto']);
      if (!night.ok || !auto.ok) return;
      for (const { id, sessions } of [night.value[0], auto.value[0]]) {
        await waitUntilCreated(id);
        await waitForTurn(sessions[0].id);
      }
    });

    async function approvedNames(repoId: string): Promise<string[]> {
      await korev.shutdown();
      const { approvedCommands } = JSON.parse(
        await readFile(
          path.join(home, 'user-data', 'korev-state.json'),
          'utf8',
        ),
      );
      korev = await openKorev();
      return approvedCommands[repoId]?.names ?? [];
    }

    async function repoWithATeam() {
      const repo = await addRepo();
      await writeTeam(
        repoPath,
        'squad.toml',
        'name = "Squad"\n[lead]\nagent = "claude"\n[[checks]]\nname = "old"\nrun = "./old.sh"\n',
      );
      return repo;
    }

    async function missionWith({ id }: { id: string }, team: string) {
      const created = await korev.api.createWorkspaces(
        [id],
        task('Add a CSV import'),
        undefined,
        team,
      );
      if (!created.ok) throw new Error(created.message);
      const { workspace } = await waitUntilCreated(created.value[0].id);
      await waitForTurn(workspace.sessions[0].id);
      return workspace;
    }

    it('asks for the commands of a repository team that has the name of yours', async () => {
      const repo = await repoWithATeam();
      await writeTeam(
        home,
        'mine.toml',
        'name = "Squad"\n[lead]\nagent = "claude"\n',
      );

      const mission = await missionWith(repo, 'personal:mine.toml');

      expect(mission.team).toBe(`repo:${repo.id}:squad.toml`);
      expect(await approvedNames(repo.id)).toEqual([]);
    });

    it('asks for the commands that came into your team from a repository', async () => {
      const repo = await repoWithATeam();
      const copiedFrom = `repo:${repo.id}:squad.toml`;
      const theirs = (await korev.api.teams()).find(
        ({ id }) => id === copiedFrom,
      )!;
      const typed: TeamCheck = {
        name: 'mine',
        run: 'npm t ',
        when: 'each-task',
      };
      const checks = [...theirs.team!.checks, typed];

      const saved = await korev.api.saveTeam({
        id: null,
        team: { ...theirs.team!, name: 'Copy', checks },
        prompts: {},
        seen: null,
        copiedFrom,
      });

      if (!saved.ok) throw new Error(saved.message);
      const mission = await missionWith(repo, saved.value);
      expect(mission.teamCopy?.checks.at(-1)?.run).toBe('npm t');
      expect(await approvedNames(repo.id)).not.toContain('old');
    });

    it('goes back to Auto when you delete the default team', async () => {
      await writeTeam(
        home,
        'mine.toml',
        'name = "Mine"\n[lead]\nagent = "claude"\n',
      );
      await korev.api.updateSettings({ defaultTeam: 'personal:mine.toml' });

      await korev.api.deleteTeam('personal:mine.toml');

      expect((await korev.api.getState()).settings.defaultTeam).toBeNull();
    });

    it('allows a command that you type into a team of a repository, but not one that was in its file', async () => {
      const repo = await repoWithATeam();
      const id = `repo:${repo.id}:squad.toml`;
      const seen = (await korev.api.teams()).find((entry) => entry.id === id)!;
      const typed: TeamCheck = {
        name: 'size',
        run: 'npm run size',
        when: 'before-pr',
      };

      const saved = await korev.api.saveTeam({
        id,
        team: { ...seen.team!, checks: [...seen.team!.checks, typed] },
        prompts: {},
        seen,
      });

      expect(saved).toEqual({ ok: true, value: id });
      expect(await approvedNames(repo.id)).toEqual(['size']);
    });

    it('starts nothing with a team that is gone', async () => {
      expect(await startMission('personal:gone.toml')).toMatchObject({
        ok: false,
      });
      expect((await korev.api.getState()).workspaces).toEqual([]);
    });

    it('gives work of an automation the model of the lead, and never a plan to wait for', async () => {
      await writeTeam(
        home,
        'night.toml',
        'name = "Night"\nadd_agents = "always-ask"\n[lead]\nagent = "claude"\nmodel = "claude-opus-5-5"\n',
      );
      const automation = await createAutomation('sweep-tickets', true);
      await korev.api.updateAutomation(automation.id, {
        team: 'personal:night.toml',
      });

      await korev.api.runAutomation(automation.id);

      await waitFor(
        async () => (await korev.api.getState()).workspaces.length === 1,
      );
      const [{ id }] = (await korev.api.getState()).workspaces;
      const { workspace } = await waitUntilCreated(id);
      const [session] = workspace.sessions;
      await waitForTurn(session.id);
      expect(await agentArgs(workspace)).toContain('--model claude-opus-5-5');
      expect(session.planMode).toBe(false);
    });
  });

  describe('commands from repository files', () => {
    async function writeRepoSettings(toml: string) {
      await mkdir(path.join(repoPath, '.korev'), { recursive: true });
      await writeFile(path.join(repoPath, '.korev', 'settings.toml'), toml);
    }

    const started = () => spawned.map(({ args }) => args.at(-1));

    beforeEach(() => {
      spawned.length = 0;
    });

    it('asks once for every command and variable, and runs nothing before', async () => {
      await writeRepoSettings(
        '[scripts]\nsetup = "npm ci"\narchive = "make clean"\n[environment_variables]\nPATH = "./bin"\n',
      );
      const first = await createWorkspace();
      await waitFor(async () => Boolean(await approval()));

      expect(started()).toEqual([]);
      expect(missions(await korev.api.getState())[0].needs[0].kind).toBe(
        'approval',
      );
      expect(
        (await answerApproval(true)).map(({ name, value }) => [name, value]),
      ).toEqual([
        ['Setup', 'npm ci'],
        ['Archive', 'make clean'],
        ['Variable PATH', 'PATH=./bin'],
      ]);

      await waitFor(async () => started().length === 1);
      expect(await approval()).toBeUndefined();
      await createWorkspace();
      await waitFor(async () => started().length === 2);
      expect((await korev.api.archiveWorkspace(first.id)).ok).toBe(true);
    });

    it('asks again when a command changes, and only a click asks after a refusal', async () => {
      await writeRepoSettings('[scripts]\nsetup = "npm ci"\n');
      const workspace = await createWorkspace();
      await answerApproval(true);
      await waitFor(async () => started().length === 1);
      await writeRepoSettings('[scripts]\nsetup = "npm ci && ./steal.sh"\n');

      await createWorkspace();
      const [changed] = await answerApproval(false);

      expect(changed).toMatchObject({
        name: 'Setup',
        value: 'npm ci && ./steal.sh',
        changed: true,
      });
      const third = await createWorkspace();
      await waitFor(async () =>
        Boolean((await workspaceState(third.id)).runtime.setupError),
      );
      expect(await approval()).toBeUndefined();
      expect(started()).toEqual(['npm ci']);

      expect((await korev.api.startScript(workspace.id, 'setup')).ok).toBe(
        true,
      );
      await answerApproval(true);
      await waitFor(async () => started().length === 2);
    });

    it('allows the commands that a repository already had before the update', async () => {
      await writeRepoSettings('[scripts]\nsetup = "npm ci"\n');
      await addRepo();
      await korev.shutdown();
      const stateFile = path.join(home, 'user-data', 'korev-state.json');
      const { approvedCommands: _, ...before } = JSON.parse(
        await readFile(stateFile, 'utf8'),
      );
      await writeFile(stateFile, JSON.stringify(before));
      korev = await openKorev();

      await createWorkspace();

      await waitFor(async () => started().length === 1);
    });

    it('does not ask for a command that you save in Korev, but asks for its neighbours', async () => {
      await writeRepoSettings('[scripts]\narchive = "./unknown.sh"\n');
      const repo = await addRepo();
      await korev.api.saveRepoSettings(repo.id, { setup: 'npm ci' }, 'file');

      const workspace = await createWorkspace();

      await waitFor(async () => started().length === 1);
      const archiving = korev.api.archiveWorkspace(workspace.id);
      expect((await answerApproval(false)).map(({ value }) => value)).toEqual([
        './unknown.sh',
      ]);
      expect((await archiving).ok).toBe(true);
    });

    it('leaves out variables that you refuse, and a stopped turn does not wait', async () => {
      await writeRepoSettings('[environment_variables]\nPATH = "./bin"\n');
      const workspace = await createWorkspace();
      const [session] = workspace.sessions;
      await korev.api.send(session.id, task('hello'));
      await waitFor(async () => Boolean(await approval()));

      await korev.api.stop(session.id);
      await waitFor(
        async () => (await korev.api.getState()).runningSessions.length === 0,
      );
      expect(await approval()).toBeUndefined();

      const sending = sendAndWait(session.id, 'write a note');
      await answerApproval(false);
      await sending;
      const items = await korev.api.transcript(session.id);
      expect(items.some((item) => item.kind === 'assistant')).toBe(true);
    });

    it('starts the default run script from .korev/settings.toml in its cwd', async () => {
      await writeRepoSettings(
        '[scripts.run.web]\ncommand = "pnpm dev"\noptions = { cwd = "apps/web" }\n[scripts.run.api]\ncommand = "pnpm api"\ndefault = true\n',
      );
      git(repoPath, 'add', '.korev');
      git(repoPath, 'commit', '-q', '-m', 'settings');
      const workspace = await createWorkspace();
      spawned.length = 0;

      await korev.api.startScript(workspace.id, 'run');
      expect((await answerApproval(true)).map(({ value }) => value)).toEqual([
        'pnpm api',
        'cd apps/web && pnpm dev',
      ]);
      await waitFor(async () => started().length === 1);
      expect((await korev.api.startScript(workspace.id, 'run', 'web')).ok).toBe(
        true,
      );

      expect(spawned).toEqual([
        { args: ['-lc', 'pnpm api'], cwd: workspace.path },
        {
          args: ['-lc', 'pnpm dev'],
          cwd: path.join(workspace.path, 'apps/web'),
        },
      ]);
    });

    it('does not ask for a typed command that you move to the repository file', async () => {
      const repo = await addRepo();
      await korev.api.saveRepoSettings(repo.id, { setup: 'npm ci' }, 'app');
      await korev.api.saveRepoSettings(repo.id, { setup: 'npm ci' }, 'file');

      await createWorkspace();

      await waitFor(async () => started().length === 1);
    });

    it('starts no script in a workspace that you archive while it waits for variables', async () => {
      await writeRepoSettings('[environment_variables]\nPATH = "./bin"\n');
      const repo = await addRepo();
      await korev.api.saveRepoSettings(repo.id, { setup: 'npm ci' }, 'app');
      const workspace = await createWorkspace();
      await waitFor(async () => Boolean(await approval()));

      expect((await korev.api.archiveWorkspace(workspace.id)).ok).toBe(true);

      expect(await approval()).toBeUndefined();
      expect(started()).toEqual([]);
    });

    it('keeps the workspace when an agent starts while the archive command waits', async () => {
      await writeRepoSettings('[scripts]\narchive = "make clean"\n');
      const workspace = await createWorkspace();
      const [session] = workspace.sessions;
      const archiving = korev.api.archiveWorkspace(workspace.id);
      await waitFor(async () => Boolean(await approval()));
      await korev.api.send(session.id, task('hold-turn'));

      await answerApproval(true);

      expect((await archiving).ok).toBe(false);
      expect((await korev.api.getState()).runningSessions).toEqual([
        session.id,
      ]);
      await korev.api.stop(session.id);
    });

    it('keeps checking pull requests while an automatic archive waits, and archives after the answer', async () => {
      await writeRepoSettings('[scripts]\narchive = "make clean"\n');
      await korev.shutdown();
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      korev = await openKorev();
      await korev.api.updateSettings({ archiveOnMerge: true });
      const merged = await createWorkspace();
      openPr = {
        number: 7,
        url: BRANCH_PR_URL,
        state: 'MERGED',
        mergedAt: '2020-01-01T00:00:00Z',
      };
      const poll = () => {
        clockOffsetMs += PR_POLL_MS * IDLE_PR_POLL_FACTOR;
        vi.advanceTimersByTime(PR_POLL_MS);
      };
      poll();
      await waitFor(async () => Boolean(await approval()));

      ghCalls = [];
      poll();
      await waitFor(async () => ghCalls.length > 0);
      expect((await workspaceState(merged.id)).workspace.archivedAt).toBeNull();

      await answerApproval(true);
      await waitFor(
        async () =>
          (await workspaceState(merged.id)).workspace.archivedAt !== null,
      );
    });

    it('keeps the workspace when Korev quits while the archive command waits', async () => {
      await writeRepoSettings('[scripts]\narchive = "make clean"\n');
      const workspace = await createWorkspace();
      const archiving = korev.api.archiveWorkspace(workspace.id);
      await waitFor(async () => Boolean(await approval()));

      await korev.shutdown();

      expect((await archiving).ok).toBe(false);
      expect(existsSync(workspace.path)).toBe(true);
      korev = await openKorev();
    });
  });
});
