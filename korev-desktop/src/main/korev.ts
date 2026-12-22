import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { KorevApi } from '../shared/api';
import { imageType } from '../shared/format';
import { planBlock } from '../shared/message';
import {
  accountModels,
  chatClaudeAccount,
  DEFAULT_CLAUDE_ACCOUNT,
  EMPTY_SCRIPTS,
  hasWorktree,
  isScriptKind,
  type AgentAvailability,
  type AgentKind,
  type AgentModel,
  type AppState,
  type AskChat,
  type AskFile,
  type ReReview,
  type ChatItem,
  type ChatSession,
  type EditorApp,
  type EditorId,
  type FileContents,
  type InboxPullRequest,
  latestPlan,
  type PlanLane,
  planLanes,
  keepsPrReady,
  setKeepsPrReady,
  fitModel,
  type ModelSetting,
  prProblems,
  type PromptKind,
  type PrProblem,
  type PrStatus,
  type Repo,
  type ReleaseInfo,
  type RepoScripts,
  type TerminalPreset,
  type Result,
  type SendOptions,
  type Settings,
  type Workspace,
  type WorkspaceRuntime,
  type WorkspaceSource,
  type WorkspaceStatus,
  MERGE_STEPS,
  nextPrStep,
  PR_STEPS,
} from '../shared/model';
import {
  movedFolder,
  movedRepo,
  rootItems,
  workspaceLabel,
  type MovedOrder,
  folderTakes,
} from '../shared/workspaces';
import { describesBug } from '../shared/bug-fix';
import { findMission, isQuestion, missions } from '../shared/missions';
import { startAgentServer, USER_CLI_SESSION } from './agent-server';
import { claudeModels, detectAgents, reconcileDefaultModels } from './agents';
import type { Dictation } from './dictation';
import type { RemoteAccess } from './remote-access';
import { askScratchPath, askWorktreePath } from './ask-worktrees';
import { removeBaseWorktree } from './base-worktree';
import { AUTOMATION_TICK_MS, createAutomations } from './automations';
import { missionPause, missionTeam } from '../shared/missions';
import {
  builderOf,
  loadout,
  REVIEWER_ROLE,
  type TeamAgent,
} from '../shared/teams';
import { createCheckRuns } from './check-runs';
import {
  coordinatesLanes,
  createChats,
  lanesElsewhereNote,
  type TurnOutcome,
  type TurnPrLinks,
} from './chats';
import {
  claudeAccountEnv,
  cleanSetupToken,
  createClaudeTokens,
  isSetupToken,
  type SecretBox,
} from './claude-accounts';
import {
  answerCommands,
  approveExistingCommands,
  approveWhatYouSave,
  askAgain,
  closeApprovals,
  createApprovals,
  forgetApprovals,
  pendingApprovals,
} from './command-approval';
import { enableCommitSigning, signingKey } from './commit-signing';
import { findChecks } from './find-checks';
import { createExplainers } from './explainers';
import { readConductorRepos, readConductorSettings } from './conductor-import';
import {
  errorMessage,
  NotFoundError,
  terminalRef,
  type Context,
  type CoreDeps,
} from './context';
import { isMissingFile, type FileSystem } from './file-system';
import {
  branchExists,
  changedFiles,
  cloneRepo,
  CONTEXT_DIR,
  createGit,
  defaultBranch,
  fileDiff,
  hasUnpushedCommits,
  listFiles,
  removeWorktree,
  listBranches,
  originGithubUrl,
  originOwner,
  repoRoot,
  whyOtherCode,
} from './git';
import {
  createPrPrompt,
  fetchPrByNumber,
  fetchPrs,
  githubRepo,
  type BranchRef,
  fetchReviewStatus,
  findingsAddressed,
  approvePr,
  reCheckDue,
  reReviewPrompt,
  seenAt,
  reviewAgainPrompt,
  type ReviewStatus,
  onPrBranch,
  fetchPrThreads,
  fixChecksPrompt,
  inboxReviewPrompt,
  reviewFinished,
  keepReadyPrompt,
  mergePr,
  resolveConflictsPrompt,
  retargetPr,
  reviewPrompt,
  reviewReplyInstruction,
} from './pull-requests';
import {
  applyRepoSettings,
  convertKorevJson,
  expandPort,
  loadRepoSettingsView,
  repoSettingsFile,
  saveRepoFile,
  withPrompt,
} from './repo-config';
import { commandNames, listSkills, pluginCommands } from './skills';
import { postPrReview, readPullRequest } from './pull-request-details';
import { listInbox, listIssues, listPullRequests } from './sources';
import { rangeFileDiff, rangeFiles, searchFiles } from './git-review';
import { findLocalUrl } from './workspace-setup';
import { createOrchestration } from './orchestration';
import { createUnattendedQueue } from './unattended-queue';
import { AGENT_REVIEW_TITLE, armWorkflow, createWorkflow } from './workflow';
import { createAppCommands } from './app-commands';
import { createSpotlight } from './spotlight';
import { repoFavicon } from './repo-icon';
import { ATTACHMENTS_DIR, attachmentsDir, openStore } from './store';
import {
  deleteYourTeam,
  leadTask,
  pickTeam,
  saveTypedTeam,
  teamPlaces,
  type MissionChoices,
} from './mission-team';
import { createTeamSync, TEAM_SYNC_MS } from './team-sync';
import { listTeams } from './team-files';
import { createTerminals, type SpawnPty } from './terminals';
import { isNewer, type Release } from './updates';
import {
  addLinkedWorkspace,
  archiveWaitsForAnswer,
  archiveWorkspace,
  askForArchiveScript,
  createLaneWorkspaces,
  stopWaitingForLanes,
  createWorkspaces,
  forkChatSession,
  hasRunningChat,
  strayWorktrees,
  deleteWorkspace,
  newChatSession,
  chatSessionOn,
  onScriptExit,
  refreshStats,
  restoreWorkspace,
  retryCreation,
  scriptEnv,
  startScript,
  switchAgent,
  repoConfig,
  workspaceConfig,
  type SendTask,
  activeWorkspaces,
} from './workspaces';
import { createVoiceCommands } from './voice-commands';
import { createGhBackoff } from './gh-backoff';
import { createMissionMerges } from './merge-mission';
import { createCostLimits } from './cost-limit';
import { createMissionPauses } from './mission-pause';
import { createMergeTarget } from './merge-target';

export const PR_POLL_MS = 30_000;
const MOVED_PR_TRIES = 10;
const MOVED_PR_RETRY_MS = 2_000;
const MERGE_IS_RUNNING = 'Korev is merging this mission. Stop the merge first.';
export const IDLE_PR_POLL_FACTOR = 4;
const SECOND_MS = 1000;
const PR_CLOCK_SKEW_MS = 60_000;
const FILE_MAX_BYTES = 1_000_000;
const IMAGE_MAX_BYTES = 10_000_000;
const HIDDEN_PREFIX = '.';
const BUILTIN_COMMANDS = ['compact', 'review', 'init'];
const IMPLEMENT_PLAN_TASK = 'Implement your part of the plan below.';
const IMPLEMENT_APPROVED_PLAN = 'Implement the plan.';
const HANDOFF_TASK = 'Implement the plan below.';
const KOREV_CHAT_TITLE = 'Korev';
const IMPLEMENT_CONVERSATION_TASK =
  'Implement your part of what we discussed above.';
const GITHUB_AVATAR_SIZE = 64;
const GITHUB_AVATAR_TIMEOUT_MS = 10_000;

async function githubAvatar(owner: string): Promise<string | null> {
  try {
    const response = await fetch(
      `https://github.com/${owner}.png?size=${GITHUB_AVATAR_SIZE}`,
      { signal: AbortSignal.timeout(GITHUB_AVATAR_TIMEOUT_MS) },
    );
    if (!response.ok) return null;
    const type = response.headers.get('content-type') ?? 'image/png';
    const bytes = Buffer.from(await response.arrayBuffer());
    return `data:${type};base64,${bytes.toString('base64')}`;
  } catch {
    return null;
  }
}

async function writeAttachment(
  dir: string,
  name: string,
  base64: string,
  savedAt: Date,
): Promise<string> {
  const safeName = `${savedAt.getTime()}-${path.basename(name).replace(/[^\w.-]+/g, '_')}`;
  await mkdir(dir, { recursive: true });
  const target = path.join(dir, safeName);
  await writeFile(target, Buffer.from(base64, 'base64'));
  return target;
}

async function imageDataUrl(file: string): Promise<string | null> {
  const type = imageType(file);
  if (!type) return null;
  const contents = await readFile(file).catch(() => null);
  if (!contents || contents.length > IMAGE_MAX_BYTES) return null;
  return `data:${type};base64,${contents.toString('base64')}`;
}

async function listArtifacts(worktree: string): Promise<string[]> {
  const contextDir = path.join(worktree, CONTEXT_DIR);
  const attachments = path.join(contextDir, ATTACHMENTS_DIR);
  const entries = await readdir(contextDir, {
    recursive: true,
    withFileTypes: true,
  }).catch(() => []);
  return entries
    .filter((entry) => entry.isFile() && !entry.name.startsWith(HIDDEN_PREFIX))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => !file.startsWith(attachments + path.sep))
    .map((file) => path.relative(worktree, file))
    .sort();
}

const REPOS_DIR = 'repos';
const CLI_URL_FILE = 'cli-url';
const REPO_NAME_FROM_URL = /([^/:]+?)(?:\.git)?\/?$/;

interface EditorDefinition extends EditorApp {
  app: string | null;
}

const EDITORS: EditorDefinition[] = [
  { id: 'cursor', label: 'Cursor', app: 'Cursor' },
  { id: 'vscode', label: 'VS Code', app: 'Visual Studio Code' },
  { id: 'zed', label: 'Zed', app: 'Zed' },
  { id: 'xcode', label: 'Xcode', app: 'Xcode' },
  { id: 'terminal', label: 'Terminal', app: 'Terminal' },
  { id: 'iterm', label: 'iTerm', app: 'iTerm' },
  { id: 'ghostty', label: 'Ghostty', app: 'Ghostty' },
  { id: 'warp', label: 'Warp', app: 'Warp' },
  { id: 'finder', label: 'Finder', app: null },
];

const APPLICATION_DIRS = [
  '/Applications',
  '/System/Applications',
  '/System/Applications/Utilities',
];

const REMOTE_SETTINGS: (keyof Settings)[] = ['remoteAccess', 'remotePort'];
const MODEL_SETTINGS: (keyof Settings)[] = [
  'claudeAccount',
  'claudeAccounts',
  'defaultModels',
];

function installedEditors(home: string): EditorApp[] {
  const dirs = [...APPLICATION_DIRS, path.join(home, 'Applications')];
  return EDITORS.filter(
    (editor) =>
      editor.app === null ||
      dirs.some((dir) => existsSync(path.join(dir, `${editor.app}.app`))),
  ).map(({ id, label }) => ({ id, label }));
}

export interface KorevDeps extends CoreDeps {
  fs: FileSystem;
  secrets: SecretBox;
  spawnPty: SpawnPty;
  chooseDirectory(): Promise<string | null>;
  chooseSoundFile(): Promise<string | null>;
  openPath(target: string): Promise<void>;
  showFileMenu(file: string): void;
  openExternal(url: string): Promise<void>;
  applyTheme(theme: Settings['theme']): void;
  remote: Pick<
    RemoteAccess,
    | 'status'
    | 'pairing'
    | 'apply'
    | 'revoke'
    | 'registerPushToken'
    | 'unregisterPushToken'
  >;
  dictation: Pick<Dictation, 'status' | 'prepare' | 'transcribe' | 'cancel'>;
  appVersion: string;
  fetchRelease(which: 'latest' | string): Promise<Release | null>;
  installUpdate(release: Release): Promise<Result>;
}

export interface Korev {
  api: KorevApi;
  runningAgents(): number;
  hasBackgroundWork(): boolean;
  settings(): Settings;
  updateSettings(patch: Partial<Settings>): Promise<void>;
  showWhatsNew(): Promise<void>;
  emitState(): void;
  shutdown(): Promise<void>;
}

const NOTHING_SEEN: ReReview = {
  headRefOid: '',
  lastReplyAt: '',
  pending: false,
};

const IDLE: WorkspaceRuntime = {
  status: 'idle',
  unread: false,
  stats: null,
  prs: [],
  strayWorktrees: [],
  message: null,
  setupError: null,
  pendingPrompt: null,
  runUrl: null,
};
const RUN_REF_SUFFIX = ':run';
const TERMINAL_PRESETS: Record<TerminalPreset, string | null> = {
  shell: null,
  claude: 'claude',
  codex: 'codex',
  ship: 'claude --permission-mode auto',
};
const CLAUDE_AUTO_MODE_PROMPT = /auto.{0,12}mode.{0,12}on/;
const CLAUDE_PRESETS: TerminalPreset[] = ['claude', 'ship'];
const MISSING_ACCOUNT_NAME = 'Give the account a name.';
const NOT_A_SETUP_TOKEN =
  'Paste the token that claude setup-token prints. It starts with sk-ant-oat.';

function mergedSinceRestore(workspace: Workspace, pr: PrStatus): boolean {
  if (pr.state !== 'MERGED') return false;
  if (!workspace.restoredAt) return true;
  return Date.parse(pr.mergedAt ?? '') > Date.parse(workspace.restoredAt);
}

function mergedNumbers(prs: PrStatus[]): string {
  const numbers = prs
    .filter((pr) => pr.state === 'MERGED')
    .map((pr) => `#${pr.number}`);
  return `${numbers.length === 1 ? 'PR' : 'PRs'} ${numbers.join(', ')}`;
}

function readyToArchive(workspace: Workspace, prs: PrStatus[]): boolean {
  return (
    prs.length > 0 &&
    prs.length >= workspace.prs.length &&
    prs.every((pr) => pr.state !== 'OPEN') &&
    prs.some((pr) => mergedSinceRestore(workspace, pr))
  );
}

function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

function fail(message: string): Result<never> {
  return { ok: false, message };
}

function insideWorkspace(root: string, file: string): string | null {
  const resolved = path.resolve(root, file);
  return resolved.startsWith(`${root}${path.sep}`) ? resolved : null;
}

const HOME_PREFIX = `~${path.sep}`;
const NUL_BYTE = 0;
const NUL = '\0';

async function readTextFile(file: string): Promise<FileContents> {
  try {
    const contents = await readFile(file);
    if (contents.length > FILE_MAX_BYTES || contents.includes(NUL_BYTE))
      return { kind: 'not-text' };
    return { kind: 'text', text: contents.toString('utf8') };
  } catch (error) {
    return isMissingFile(error) ? { kind: 'missing' } : { kind: 'not-text' };
  }
}

function readablePath(root: string, home: string, file: string): string {
  if (file.startsWith(HOME_PREFIX))
    return path.join(home, file.slice(HOME_PREFIX.length));
  return path.resolve(root, file);
}

export async function createKorev(deps: KorevDeps): Promise<Korev> {
  const store = await openStore(deps.fs, deps.userDataPath, deps.home);
  const git = createGit(deps.run, deps.env);
  const gh = createGhBackoff(deps.run, () => deps.now().getTime());
  const runtimes = new Map<string, WorkspaceRuntime>();
  let agents: AgentAvailability[] = [];
  let claudeAccountModels: Record<string, AgentModel[]> = {};
  let update: Release | null = null;
  let whatsNew: ReleaseInfo | null = null;
  const editors = installedEditors(deps.home);
  const backgroundTasks = new Set<Promise<unknown>>();
  let startsQueuedTasks = false;
  let shuttingDown = false;
  const wakeOnShutdown = new Set<() => void>();
  const agentServer = await startAgentServer(deps.cliDir, (call) =>
    appCommands.runCli(call),
  );
  const cliUrlPath = path.join(deps.userDataPath, CLI_URL_FILE);
  await deps.fs.writeAtomic(
    cliUrlPath,
    agentServer.grant(USER_CLI_SESSION, undefined).env.KOREV_AGENT_URL,
  );

  const ctx: Context = {
    deps,
    store,
    git,
    agentAccess: agentServer,
    claudeTokens: createClaudeTokens(deps.fs, deps.secrets, deps.userDataPath),
    terminals: createTerminals({
      spawnPty: deps.spawnPty,
      shell: deps.shell,
      onOutput: (ref, data) => {
        deps.emit('terminal-output', { ref, data });
        if (ref.endsWith(RUN_REF_SUFFIX)) detectRunUrl(ref, data);
      },
      onExit: (ref, exitCode) => {
        deps.emit('terminal-exit', { ref, exitCode });
        void onScriptExit(ctx, ref, exitCode, (workspace) =>
          chats.refreshWorkspaceStatus(workspace),
        );
      },
    }),
    runningSessions: new Set(),
    creationRetries: new Map(),
    approvals: createApprovals(),
    planLimits: {},
    agentModels: (agent, claudeAccount) =>
      accountModels({ agents, claudeAccountModels }, agent, claudeAccount),
    focusedWorkspaceIds: [],
    runtime(workspaceId) {
      let runtime = runtimes.get(workspaceId);
      if (!runtime) {
        runtime = { ...IDLE };
        runtimes.set(workspaceId, runtime);
      }
      return runtime;
    },
    setStatus(workspaceId, status: WorkspaceStatus, message = null) {
      const runtime = ctx.runtime(workspaceId);
      runtime.status = status;
      runtime.message = message;
    },
    emitState: () => {
      deps.emit('state', snapshot());
      deps.setBadge(
        [...runtimes.values()].filter((runtime) => runtime.unread).length,
      );
      deps.keepAwake(
        store.state.settings.keepAwake && ctx.runningSessions.size > 0,
      );
      if (startsQueuedTasks) ctx.background(unattendedQueue.startWaiting());
    },
    background(task) {
      backgroundTasks.add(task);
      void task.finally(() => backgroundTasks.delete(task));
    },
    async settled() {
      while (backgroundTasks.size) await Promise.allSettled(backgroundTasks);
    },
    workspace(workspaceId) {
      const found = store.state.workspaces.find((ws) => ws.id === workspaceId);
      if (!found) throw new NotFoundError('Workspace', workspaceId);
      return found;
    },
    repo(repoId) {
      const found = store.state.repos.find((repo) => repo.id === repoId);
      if (!found) throw new NotFoundError('Repository', repoId);
      return found;
    },
  };
  await approveExistingCommands(ctx);
  const teamSync = createTeamSync(ctx);

  async function startMission(
    repoIds: string[],
    task: SendOptions,
    source: WorkspaceSource | undefined,
    { team: chosen, ...choices }: MissionChoices,
  ): Promise<Result<Workspace[]>> {
    const team = await pickTeam(ctx, chosen, repoIds);
    if (!team.ok) return team;
    return createWorkspaces(
      ctx,
      repoIds,
      leadTask(ctx, task, team.value, choices),
      chats.send,
      null,
      source,
      team.value,
    );
  }

  const unattendedQueue = createUnattendedQueue(ctx, {
    createWorkspaces: startMission,
    pullRequestState: async (repoId, number) => {
      const { path: cwd } = ctx.repo(repoId);
      const pr = await fetchPrByNumber(gh.run, deps.env, cwd, number);
      return pr?.state ?? null;
    },
  });
  const chats = createChats(
    ctx,
    (workspaceId, links) => {
      ctx.background(
        trackOpenedPrs(workspaceId, links)
          .then(() => refreshPrs(workspaceId))
          .catch(() => null),
      );
      if (shuttingDown || missionPauses.wasStopped(links.sessionId)) return;
      ctx.background(
        orchestration.turnFinished(links.sessionId).catch(() => undefined),
      );
    },
    (session, outcome) => {
      explainers.turnFinished(session, outcome);
      automations.turnFinished(session, outcome);
      reviewTurnFinished(session, outcome);
      questionTurnFinished(session, outcome);
      if (shuttingDown) return;
      missionPauses.turnFinished(session.id);
      const chat = workspaceChat(session.id);
      if (chat) costLimits.turnFinished(chat.workspace.id);
      workflow.turnFinished(session, outcome);
    },
    (workspace, attention) => voice.announce(workspace, attention),
    {
      isLoopTurn: (sessionId) =>
        missionPauses.wasStopped(sessionId) || workflow.isLoopTurn(sessionId),
      userSent: (sessionId) => workflow.userSent(sessionId),
      holdsTurn: (workspaceId) => costLimits.holdsTurn(workspaceId),
    },
  );
  const missionPauses = createMissionPauses(ctx, chats, () => workflow);
  const costLimits = createCostLimits(ctx, missionPauses);
  const voice = createVoiceCommands(ctx, {
    transcript: (sessionId) => chats.transcript(sessionId),
    waitingSessions: () => chats.waitingSessions(),
    isRunning: (sessionId) => chats.isRunning(sessionId),
    createWorkspaces: (repoIds, task) => api.createWorkspaces(repoIds, task),
    send: (sessionId, options) => api.send(sessionId, options),
    respondPermission: (sessionId, itemId, response) =>
      api.respondPermission(sessionId, itemId, response),
    approvePlan: (sessionId, lanes) => api.approvePlan(sessionId, lanes),
    stop: (sessionId) => api.stop(sessionId),
  });
  const explainers = createExplainers(ctx, {
    send: (sessionId, options) => chats.send(sessionId, options),
    isRunning: (sessionId) => chats.isRunning(sessionId),
    findSession,
    addAskChat,
    findMission: (missionId) =>
      findMission(missions(snapshot()), missionId) ?? null,
  });
  const automations = createAutomations(ctx, {
    send: (sessionId, options) => chats.send(sessionId, options),
    isRunning: (sessionId) => chats.isRunning(sessionId),
    addAskChat,
    deleteAskChat,
    createWorkspaces: startMission,
    queueUnattended: (task) => unattendedQueue.add([task]),
  });
  const spotlight = createSpotlight(
    git,
    () => ctx.emitState(),
    (message) =>
      deps.notify({
        title: 'Spotlight',
        body: message,
        workspaceId: ctx.focusedWorkspaceIds[0] ?? '',
      }),
  );

  async function deleteWithCheckOutput(workspaceId: string) {
    missionPauses.handOver(workspaceId);
    costLimits.handOver(workspaceId);
    await deleteWorkspace(ctx, workspaceId);
    const isGone = !store.state.workspaces.some(
      (workspace) => workspace.id === workspaceId,
    );
    if (isGone) await checkRuns.forget(workspaceId);
  }

  function stopWorkspace(workspace: Workspace) {
    workflow.stopLoop(workspace.id);
    chats.stopWorkspace(workspace);
  }

  async function archive(
    workspaceId: string,
    stopWork: (workspace: Workspace) => void = stopWorkspace,
  ) {
    if (missionMerges.isRunning(workspaceId)) return fail(MERGE_IS_RUNNING);
    await spotlight.disableForWorkspace(workspaceId);
    const archived = await archiveWorkspace(ctx, workspaceId, stopWork);
    if (!archived.ok) {
      workflow.checkTask(workspaceId);
      return archived;
    }
    await orchestration.workspaceArchived(workspaceId);
    await archiveFinishedCoordinator(ctx.workspace(workspaceId));
    return archived;
  }

  const asksToArchive = new Set<string>();

  async function asksAboutArchive(
    workspace: Workspace,
    archiveLater: () => Promise<void>,
  ): Promise<boolean> {
    if (!(await archiveWaitsForAnswer(ctx, workspace))) return false;
    if (asksToArchive.has(workspace.id)) return true;
    asksToArchive.add(workspace.id);
    const answered = askForArchiveScript(ctx, workspace)
      .finally(() => asksToArchive.delete(workspace.id))
      .then((script) => (script.ok ? archiveLater() : undefined));
    ctx.background(answered.catch(() => undefined));
    return true;
  }

  function stopMissionWork(workspace: Workspace) {
    orchestration.interruptTasks([workspace.id]);
    stopWorkspace(workspace);
  }

  function giveUpStoppedChat(sessionId: string) {
    const { id } = workspaceChat(sessionId)!.workspace;
    workflow.stopLoop(id);
    orchestration.interruptTasks([id]);
    missionPauses.forgetChat(sessionId);
  }

  function coordinates({ id }: Workspace): boolean {
    return ctx.store.state.runs.some(
      (run) => run.coordinatorWorkspaceId === id,
    );
  }

  function worksForRun({ id }: Workspace): boolean {
    return ctx.store.state.runs.some((run) =>
      run.tasks.some((task) => task.workspaceId === id),
    );
  }

  async function archiveMission(workspaceIds: string[]): Promise<Result> {
    const open = workspaceIds
      .map((id) => ctx.workspace(id))
      .filter((workspace) => !workspace.archivedAt);
    const coordinatorsLast = open
      .toReversed()
      .sort((a, b) => Number(coordinates(a)) - Number(coordinates(b)));
    let result: Result = ok(undefined);
    for (const { id } of coordinatorsLast) {
      result = await archive(id, stopMissionWork);
      if (!result.ok) break;
    }
    for (const workspace of open)
      if (workspace.archivedAt) workspace.archivedWithMission = true;
    if (result.ok) missionPauses.clear(workspaceIds);
    saveAndEmit();
    return result;
  }

  function archivedTogether(workspaceIds: string[]): Workspace[] {
    const archived = workspaceIds
      .map((id) => ctx.workspace(id))
      .filter((workspace) => workspace.archivedAt);
    const marked = archived.filter(
      (workspace) => workspace.archivedWithMission,
    );
    if (marked.length) return marked;
    const leads = archived.filter((workspace) => !worksForRun(workspace));
    return leads.length ? leads : archived;
  }

  async function restoreMission(workspaceIds: string[]): Promise<Result> {
    const problems: string[] = [];
    for (const { id } of archivedTogether(workspaceIds)) {
      const restored = await restoreWorkspace(ctx, id);
      if (!restored.ok) problems.push(restored.message);
    }
    if (problems.length) return { ok: false, message: problems.join('\n') };
    return ok(undefined);
  }

  async function archiveFinishedCoordinator(lane: Workspace) {
    const coordinator = finishedCoordinator(lane);
    if (!coordinator || coordinator.keepAfterMerge) return;
    if (isBusy(coordinator)) return;
    const config = await workspaceConfig(ctx, coordinator);
    if (!config.archiveOnMerge) return;
    if (
      await asksAboutArchive(coordinator, () =>
        archiveFinishedCoordinator(lane),
      )
    )
      return;
    const archived = await archive(coordinator.id);
    if (!archived.ok) return;
    deps.emit('toast', {
      title: `Every lane is done. Archived ${workspaceLabel(coordinator)}`,
      tone: 'success',
    });
  }

  function finishedCoordinator(lane: Workspace): Workspace | null {
    if (!lane.groupId) return null;
    const members = store.state.workspaces.filter(
      (ws) => ws.groupId === lane.groupId,
    );
    const coordinator = members.find(
      (ws) => ws.coordinatesLanes && !ws.archivedAt,
    );
    if (!coordinator) return null;
    const lanesDone = members.every(
      (ws) => ws === coordinator || ws.archivedAt,
    );
    return lanesDone ? coordinator : null;
  }

  function detectRunUrl(ref: string, data: string) {
    const runtime = ctx.runtime(ref.slice(0, -RUN_REF_SUFFIX.length));
    if (runtime.runUrl) return;
    const url = findLocalUrl(data);
    if (!url) return;
    runtime.runUrl = url;
    ctx.emitState();
  }

  function snapshot(): AppState {
    const { repos, folders, workspaces, workspaceFolders, askChats, settings } =
      store.state;
    return {
      repos,
      folders,
      rootOrder: rootItems(store.state).map((item) => item.id),
      workspaces,
      workspaceFolders,
      askChats,
      runs: store.state.runs,
      automations: store.state.automations,
      unattendedQueue: store.state.unattendedQueue,
      teamSync: store.state.teamSync,
      settings,
      runtime: Object.fromEntries(
        workspaces.map((ws) => [ws.id, ctx.runtime(ws.id)]),
      ),
      runningSessions: [...ctx.runningSessions],
      waitingSessions: chats.waitingSessions(),
      backgroundSessions: chats.backgroundSessions(),
      commandApprovals: pendingApprovals(ctx),
      runningTerminals: ctx.terminals.running(),
      planLimits: ctx.planLimits,
      spotlights: spotlight.active(),
      agents,
      claudeAccountModels,
      editors,
      remote: deps.remote.status(),
      dictation: deps.dictation.status(),
      update,
      whatsNew,
    };
  }

  async function registerRepo(
    dir: string,
    scripts: RepoScripts = EMPTY_SCRIPTS,
  ): Promise<Result<Repo>> {
    const root = await repoRoot(git, dir);
    if (!root) return fail(`${dir} is not a git repository`);
    const existing = store.state.repos.find((repo) => repo.path === root);
    if (existing) return ok(existing);
    const repo: Repo = {
      id: deps.newId(),
      name: path.basename(root),
      path: root,
      defaultBranch: await defaultBranch(git, root),
      scripts: { ...scripts },
    };
    store.state.repos.push(repo);
    store.save();
    ctx.emitState();
    return ok(repo);
  }

  const repoSlugs = new Map<string, string>();

  async function repoSlug(workspace: Workspace): Promise<string | null> {
    const slug =
      repoSlugs.get(workspace.repoId) ??
      (await githubRepo(gh.run, deps.env, workspace.path));
    if (slug) repoSlugs.set(workspace.repoId, slug);
    return slug;
  }

  function track(workspace: Workspace, url: string, sessionId: string | null) {
    if (!url || workspace.untrackedPrs.includes(url)) return;
    if (workspace.prs.some((pr) => pr.url === url)) return;
    workspace.prs.push({ url, sessionId });
    store.save();
  }

  function isOtherWorkspaceBranch(workspace: Workspace, branch: string) {
    return store.state.workspaces.some(
      (other) =>
        other.id !== workspace.id &&
        other.repoId === workspace.repoId &&
        other.branch === branch,
    );
  }

  async function openedHere(workspace: Workspace, pr: PrStatus, since: number) {
    if (Date.parse(pr.createdAt) < since) return false;
    if (isOtherWorkspaceBranch(workspace, pr.headRefName)) return false;
    return branchExists(git, ctx.repo(workspace.repoId).path, pr.headRefName);
  }

  async function untrackPr(workspaceId: string, prUrl: string) {
    const workspace = ctx.workspace(workspaceId);
    const runtime = ctx.runtime(workspaceId);
    workspace.prs = workspace.prs.filter((pr) => pr.url !== prUrl);
    runtime.prs = runtime.prs.filter((pr) => pr.url !== prUrl);
    workspace.untrackedPrs.push(prUrl);
    saveAndEmit();
  }

  async function trackOpenedPrs(workspaceId: string, links: TurnPrLinks) {
    const workspace = ctx.workspace(workspaceId);
    const since = Date.parse(links.startedAt) - PR_CLOCK_SKEW_MS;
    const urls = links.urls.filter(
      (url) => !workspace.prs.some((pr) => pr.url === url),
    );
    if (!urls.length) return;
    const { prs } = await fetchPrs(gh.run, deps.env, workspace.path, {
      urls,
      branches: [],
    });
    for (const pr of prs.values()) {
      if (await openedHere(workspace, pr, since))
        track(workspace, pr.url, links.sessionId);
    }
  }

  function isSettled(pr: PrStatus) {
    return pr.state === 'MERGED' || pr.state === 'CLOSED';
  }

  // Merged and closed PRs do not change, so only the first refresh after start fetches them.
  async function prLookup(workspace: Workspace) {
    const known = ctx.runtime(workspace.id).prs;
    const settled = new Set(known.filter(isSettled).map((pr) => pr.url));
    const urls = workspace.prs
      .map((tracked) => tracked.url)
      .filter((url) => !settled.has(url));
    const hasBranchPr = known.some((pr) => pr.headRefName === workspace.branch);
    const repo = hasBranchPr ? null : await repoSlug(workspace);
    const branch: BranchRef | null = repo
      ? { repo, branch: workspace.branch }
      : null;
    return { workspace, urls, branch };
  }

  async function latestPrOf(
    workspace: Workspace,
    branch: string,
  ): Promise<Result<PrStatus | null>> {
    const repo = await repoSlug(workspace);
    if (!repo) return fail('Korev could not find this repository on GitHub.');
    const { prs, branchPrs } = await fetchPrs(
      deps.run,
      deps.env,
      repoPath(workspace),
      { urls: [], branches: [{ repo, branch }] },
    );
    const [url] = branchPrs.values();
    if (url === undefined || (url && !prs.has(url)))
      return fail(
        `Korev could not read the pull request of ${branch} from GitHub.`,
      );
    return ok(url ? (prs.get(url) ?? null) : null);
  }

  const mergeTarget = createMergeTarget({ state: snapshot, latestPrOf });

  function repoPath(workspace: Workspace) {
    return ctx.repo(workspace.repoId).path;
  }

  function showPrs(workspaceId: string, fetched: Map<string, PrStatus>) {
    const runtime = ctx.runtime(workspaceId);
    runtime.prs = runtime.prs.map((pr) => fetched.get(pr.url) ?? pr);
    ctx.emitState();
  }

  // Resolves early when Korev closes, so that a merge queue cannot hold it open.
  function waitWhileOpen(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(done, ms);
      function done() {
        clearTimeout(timer);
        wakeOnShutdown.delete(done);
        resolve();
      }
      wakeOnShutdown.add(done);
      if (shuttingDown) done();
    });
  }

  const missionMerges = createMissionMerges({
    state: snapshot,
    fetchPrs: async (urls) =>
      (await fetchPrs(deps.run, deps.env, deps.home, { urls, branches: [] }))
        .prs,
    showPrs,
    target: mergeTarget,
    retarget: (workspace, pr, base) =>
      retargetPr(deps.run, deps.env, repoPath(workspace), pr.number, base),
    merge: (workspace, pr) =>
      afterChecks(workspace, pr, () =>
        mergePr(deps.run, deps.env, repoPath(workspace), pr, pr.headRefOid),
      ),
    isBusy: (workspace) =>
      hasRunningSession(workspace) ||
      (missionPause(store.state, workspace.id)?.by !== 'stopped-at-limit' &&
        workspace.sessions.some(({ id }) => missionPauses.wasStopped(id))) ||
      (workspace.workflow?.stage ?? 'idle') !== 'idle',
    hasUnpushedCommits: (workspace, pr) =>
      hasUnpushedCommits(
        git,
        repoPath(workspace),
        pr.headRefName,
        pr.headRefOid,
      ),
    async finished(workspaceIds, merged) {
      const numbers = merged.map((pr) => `#${pr.number}`).join(', ');
      deps.emit('toast', { title: `Merged ${numbers}`, tone: 'success' });
      await refreshPrsOf(
        store.state.workspaces.filter(({ id }) => workspaceIds.includes(id)),
      );
    },
    stopped(workspaceId, problem) {
      const title = 'The merge stopped';
      deps.emit('toast', { title: `${title}. ${problem}`, tone: 'danger' });
      if (!deps.isWindowFocused())
        deps.notify({ title, body: problem, workspaceId });
    },
    save: () => saveAndEmit(),
    now: () => deps.now(),
    background: (task) => ctx.background(task),
    wait: waitWhileOpen,
    closing: () => shuttingDown,
  });
  missionMerges.interruptAll();

  function checkedCommit(workspace: Workspace, pr: PrStatus) {
    return missionTeam(store.state, workspace.id) ? pr.headRefOid : undefined;
  }

  async function afterChecks(
    workspace: Workspace,
    pr: PrStatus,
    merge: () => Promise<string | null>,
  ): Promise<string | null> {
    askAgain(ctx, workspace.repoId);
    return (await workflow.checkBeforeMerge(workspace.id, pr)) ?? merge();
  }

  async function mergeInto(
    workspace: Workspace,
    pr: PrStatus,
  ): Promise<string | null> {
    const cwd = repoPath(workspace);
    const target = await mergeTarget(workspace, pr);
    if (!target.ok) return target.message;
    if (target.value === pr.baseRefName)
      return mergePr(deps.run, deps.env, cwd, pr, checkedCommit(workspace, pr));
    const refused = await retargetPr(
      deps.run,
      deps.env,
      cwd,
      pr.number,
      target.value,
    );
    if (refused) return refused;
    const moved = await prAfterMove(cwd, pr.url, target.value);
    if (!moved)
      return `#${pr.number} now goes into ${target.value}, but GitHub has not checked it yet. Merge it again in a moment.`;
    if (moved.headRefOid !== pr.headRefOid)
      return `#${pr.number} has new commits. Look at them before you merge.`;
    const step = nextPrStep(moved);
    return MERGE_STEPS.has(step)
      ? mergePr(deps.run, deps.env, cwd, moved, pr.headRefOid)
      : `#${pr.number} now goes into ${target.value}, and is not ready: ${PR_STEPS[step].label}.`;
  }

  async function prAfterMove(cwd: string, url: string, base: string) {
    for (let tries = 0; tries < MOVED_PR_TRIES && !shuttingDown; tries++) {
      const lookup = { urls: [url], branches: [] };
      const { prs } = await fetchPrs(deps.run, deps.env, cwd, lookup);
      const pr = prs.get(url);
      if (pr?.baseRefName === base && pr.mergeable !== 'UNKNOWN') return pr;
      await waitWhileOpen(MOVED_PR_RETRY_MS);
    }
    return null;
  }

  async function refreshPrs(workspaceId: string): Promise<PrStatus[]> {
    const [prs] = await refreshPrsOf([ctx.workspace(workspaceId)]);
    return prs ?? [];
  }

  async function refreshPrsOf(workspaces: Workspace[]): Promise<PrStatus[][]> {
    const live = workspaces.filter((workspace) => !workspace.archivedAt);
    if (gh.waiting())
      return live.map((workspace) => ctx.runtime(workspace.id).prs);
    const polledAt = deps.now().getTime();
    for (const workspace of live) lastPrPoll.set(workspace.id, polledAt);
    const lookups = await Promise.all(live.map(prLookup));
    const fetched = await fetchPrs(gh.run, deps.env, deps.home, {
      urls: lookups.flatMap((lookup) => lookup.urls),
      branches: lookups.flatMap((lookup) => lookup.branch ?? []),
    });
    setPrPollError(live, fetched.error);
    const results: PrStatus[][] = [];
    for (const { workspace, branch } of lookups) {
      const branchUrl = branch ? fetched.branchPrs.get(branch) : undefined;
      if (branchUrl) track(workspace, branchUrl, null);
      results.push(await applyPrs(workspace, fetched.prs));
    }
    return results;
  }

  function setPrPollError(workspaces: Workspace[], error: string | null) {
    const changed = workspaces.filter(
      (workspace) => (ctx.runtime(workspace.id).prPollError ?? null) !== error,
    );
    for (const workspace of changed)
      ctx.runtime(workspace.id).prPollError = error;
    if (changed.length) ctx.emitState();
  }

  // GitHub moves a pull request to the next base when the branch below it merges.
  function followMovedBase(workspace: Workspace, prs: PrStatus[]) {
    if (!workspace.buildsOn?.includes(workspace.baseBranch)) return;
    const own = prs.find((pr) => pr.headRefName === workspace.branch);
    if (own?.baseRefName) workspace.baseBranch = own.baseRefName;
  }

  async function applyPrs(
    workspace: Workspace,
    fetched: Map<string, PrStatus>,
  ): Promise<PrStatus[]> {
    const workspaceId = workspace.id;
    const runtime = ctx.runtime(workspaceId);
    const lastKnown = (url: string) =>
      runtime.prs.find((pr) => pr.url === url) ?? null;
    const prs = workspace.prs
      .map(({ url }) => fetched.get(url) ?? lastKnown(url))
      .filter((pr): pr is PrStatus => pr !== null);
    const prsChanged = JSON.stringify(runtime.prs) !== JSON.stringify(prs);
    runtime.prs = prs;
    followMovedBase(workspace, prs);
    const strays = await strayWorktrees(ctx, workspace);
    const straysChanged =
      JSON.stringify(runtime.strayWorktrees) !== JSON.stringify(strays);
    runtime.strayWorktrees = strays;
    if (prsChanged || straysChanged) ctx.emitState();
    missionMerges.settle(workspaceId);
    if (readyToArchive(workspace, prs))
      await archiveIfConfigured(workspaceId, prs);
    await keepPrReadyIfConfigured(workspaceId, prs);
    return prs;
  }

  let checkingPrs = false;
  const lastPrPoll = new Map<string, number>();
  const claudeShipRefs = new Set<string>();
  let lastReviewPoll = 0;
  let focusedAskChatId: string | null = null;

  function idlePrPollMs() {
    return (
      store.state.settings.prCheckSeconds * SECOND_MS * IDLE_PR_POLL_FACTOR
    );
  }

  function prPollMs(workspace: Workspace) {
    const busy =
      hasRunningSession(workspace) &&
      ctx.runtime(workspace.id).prs.some((pr) => pr.state === 'OPEN');
    return busy
      ? store.state.settings.prCheckSeconds * SECOND_MS
      : idlePrPollMs();
  }

  function prPollDue(workspace: Workspace, now: number) {
    return (
      now - (lastPrPoll.get(workspace.id) ?? -Infinity) >= prPollMs(workspace)
    );
  }

  // Workspaces without a running agent or an open PR are checked less often.
  async function refreshAllPrs() {
    if (checkingPrs || gh.waiting()) return;
    checkingPrs = true;
    try {
      const now = deps.now().getTime();
      const due = activeWorkspaces(ctx).filter((workspace) =>
        prPollDue(workspace, now),
      );
      await refreshPrsOf(due).catch(() => null);
      if (now - lastReviewPoll < idlePrPollMs()) return;
      lastReviewPoll = now;
      for (const ask of openReviewChats()) {
        if (shuttingDown || gh.waiting()) return;
        await refreshReview(ask).catch(() => null);
      }
    } finally {
      checkingPrs = false;
    }
  }

  function openReviewChats() {
    return store.state.askChats.filter(
      (ask) => ask.reviewOf && !ask.archivedAt && ask.repoIds.length,
    );
  }

  async function refreshReview(ask: AskChat) {
    const { archiveReviews, reReviews } = store.state.settings;
    if (!ask.reviewOf || (!archiveReviews && reReviews === 'off')) return;
    const status = await fetchReviewStatus(
      gh.run,
      deps.env,
      reviewCwd(ask),
      ask.reviewOf,
    );
    if (!status || ctx.runningSessions.has(ask.session.id)) return;
    if (archiveReviews && reviewFinished(status)) return archiveReview(ask);
    if (reReviews !== 'off') await reCheckIfMoved(ask, status);
  }

  function reviewCwd(ask: AskChat) {
    return ctx.repo(ask.repoIds[0]).path;
  }

  function archiveReview(ask: AskChat) {
    archiveAskChat(ask);
    deps.emit('toast', {
      title: `Archived ${ask.session.title}`,
      tone: 'success',
    });
  }

  async function reCheckIfMoved(ask: AskChat, status: ReviewStatus) {
    const seen = ask.reReview;
    if (!seen) {
      ask.reReview = seenAt(status);
      saveAndEmit();
      return;
    }
    if (!ask.reviewOf || !reCheckDue(status, seen)) return;
    ask.reReview = seenAt(status, true);
    const approve = store.state.settings.reReviews === 'approve';
    const sent = await sendReviewPrompt(
      ask,
      reReviewPrompt(ask.reviewOf, status, seen, approve),
    ).catch((error: unknown) => fail(errorMessage(error)));
    if (!sent.ok) ask.reReview = seen;
    saveAndEmit();
  }

  async function sendReviewPrompt(ask: AskChat, prompt: string) {
    const repo = ctx.repo(ask.repoIds[0]);
    const { prompts } = await repoConfig(ctx, repo);
    return sendPrompt(ask.session, withPrompt(prompt, prompts.code_review));
  }

  async function rerunReview(ask: AskChat): Promise<Result> {
    if (!ask.reviewOf) return fail(`${ask.session.title} is not a review chat`);
    const status = await fetchReviewStatus(
      gh.run,
      deps.env,
      reviewCwd(ask),
      ask.reviewOf,
    );
    if (!status) return fail(`Could not read ${ask.reviewOf} from GitHub`);
    if (status.state !== 'OPEN')
      return fail(`${ask.reviewOf} is ${status.state.toLowerCase()}`);
    const sent = await sendReviewPrompt(
      ask,
      reviewAgainPrompt(ask.reviewOf, status, ask.reReview ?? NOTHING_SEEN),
    );
    if (sent.ok) ask.reReview = seenAt(status);
    saveAndEmit();
    return sent;
  }

  function reviewTurnFinished(session: ChatSession, outcome: TurnOutcome) {
    const ask = store.state.askChats.find(
      (entry) => entry.session.id === session.id,
    );
    const reReview = ask?.reReview;
    if (!ask || !reReview?.pending) return;
    reReview.pending = false;
    if (!outcome.stopped) alertReChecked(ask);
    saveAndEmit();
    if (outcome.stopped || !findingsAddressed(outcome.reply)) return;
    if (store.state.settings.reReviews !== 'approve') return;
    ctx.background(approveReviewed(ask, reReview));
  }

  function questionTurnFinished(session: ChatSession, outcome: TurnOutcome) {
    const ask = store.state.askChats.find(
      (entry) => entry.session.id === session.id,
    );
    if (!ask || !isQuestion(ask)) return;
    if (outcome.stopped || isWatchingAsk(ask)) return;
    ask.unread = true;
    if (outcome.error) ask.error = outcome.error;
    else delete ask.error;
    saveAndEmit();
  }

  function isWatchingAsk(ask: AskChat): boolean {
    return deps.isWindowFocused() && focusedAskChatId === ask.id;
  }

  function alertReChecked(ask: AskChat) {
    if (isWatchingAsk(ask)) return;
    ask.unread = true;
    const { settings } = store.state;
    if (settings.notificationSound)
      deps.playSound(settings.notificationSoundFile);
    if (!deps.isWindowFocused())
      deps.notify({
        title: ask.session.title,
        body: 'Korev re-checked the new commits and replies.',
        askChatId: ask.id,
        sessionId: ask.session.id,
      });
  }

  async function approveReviewed(ask: AskChat, reReview: ReReview) {
    if (!ask.reviewOf) return;
    const status = await fetchReviewStatus(
      gh.run,
      deps.env,
      reviewCwd(ask),
      ask.reviewOf,
    );
    if (!status?.latestReview) {
      deps.emit('toast', {
        title: `Korev did not approve ${ask.session.title}: you have not reviewed it on GitHub yet.`,
        tone: 'neutral',
      });
      return;
    }
    if (status.headRefOid !== reReview.headRefOid) {
      deps.emit('toast', {
        title: `New commits landed while Korev re-checked ${ask.session.title}. It did not approve.`,
        tone: 'neutral',
      });
      return;
    }
    const failed = await approvePr(
      deps.run,
      deps.env,
      reviewCwd(ask),
      ask.reviewOf,
    );
    deps.emit('toast', {
      title: failed ?? `Approved ${ask.session.title}`,
      tone: failed ? 'danger' : 'success',
    });
  }

  async function archiveIfConfigured(workspaceId: string, prs: PrStatus[]) {
    const workspace = ctx.workspace(workspaceId);
    if (workspace.keepAfterMerge || workspace.archivedAt) return;
    if (missionMerges.holds(workspaceId)) return;
    const config = await workspaceConfig(ctx, workspace);
    if (!config.archiveOnMerge) return;
    if (isBusy(workspace)) return;
    if (
      await asksAboutArchive(workspace, () =>
        archiveIfConfigured(workspaceId, prs),
      )
    )
      return;
    const archived = await archive(workspaceId);
    if (!archived.ok) return;
    deps.emit('toast', {
      title: `${mergedNumbers(prs)} merged. Archived ${workspaceLabel(workspace)}`,
      tone: 'success',
    });
  }

  function hasRunningSession(workspace: Workspace) {
    return hasRunningChat(ctx, workspace);
  }

  function isBusy(workspace: Workspace) {
    return (
      hasRunningSession(workspace) ||
      workspace.workflow?.stage === 'checking' ||
      missionPauses.isPaused(workspace.id)
    );
  }

  function firstUnhandledPrProblems(workspace: Workspace, prs: PrStatus[]) {
    for (const pr of prs.filter((tracked) => !tracked.prSteward)) {
      const problems = prProblems(pr).filter(
        (found) => !workspace.prReadyHandled.includes(found.key),
      );
      if (problems.length) return { pr, problems };
    }
    return null;
  }

  function markPrProblemsHandled(
    workspace: Workspace,
    prs: PrStatus[],
    problems: PrProblem[],
  ) {
    const open = new Set(prs.flatMap(prProblems).map((found) => found.key));
    workspace.prReadyHandled = [
      ...workspace.prReadyHandled.filter((key) => open.has(key)),
      ...problems.map((found) => found.key),
    ];
    saveAndEmit();
  }

  async function keepPrReadyIfConfigured(workspaceId: string, prs: PrStatus[]) {
    const workspace = ctx.workspace(workspaceId);
    if (workspace.archivedAt) return;
    if (!keepsPrReady(workspace, store.state.settings)) return;
    if (isBusy(workspace)) return;
    if (claudeShipRunning(workspaceId)) return;
    const unhandled = firstUnhandledPrProblems(workspace, prs);
    if (!unhandled) return;
    const { pr, problems } = unhandled;
    markPrProblemsHandled(workspace, prs, problems);
    const threads = problems.some((found) => found.kind === 'thread')
      ? await fetchPrThreads(gh.run, deps.env, workspace.path, pr.url)
      : [];
    const config = await workspaceConfig(ctx, workspace);
    const prompt = keepReadyPrompt({
      pr,
      problems,
      threads,
      baseBranch: pr.baseRefName || workspace.baseBranch,
      replyInstruction: reviewReplyInstruction(store.state.settings),
      prompts: config.prompts,
    });
    const openedBy = workspace.prs.find((tracked) => tracked.url === pr.url);
    await sendToActiveSession(
      workspaceId,
      openedBy?.sessionId ?? '',
      onPrBranch(prompt, pr, workspace.branch),
    );
  }

  async function actionPrompt(
    workspaceId: string,
    kind: PromptKind,
    base: string,
  ) {
    const config = await workspaceConfig(ctx, ctx.workspace(workspaceId));
    return withPrompt(base, config.prompts[kind]);
  }

  function trackedPr(workspaceId: string, prNumber: number) {
    return (
      ctx.runtime(workspaceId).prs.find((pr) => pr.number === prNumber) ?? null
    );
  }

  function prSource(workspace: Workspace, pr: PrStatus): WorkspaceSource {
    const baseBranch = pr.baseRefName || workspace.baseBranch;
    const worktree = ctx
      .runtime(workspace.id)
      .strayWorktrees.find((stray) => stray.branch === pr.headRefName);
    return worktree
      ? {
          kind: 'worktree',
          path: worktree.path,
          branch: pr.headRefName,
          baseBranch,
        }
      : {
          kind: 'pr',
          number: pr.number,
          branch: pr.headRefName,
          baseBranch,
        };
  }

  function chatThatOpened(workspace: Workspace, url: string) {
    const sessionId = workspace.prs.find((pr) => pr.url === url)?.sessionId;
    return (
      workspace.sessions.find((session) => session.id === sessionId) ??
      workspace.sessions.at(-1) ??
      null
    );
  }

  function sendWithHistory(
    history: ChatItem[],
    onSeeded: () => Promise<void> = async () => {},
  ): SendTask {
    return async (sessionId, options) => {
      await chats.seed(sessionId, history);
      await onSeeded();
      return chats.send(sessionId, options);
    };
  }

  function workspaceChat(sessionId: string) {
    const workspace = store.state.workspaces.find((entry) =>
      entry.sessions.some((session) => session.id === sessionId),
    );
    const session = workspace?.sessions.find((entry) => entry.id === sessionId);
    return workspace && session ? { workspace, session } : null;
  }

  function sessionRoot(sessionId: string): string {
    const chat = workspaceChat(sessionId);
    if (chat) return chat.workspace.path;
    const ask = store.state.askChats.find(
      (entry) => entry.session.id === sessionId,
    );
    if (!ask) throw new NotFoundError('Session', sessionId);
    const root = store.state.settings.workspacesRoot;
    const [repoId] = ask.repoIds;
    return repoId
      ? askWorktreePath(root, ctx.repo(repoId))
      : askScratchPath(root);
  }

  function korevPrompt(session: ChatSession, text: string): SendOptions {
    return {
      text,
      agent: session.agent,
      model: session.model,
      effort: session.effort,
      planMode: false,
      fast: session.fast,
      fromKorev: true,
    };
  }

  async function startApprovedPlan(
    sessionId: string,
    itemId: string,
    lanes: PlanLane[],
    unattended: boolean,
  ): Promise<Result> {
    const chat = workspaceChat(sessionId);
    const history = await chats.transcript(sessionId);
    const item = history.find((entry) => entry.id === itemId);
    if (!chat || item?.kind !== 'permission' || !item.plan)
      return lanes.length
        ? fail('Only a plan in a workspace can be split into lanes')
        : ok(undefined);
    startLanes(
      chat.workspace,
      chat.session,
      item.plan,
      history,
      lanes,
      unattended,
    );
    return ok(undefined);
  }

  function startLanes(
    origin: Workspace,
    session: ChatSession,
    plan: string,
    history: ChatItem[],
    lanes: PlanLane[],
    unattended = false,
  ) {
    origin.coordinatesLanes = lanes.length > 0 && coordinatesLanes(plan, lanes);
    armWorkflow(origin, session.id);
    const team = missionTeam(store.state, origin.id);
    const builder = team && builderOf(team);
    const options = korevPrompt(session, '');
    if (lanes.length)
      createLaneWorkspaces(
        ctx,
        origin,
        lanes,
        builder
          ? { ...options, ...loadout(builder, store.state.settings) }
          : options,
        plan,
        sendWithHistory(history),
        unattended,
        builder?.id,
      );
    if (planLanes(plan, 1).length) stopWaitingForLanes(ctx, origin);
  }

  async function approvePlan(
    sessionId: string,
    lanes: PlanLane[],
    unattended = false,
  ): Promise<Result> {
    const chat = workspaceChat(sessionId);
    if (!chat) return fail('Only a plan in a workspace can be approved');
    if (chats.isRunning(sessionId)) return fail('Wait for the agent to finish');
    const history = await chats.transcript(sessionId);
    const plan = latestPlan(history);
    if (!plan) return fail('There is no plan to approve');
    startLanes(chat.workspace, chat.session, plan, history, lanes, unattended);
    chat.session.planMode = false;
    return chats.send(
      sessionId,
      korevPrompt(chat.session, approvedPlanMessage(plan, lanes)),
    );
  }

  function approvedPlanMessage(plan: string, lanes: PlanLane[]): string {
    if (!lanes.length) return IMPLEMENT_APPROVED_PLAN;
    const note = lanesElsewhereNote(plan, lanes);
    if (coordinatesLanes(plan, lanes)) return note;
    return `${IMPLEMENT_APPROVED_PLAN}\n\n${note}`;
  }

  function continueChat(sessionId: string, text: string) {
    const chat = workspaceChat(sessionId);
    if (!chat) return Promise.resolve(fail('That chat no longer exists'));
    return chats.send(sessionId, korevPrompt(chat.session, text));
  }

  function reviewSetting(reviewer: TeamAgent | null): ModelSetting | null {
    const { reviewModel, defaultModels, defaultEffort } = store.state.settings;
    if (!reviewer) return reviewModel;
    const { agent, model, effort } = reviewer;
    return {
      agent,
      model: model || defaultModels[agent],
      effort: effort || defaultEffort[agent],
      claudeAccount: reviewModel?.claudeAccount,
    };
  }

  async function fixesBug(workspace: Workspace): Promise<boolean> {
    const task = store.state.runs
      .flatMap((run) => run.tasks)
      .findLast((entry) => entry.workspaceId === workspace.id);
    if (task) return describesBug(task.title);
    const [firstChat] = workspace.sessions;
    const items = firstChat ? await chats.transcript(firstChat.id) : [];
    const request = items.find((item) => item.kind === 'user');
    return describesBug(request?.text ?? '');
  }

  const checkRuns = createCheckRuns(ctx);
  const workflow = createWorkflow(ctx, {
    config: (workspace) => workspaceConfig(ctx, workspace),
    isRunning: (sessionId) => chats.isRunning(sessionId),
    async hasQueued(sessionId) {
      const items = await chats.transcript(sessionId);
      return items.some((item) => item.kind === 'user' && item.queued);
    },
    addReviewChat(workspace, reviewer) {
      const session = chatSessionOn(ctx, reviewSetting(reviewer));
      session.title = AGENT_REVIEW_TITLE;
      if (reviewer) session.role = REVIEWER_ROLE;
      workspace.sessions.push(session);
      saveAndEmit();
      return session;
    },
    send: continueChat,
    alert: (workspace, sessionId, body, attention) =>
      chats.alert(workspace, sessionId, body, attention),
    checks: checkRuns,
    hasChanges: (workspace) =>
      changedFiles(git, workspace.path, workspace.baseBranch).then(
        (files) => files.length > 0,
        () => true,
      ),
    fixesBug,
    whyOtherCode: (workspace, pr) => whyOtherCode(git, workspace.path, pr),
    taskChecked: (workspace, problem) =>
      orchestration.taskChecked(workspace.id, problem),
  });
  workflow.interruptAll();

  const orchestration = createOrchestration({
    ctx,
    send: (sessionId, options) => chats.send(sessionId, options),
    continueChat,
    startWorker: (origin, lane, task, buildsOn) =>
      addLinkedWorkspace(ctx, origin, lane, task, null, chats.send, buildsOn),
    stopWorkspace,
    taskChecks: {
      required: (workspaceId) => workflow.checksTasks(workspaceId),
      start: (workspaceId) => workflow.checkTask(workspaceId),
      stop: (workspaceId) => workflow.stopLoop(workspaceId),
      wereInterrupted: (workspaceId) => workflow.wasInterrupted(workspaceId),
      messaged: (sessionId) => workflow.agentSent(sessionId),
      accept: (workspaceId) => workflow.markSeen([workspaceId]),
    },
    archive,
    transcript: (sessionId) => chats.transcript(sessionId),
    waitingSessions: () => chats.waitingSessions(),
  });

  const appCommands = createAppCommands({
    ctx,
    workspaceCli: (call) => orchestration.runCli(call),
    isRunning: (sessionId) => chats.isRunning(sessionId),
    waitingSessions: () => chats.waitingSessions(),
    send: (session, text, fromKorev) =>
      chats.send(session.id, {
        ...korevPrompt(session, text),
        planMode: session.planMode,
        fromKorev,
      }),
    stop: (sessionId) => api.stop(sessionId),
    rerunReview,
    reviewPullRequest,
    createWorkspaces: (repoIds, task) =>
      createWorkspaces(ctx, repoIds, task, chats.send),
    queueUnattended: (task) => unattendedQueue.add([task])[0],
    untrackPr,
  });

  function addSession(workspace: Workspace, agent: AgentKind) {
    const session = newChatSession(ctx, agent);
    workspace.sessions.push(session);
    store.save();
    ctx.emitState();
    return session;
  }

  async function finishedPlan(sessionId: string): Promise<Result<string>> {
    const plan = latestPlan(await chats.transcript(sessionId));
    return plan
      ? { ok: true, value: plan }
      : fail('There is no plan to hand off');
  }

  async function handoffPlan(sessionId: string): Promise<Result<string>> {
    const chat = workspaceChat(sessionId);
    if (!chat) return fail('Only a plan in a workspace can be handed off');
    const plan = chats.isRunning(sessionId)
      ? chats.handoffPlan(sessionId)
      : await finishedPlan(sessionId);
    if (!plan.ok) return plan;
    chat.session.planMode = false;
    const { agent, model, effort, fast, title } = chat.session;
    const session = addSession(chat.workspace, agent);
    Object.assign(session, {
      model,
      effort,
      fast,
      planMode: false,
      pendingPlan: { plan: plan.value, from: title },
    });
    armWorkflow(chat.workspace, session.id);
    store.save();
    ctx.emitState();
    return { ok: true, value: session.id };
  }

  function withPendingPlan(session: ChatSession, text: string): string {
    if (!session.pendingPlan) return text;
    const { plan, from } = session.pendingPlan;
    return `${text.trim() || HANDOFF_TASK}\n\n${planBlock(plan, from)}`;
  }

  async function send(sessionId: string, options: SendOptions) {
    const session = allSessions().find((entry) => entry.id === sessionId);
    if (!session?.pendingPlan) return chats.send(sessionId, options);
    const text = withPendingPlan(session, options.text);
    const sent = await chats.send(sessionId, { ...options, text });
    if (!sent.ok) return sent;
    delete session.pendingPlan;
    store.save();
    ctx.emitState();
    return sent;
  }

  async function moveChat(from: ChatSession | null, to: Workspace) {
    if (!from) return to.sessions[0].id;
    const copy = forkChatSession(ctx, from);
    to.sessions = [copy];
    await chats.seed(copy.id, await chats.transcript(from.id));
    return copy.id;
  }

  function workspacePath(workspaceId: string) {
    const workspace = ctx.workspace(workspaceId);
    if (workspace.archivedAt) throw new Error('Workspace is archived');
    if (!hasWorktree(ctx.runtime(workspaceId)))
      throw new Error('Workspace has no worktree yet');
    return workspace;
  }

  async function slashCommandsAt(projectPath: string) {
    const dirs = [
      path.join(projectPath, '.claude', 'commands'),
      path.join(deps.home, '.claude', 'commands'),
    ];
    const names = await Promise.all(dirs.map((dir) => commandNames(dir)));
    const skills = (await listSkills(deps.home, projectPath))
      .filter((skill) => skill.agents.includes('claude'))
      .map((skill) => skill.name);
    const plugins = await pluginCommands(deps.home, projectPath);
    return [
      ...new Set([...BUILTIN_COMMANDS, ...names.flat(), ...skills, ...plugins]),
    ].sort();
  }

  async function openShell(
    ref: string,
    workspaceId: string,
    preset: TerminalPreset,
    input?: string,
  ) {
    const workspace = workspacePath(workspaceId);
    const repo = ctx.repo(workspace.repoId);
    const env = await scriptEnv(ctx, repo, workspace);
    ctx.terminals.start(ref, {
      cwd: workspace.path,
      env: CLAUDE_PRESETS.includes(preset)
        ? await claudeAccountEnv(
            ctx.claudeTokens,
            env,
            store.state.settings.claudeAccount,
          )
        : env,
      command: TERMINAL_PRESETS[preset] ?? undefined,
      input,
      typeInputAfter: CLAUDE_AUTO_MODE_PROMPT,
    });
    if (preset === 'ship') claudeShipRefs.add(ref);
  }

  function claudeShipRunning(workspaceId: string) {
    return [...claudeShipRefs].some(
      (ref) =>
        ref.startsWith(`${workspaceId}:`) && ctx.terminals.isRunning(ref),
    );
  }

  function assertOwnRef(ref: string, workspaceId: string) {
    if (!ref.startsWith(`${workspaceId}:`))
      throw new Error('Terminal does not belong to workspace');
  }

  function allSessions() {
    return [
      ...store.state.workspaces.flatMap((workspace) => workspace.sessions),
      ...store.state.askChats.map((ask) => ask.session),
    ];
  }

  function addAskChat(repoIds: string[], session: ChatSession): AskChat {
    for (const repoId of repoIds) ctx.repo(repoId);
    const createdAt = deps.now().toISOString();
    const ask = {
      id: deps.newId(),
      repoIds,
      session,
      createdAt,
      lastMessageAt: createdAt,
    };
    store.state.askChats.push(ask);
    return ask;
  }

  function sendPrompt(session: ChatSession, text: string): Promise<Result> {
    return chats.send(session.id, korevPrompt(session, text));
  }

  async function repoIdsByGithubUrl(): Promise<Map<string, string>> {
    const repoIds = new Map<string, string>();
    const origins = await Promise.all(
      store.state.repos.map(async (repo) => ({
        url: (await originGithubUrl(git, repo.path))?.toLowerCase(),
        repoId: repo.id,
      })),
    );
    for (const { url, repoId } of origins)
      if (url && !repoIds.has(url)) repoIds.set(url, repoId);
    return repoIds;
  }

  async function pullRequestInbox(): Promise<Result<InboxPullRequest[]>> {
    const repoIds = await repoIdsByGithubUrl();
    if (!repoIds.size) return ok([]);
    return listInbox(deps.run, deps.env, deps.home, repoIds);
  }

  async function reviewPullRequest(
    repoId: string,
    prNumber: number,
  ): Promise<Result<{ askChatId: string }>> {
    const repo = ctx.repo(repoId);
    const pr = await fetchPrByNumber(gh.run, deps.env, repo.path, prNumber);
    if (!pr)
      return {
        ok: false,
        message: `Could not find pull request #${prNumber} in ${repo.name}.`,
      };
    const reviewing = store.state.askChats.find(
      (ask) => ask.reviewOf === pr.url,
    );
    if (reviewing) {
      restoreAskChat(reviewing.id);
      return ok({ askChatId: reviewing.id });
    }
    const session: ChatSession = {
      ...chatSessionOn(ctx, store.state.settings.reviewModel),
      title: `Review #${pr.number} ${pr.title}`,
    };
    const ask = addAskChat([repoId], session);
    ask.reviewOf = pr.url;
    ask.reReview = {
      headRefOid: pr.headRefOid,
      lastReplyAt: deps.now().toISOString(),
      pending: false,
    };
    store.save();
    ctx.emitState();
    if (store.state.settings.explainReviews)
      ctx.background(
        explainers.start({ kind: 'pr', repoId, number: prNumber }),
      );
    const { prompts } = await repoConfig(ctx, repo);
    const sent = await sendPrompt(
      session,
      withPrompt(inboxReviewPrompt(pr), prompts.code_review),
    );
    return sent.ok ? ok({ askChatId: ask.id }) : sent;
  }

  function findSession(sessionId: string) {
    for (const workspace of store.state.workspaces) {
      const session = workspace.sessions.find(
        (entry) => entry.id === sessionId,
      );
      if (session) return { session, askChatId: null };
    }
    const ask = store.state.askChats.find(
      (entry) => entry.session.id === sessionId,
    );
    return ask ? { session: ask.session, askChatId: ask.id } : null;
  }

  function archiveAskChat(ask: AskChat) {
    ask.archivedAt = deps.now().toISOString();
    saveAndEmit();
  }

  function markAskRead(askChatId: string) {
    const ask = store.state.askChats.find((entry) => entry.id === askChatId);
    if (!ask?.unread) return;
    delete ask.unread;
    delete ask.error;
    saveAndEmit();
  }

  function markWorkspacesRead(workspaceIds: string[]) {
    workflow.markSeen(workspaceIds);
    const unread = workspaceIds
      .map((workspaceId) => ctx.runtime(workspaceId))
      .filter((runtime) => runtime.unread);
    if (!unread.length) return;
    for (const runtime of unread) runtime.unread = false;
    ctx.emitState();
  }

  async function readAskFile(
    askChatId: string,
    file: string,
  ): Promise<AskFile | null> {
    const { askChats, repos, settings } = store.state;
    const ask = askChats.find((entry) => entry.id === askChatId);
    const asked = repos.filter(({ id }) => ask?.repoIds.includes(id));
    const named = asked.filter(({ name }) => file.startsWith(`${name}/`));
    const places = [
      ...named.map((repo) => ({
        repo,
        name: file.slice(repo.name.length + 1),
      })),
      ...asked.map((repo) => ({ repo, name: file })),
    ];
    for (const { repo, name } of places) {
      const checkout = askWorktreePath(settings.workspacesRoot, repo);
      const found = insideWorkspace(checkout, name);
      if (!found) continue;
      const inRepo = path.relative(checkout, found);
      const commit = ask?.commits?.[repo.id] ?? 'HEAD';
      const text = await git.tryRun(checkout, ['show', `${commit}:${inRepo}`]);
      if (text === null || text.length > FILE_MAX_BYTES) continue;
      if (!text.includes(NUL)) return { repoId: repo.id, path: inRepo, text };
    }
    return null;
  }

  function restoreAskChat(askChatId: string) {
    const ask = store.state.askChats.find((entry) => entry.id === askChatId);
    if (!ask?.archivedAt) return;
    delete ask.archivedAt;
    saveAndEmit();
  }

  async function deleteAskChat(askChatId: string) {
    const ask = store.state.askChats.find((entry) => entry.id === askChatId);
    if (!ask) return;
    store.state.askChats = store.state.askChats.filter(
      (entry) => entry !== ask,
    );
    await chats.forget(ask.session.id);
    store.save();
    ctx.emitState();
  }

  function folder(folderId: string) {
    const found = store.state.folders.find((entry) => entry.id === folderId);
    if (!found) throw new NotFoundError('Folder', folderId);
    return found;
  }

  function workspaceFolder(folderId: string) {
    const found = store.state.workspaceFolders.find(
      (entry) => entry.id === folderId,
    );
    if (!found) throw new NotFoundError('Workspace folder', folderId);
    return found;
  }

  function applyMove(moved: MovedOrder) {
    store.state.repos = moved.repos;
    store.state.rootOrder = moved.rootOrder;
    saveAndEmit();
  }

  function saveAndEmit() {
    store.save();
    ctx.emitState();
  }

  async function removeRepoFromAskChats(repo: Repo) {
    const asked = store.state.askChats.filter((ask) =>
      ask.repoIds.includes(repo.id),
    );
    for (const ask of asked) {
      ask.repoIds = ask.repoIds.filter((repoId) => repoId !== repo.id);
      if (!ask.repoIds.length) await deleteAskChat(ask.id);
    }
    await removeWorktree(
      git,
      repo.path,
      askWorktreePath(store.state.settings.workspacesRoot, repo),
    );
  }

  function fitModelToAccount(session: ChatSession | ModelSetting | null) {
    if (session?.agent !== 'claude') return;
    const { settings } = store.state;
    const account = chatClaudeAccount(session, settings);
    Object.assign(
      session,
      fitModel(
        ctx.agentModels(session.agent, account),
        session,
        settings.defaultModels[session.agent],
      ),
    );
  }

  function fitModelsToAccounts() {
    const { settings } = store.state;
    settings.defaultModels = reconcileDefaultModels(
      settings.defaultModels,
      agents,
      (entry) => ctx.agentModels(entry.agent, settings.claudeAccount),
    );
    for (const session of allSessions()) fitModelToAccount(session);
  }

  async function updateSettings(patch: Partial<Settings>) {
    Object.assign(store.state.settings, patch);
    if (patch.theme) deps.applyTheme(patch.theme);
    if (MODEL_SETTINGS.some((key) => key in patch)) fitModelsToAccounts();
    store.save();
    if (REMOTE_SETTINGS.some((key) => key in patch))
      await deps.remote.apply(store.state.settings);
    ctx.emitState();
  }

  async function claudeAccountModelsOf(accountId: string) {
    const env = await claudeAccountEnv(ctx.claudeTokens, deps.env, accountId);
    return claudeModels(deps.run, env);
  }

  async function detectClaudeAccountModels() {
    const ids = store.state.settings.claudeAccounts.map(
      (account) => account.id,
    );
    const detected = await Promise.allSettled(ids.map(claudeAccountModelsOf));
    claudeAccountModels = Object.fromEntries(
      detected.flatMap((result, index) =>
        result.status === 'fulfilled' ? [[ids[index], result.value]] : [],
      ),
    );
  }

  async function refreshAgents() {
    agents = await detectAgents(deps.run, deps.env);
    await detectClaudeAccountModels();
    fitModelsToAccounts();
    store.save();
    ctx.emitState();
  }

  async function checkForUpdates() {
    const latest = await deps.fetchRelease('latest');
    if (latest) {
      update = isNewer(latest.version, deps.appVersion) ? latest : null;
      ctx.emitState();
    }
    return update !== null;
  }

  async function showWhatsNew() {
    if (store.state.settings.lastSeenVersion === deps.appVersion) return;
    whatsNew = await deps.fetchRelease(deps.appVersion);
    ctx.emitState();
  }

  async function dismissWhatsNew() {
    whatsNew = null;
    await updateSettings({ lastSeenVersion: deps.appVersion });
  }

  async function importFromConductor() {
    const repoCountBefore = store.state.repos.length;
    for (const repo of await readConductorRepos(deps.run, deps.env, deps.home))
      await registerRepo(repo.path, repo.scripts);
    const settings = await readConductorSettings(
      deps.home,
      store.state.settings,
    );
    await updateSettings(settings);
    return {
      repos: store.state.repos.length - repoCountBefore,
      settings: Object.keys(settings).length,
    };
  }

  async function sendToActiveSession(
    workspaceId: string,
    sessionId: string,
    text: string,
  ) {
    const workspace = ctx.workspace(workspaceId);
    const session =
      workspace.sessions.find((entry) => entry.id === sessionId) ??
      workspace.sessions[0];
    if (!session) return fail('No chat in this workspace');
    return sendPrompt(session, text);
  }

  const api: KorevApi = {
    getState: async () => snapshot(),
    refreshAgents,
    async addRepo() {
      const dir = await deps.chooseDirectory();
      if (!dir) return ok(null);
      return registerRepo(dir);
    },
    async cloneRepo(url) {
      const name = REPO_NAME_FROM_URL.exec(url.trim())?.[1];
      if (!name) return fail('That does not look like a git URL');
      const destination = path.join(deps.userDataPath, REPOS_DIR, name);
      try {
        await cloneRepo(deps.run, deps.env, url.trim(), destination);
      } catch (error) {
        return fail(errorMessage(error));
      }
      return registerRepo(destination);
    },
    importFromConductor,
    async chooseNotificationSound() {
      const file = await deps.chooseSoundFile();
      if (!file) return false;
      await updateSettings({ notificationSoundFile: file });
      deps.playSound(file);
      return true;
    },
    async removeRepo(repoId) {
      const { state } = store;
      const workspaces = state.workspaces.filter((ws) => ws.repoId === repoId);
      if (workspaces.some(({ id }) => missionMerges.isRunning(id)))
        return fail(MERGE_IS_RUNNING);
      for (const workspace of workspaces) {
        const archived = await archive(workspace.id);
        if (!archived.ok) return archived;
        await deleteWithCheckOutput(workspace.id);
      }
      await removeRepoFromAskChats(ctx.repo(repoId));
      checkRuns.cancel(repoId);
      await removeBaseWorktree(ctx, ctx.repo(repoId));
      state.repos = state.repos.filter((repo) => repo.id !== repoId);
      forgetApprovals(ctx, repoId);
      state.workspaceFolders = state.workspaceFolders.filter(
        (folder) => folder.repoId !== repoId,
      );
      store.save();
      ctx.emitState();
      return ok(undefined);
    },
    async updateRepo(repoId, patch) {
      const repo = ctx.repo(repoId);
      if (patch.defaultBranch?.trim())
        repo.defaultBranch = patch.defaultBranch.trim();
      store.save();
      ctx.emitState();
    },
    async saveRepoSettings(repoId, patch, target) {
      const repo = ctx.repo(repoId);
      if (target === 'file')
        return approveWhatYouSave(ctx, repo, () =>
          saveRepoFile(repo.path, patch),
        );
      applyRepoSettings(repo, patch);
      store.save();
      ctx.emitState();
      return ok(undefined);
    },
    answerCommands: async (repoId, commandIds, allow) =>
      answerCommands(ctx, repoId, commandIds, allow),
    teams: () => listTeams(teamPlaces(ctx)),
    async saveTeam(draft) {
      const saved = await teamSync.changeFiles(() => saveTypedTeam(ctx, draft));
      ctx.background(teamSync.sync());
      return saved;
    },
    async deleteTeam(id) {
      const deleted = await teamSync.changeFiles(() => deleteYourTeam(ctx, id));
      ctx.background(teamSync.sync());
      return deleted;
    },
    teamSyncRepos: () => teamSync.repos(),
    startTeamSync: (repo) => teamSync.start(repo),
    stopTeamSync: async () => teamSync.stop(),
    syncTeams: () => teamSync.sync(),
    chooseSyncedTeam: (file, keep) => teamSync.choose(file, keep),
    convertKorevJson: (repoId) => convertKorevJson(ctx.repo(repoId).path),
    async openRepoSettingsFile(repoId, layer) {
      const file = repoSettingsFile(ctx.repo(repoId).path, layer);
      if (file) await deps.openPath(file);
    },
    async createFolder(name) {
      const created = { id: deps.newId(), name: name.trim() };
      store.state.folders.push(created);
      saveAndEmit();
      return created;
    },
    async renameFolder(folderId, name) {
      folder(folderId).name = name.trim();
      saveAndEmit();
    },
    async deleteFolder(folderId) {
      const { state } = store;
      state.folders = state.folders.filter((entry) => entry.id !== folderId);
      for (const repo of state.repos) {
        if (repo.folderId === folderId) repo.folderId = null;
      }
      saveAndEmit();
    },
    async moveRepo(repoId, destination) {
      ctx.repo(repoId);
      if (destination.folderId !== null) folder(destination.folderId);
      applyMove(movedRepo(store.state, repoId, destination));
    },
    async moveFolder(folderId, beforeId) {
      folder(folderId);
      applyMove(movedFolder(store.state, folderId, beforeId));
    },
    async createWorkspaceFolder(repoId, name) {
      if (repoId !== null) ctx.repo(repoId);
      const created = {
        id: deps.newId(),
        repoId,
        name: name.trim(),
        forLanes: false,
      };
      store.state.workspaceFolders.push(created);
      saveAndEmit();
      return created;
    },
    async renameWorkspaceFolder(folderId, name) {
      const renamed = workspaceFolder(folderId);
      renamed.name = name.trim();
      renamed.forLanes = false;
      saveAndEmit();
    },
    async deleteWorkspaceFolder(folderId) {
      const { state } = store;
      state.workspaceFolders = state.workspaceFolders.filter(
        (entry) => entry.id !== folderId,
      );
      for (const part of [
        ...state.workspaces,
        ...state.askChats,
        ...state.unattendedQueue,
      ]) {
        if (part.folderId === folderId) part.folderId = null;
      }
      saveAndEmit();
    },
    async moveWorkspace(workspaceId, folderId) {
      const workspace = ctx.workspace(workspaceId);
      if (
        folderId !== null &&
        !folderTakes(workspaceFolder(folderId), workspace)
      )
        throw new Error(
          'A workspace can only go in a folder of its repository',
        );
      workspace.folderId = folderId;
      saveAndEmit();
    },
    async moveMission(missionId, folderId) {
      const target = folderId === null ? null : workspaceFolder(folderId);
      const mission = findMission(missions(snapshot()), missionId);
      if (!mission) throw new NotFoundError('Mission', missionId);
      if (target) {
        target.forLanes = false;
        if (mission.repoIds.some((repoId) => !folderTakes(target, { repoId })))
          target.repoId = null;
      }
      const { workspaces, askChats, unattendedQueue } = store.state;
      const parts = new Set([
        mission.id,
        ...mission.workspaces.map(({ id }) => id),
      ]);
      for (const part of [...workspaces, ...askChats, ...unattendedQueue])
        if (parts.has(part.id)) part.folderId = folderId;
      saveAndEmit();
    },
    async createWorkspaces(repoIds, task, source, chosen) {
      const team = await pickTeam(ctx, chosen, repoIds);
      if (!team.ok) return team;
      return createWorkspaces(
        ctx,
        repoIds,
        task && leadTask(ctx, task, team.value, { picksModel: true }),
        chats.send,
        null,
        source,
        team.value,
      );
    },
    async startFromAsk(askChatId, chosen) {
      const ask = store.state.askChats.find((entry) => entry.id === askChatId);
      if (!ask) return fail('Ask chat not found');
      if (chats.isRunning(ask.session.id))
        return fail('Wait for the answer to finish');
      const team = await pickTeam(ctx, chosen, ask.repoIds);
      if (!team.ok) return team;
      const history = await chats.transcript(ask.session.id);
      const plan = latestPlan(history);
      const task: SendOptions = {
        text: plan ? IMPLEMENT_PLAN_TASK : IMPLEMENT_CONVERSATION_TASK,
        agent: ask.session.agent,
        model: ask.session.model,
        effort: ask.session.effort,
        planMode: false,
        fast: ask.session.fast,
        claudeAccount: ask.session.claudeAccount,
      };
      const created = createWorkspaces(
        ctx,
        ask.repoIds,
        leadTask(ctx, task, team.value, { picksModel: true }),
        sendWithHistory(history, () => deleteAskChat(askChatId)),
        plan,
        undefined,
        team.value,
      );
      if (!created.ok || !ask.folderId) return created;
      for (const workspace of created.value) workspace.folderId = ask.folderId;
      saveAndEmit();
      return created;
    },
    async openPrAsWorkspace(workspaceId, prNumber) {
      const origin = ctx.workspace(workspaceId);
      const pr = trackedPr(workspaceId, prNumber);
      if (!pr) return fail(`Pull request #${prNumber} is not tracked here`);
      const chat = chatThatOpened(origin, pr.url);
      if (chat && chats.isRunning(chat.id))
        return fail('Wait for the agent to finish');
      const created = createWorkspaces(
        ctx,
        [origin.repoId],
        null,
        chats.send,
        null,
        prSource(origin, pr),
      );
      if (!created.ok) return created;
      const [workspace] = created.value;
      const sessionId = await moveChat(chat, workspace);
      origin.prs = origin.prs.filter((tracked) => tracked.url !== pr.url);
      workspace.prs = [{ url: pr.url, sessionId }];
      ctx.runtime(workspace.id).prs = [pr];
      store.save();
      ctx.emitState();
      ctx.background(refreshPrs(origin.id).catch(() => null));
      return ok(workspace);
    },
    listBranches: (repoId) => listBranches(git, ctx.repo(repoId).path),
    listPullRequests: (repoId, query) =>
      listPullRequests(deps.run, deps.env, ctx.repo(repoId).path, query),
    listIssues: (repoId, query) =>
      listIssues(deps.run, deps.env, ctx.repo(repoId).path, query),
    pullRequestInbox,
    pullRequest: (repoId, prNumber) => readPullRequest(ctx, repoId, prNumber),
    postPrReview: (repoId, prNumber, review) =>
      postPrReview(ctx, repoId, prNumber, review),
    reviewPullRequest,
    async setBaseBranch(workspaceId, branch) {
      const workspace = ctx.workspace(workspaceId);
      if (!branch.trim()) return;
      workspace.baseBranch = branch.trim();
      store.save();
      ctx.emitState();
      ctx.background(refreshStats(ctx, workspace));
    },
    async setKeepAfterMerge(workspaceId, keep) {
      ctx.workspace(workspaceId).keepAfterMerge = keep;
      saveAndEmit();
    },
    async pauseAgentReview(workspaceId, paused) {
      workflow.setPaused(workspaceId, paused);
    },
    async runAgentReview(workspaceId) {
      askAgain(ctx, ctx.workspace(workspaceId).repoId);
      return workflow.run(workspaceId);
    },
    checkOutput: (workspaceId, runId) => checkRuns.output(workspaceId, runId),
    async sendFailedChecks(workspaceId) {
      askAgain(ctx, ctx.workspace(workspaceId).repoId);
      return workflow.sendFailedChecks(workspaceId);
    },
    findChecks: (repoId) => findChecks(ctx.repo(repoId).path),
    tryCheck(repoId, check) {
      askAgain(ctx, repoId);
      const tried = checkRuns.tryOut(ctx.repo(repoId), check);
      ctx.background(tried);
      return tried;
    },
    async stopTry(repoId) {
      checkRuns.cancel(repoId);
    },
    async queueUnattended(task) {
      ctx.repo(task.repoId);
      unattendedQueue.add([task]);
    },
    async removeQueuedTask(taskId) {
      unattendedQueue.remove(taskId);
    },
    async moveQueuedTask(taskId, index) {
      unattendedQueue.move(taskId, index);
    },
    async setUnattended(workspaceId, unattended, goal = false) {
      const workspace = ctx.workspace(workspaceId);
      workspace.unattended = unattended;
      workspace.goal = unattended && goal;
      if (unattended) {
        for (const session of workspace.sessions) session.planMode = false;
        armWorkflow(workspace, workspace.sessions[0]?.id ?? null);
      }
      saveAndEmit();
    },
    async setKeepPrReady(workspaceId, keep) {
      setKeepsPrReady(ctx.workspace(workspaceId), store.state.settings, keep);
      saveAndEmit();
    },
    async dismissPrProblems(workspaceId) {
      const workspace = ctx.workspace(workspaceId);
      workspace.prProblemsDismissed = ctx
        .runtime(workspaceId)
        .prs.flatMap(prProblems)
        .map((found) => found.key);
      saveAndEmit();
    },
    untrackPr,
    async renameWorkspace(workspaceId, label) {
      const workspace = ctx.workspace(workspaceId);
      // Linked workspaces show under one name, so they share the label.
      const renamed = workspace.groupId
        ? store.state.workspaces.filter(
            (ws) => ws.groupId === workspace.groupId,
          )
        : [workspace];
      for (const ws of renamed) ws.label = label.trim() || null;
      saveAndEmit();
    },
    async workspaceConfig(workspaceId) {
      const workspace = workspacePath(workspaceId);
      const config = await workspaceConfig(ctx, workspace);
      return {
        ...config,
        previewUrls: config.previewUrls.map((preview) => ({
          ...preview,
          url: expandPort(preview.url, workspace.port),
        })),
      };
    },
    repoConfig: (repoId) =>
      loadRepoSettingsView(ctx.repo(repoId), store.state.settings),
    listSkills: (repoId) => listSkills(deps.home, ctx.repo(repoId).path),
    async repoIcon(repoId) {
      const repoPath = ctx.repo(repoId).path;
      const favicon = await repoFavicon(repoPath);
      if (favicon) return favicon;
      const owner = await originOwner(git, repoPath);
      return owner ? githubAvatar(owner) : null;
    },
    repoGithubUrl: (repoId) => originGithubUrl(git, ctx.repo(repoId).path),
    async startReview(workspaceId) {
      const workspace = workspacePath(workspaceId);
      const session = chatSessionOn(ctx, store.state.settings.reviewModel);
      const text = await actionPrompt(
        workspaceId,
        'code_review',
        reviewPrompt(ctx.runtime(workspaceId).prs),
      );
      workspace.sessions.push(session);
      const sent = await sendPrompt(session, text);
      return sent.ok ? ok(session.id) : sent;
    },
    archiveWorkspace: (workspaceId) => archive(workspaceId),
    archiveMission,
    restoreMission,
    pauseMission: (workspaceId) => missionPauses.pause(workspaceId, 'you'),
    resumeMission: (workspaceId) => costLimits.resume(workspaceId),
    answerCostLimit: (workspaceId, answer) =>
      costLimits.answer(workspaceId, answer),
    retryWorkspace: async (workspaceId) => retryCreation(ctx, workspaceId),
    resumeRun: (runId) => orchestration.resumeRun(runId),
    resumeTask: (runId, taskId) => orchestration.resumeTask(runId, taskId),
    answerQuestion: (runId, questionId, answer) =>
      orchestration.answerQuestion(runId, questionId, answer),
    resolveGate: (runId, gateId, choice) =>
      orchestration.resolveGate(runId, gateId, choice),
    async toggleSpotlight(workspaceId) {
      const workspace = workspacePath(workspaceId);
      const repo = ctx.repo(workspace.repoId);
      if (spotlight.active()[repo.id] === workspaceId)
        return spotlight.disable(repo.id);
      if (!(await repoConfig(ctx, repo)).spotlightTesting)
        return {
          ok: false,
          message: `Spotlight testing is off for ${repo.name}.`,
        };
      return spotlight.enable(repo, workspace);
    },
    restoreWorkspace: (workspaceId) => restoreWorkspace(ctx, workspaceId),
    deleteWorkspace: deleteWithCheckOutput,
    async focusAsk(askChatId) {
      focusedAskChatId = askChatId;
      if (askChatId) markAskRead(askChatId);
    },
    async focusWorkspaces(workspaceIds) {
      ctx.focusedWorkspaceIds = workspaceIds;
      markWorkspacesRead(workspaceIds);
    },
    async markRead(id) {
      markAskRead(id);
      if (store.state.workspaces.some((workspace) => workspace.id === id))
        markWorkspacesRead([id]);
    },
    async openKorevChat() {
      const existing = store.state.askChats.find((ask) => ask.korev);
      if (existing) {
        restoreAskChat(existing.id);
        return existing;
      }
      const ask = addAskChat([], {
        ...newChatSession(ctx, store.state.settings.defaultAgent),
        title: KOREV_CHAT_TITLE,
      });
      ask.korev = true;
      saveAndEmit();
      return ask;
    },
    async createAskChat(repoIds) {
      const ask = addAskChat(
        repoIds,
        newChatSession(ctx, store.state.settings.defaultAgent),
      );
      store.save();
      ctx.emitState();
      return ask;
    },
    startExplainer: (target) => explainers.start(target),
    explainer: (sessionId) => explainers.get(sessionId),
    updateExplainer: (sessionId) => explainers.update(sessionId),
    deleteAskChat,
    async archiveAskChat(askChatId) {
      const ask = store.state.askChats.find((entry) => entry.id === askChatId);
      if (!ask || ask.archivedAt) return;
      archiveAskChat(ask);
      await api.stop(ask.session.id);
    },
    restoreAskChat: async (askChatId) => restoreAskChat(askChatId),
    readAskFile,
    createAutomation: async (draft) => automations.create(draft),
    updateAutomation: async (automationId, patch) =>
      automations.update(automationId, patch),
    deleteAutomation: (automationId) => automations.remove(automationId),
    runAutomation: (automationId) => automations.runNow(automationId),
    newSession: async (workspaceId, agent) =>
      addSession(ctx.workspace(workspaceId), agent),
    async closeSession(workspaceId, sessionId) {
      const workspace = ctx.workspace(workspaceId);
      if (workspace.sessions.length <= 1) return;
      workflow.chatClosed(sessionId);
      workspace.sessions = workspace.sessions.filter(
        (entry) => entry.id !== sessionId,
      );
      await chats.forget(sessionId);
      store.save();
      ctx.emitState();
    },
    async updateSession(sessionId, patch) {
      const session = allSessions().find((entry) => entry.id === sessionId);
      if (!session) return;
      if (patch.agent && patch.agent !== session.agent) {
        if (ctx.runningSessions.has(sessionId)) return;
        switchAgent(session, patch.agent);
        session.effort = store.state.settings.defaultEffort[patch.agent];
      }
      if (patch.model) session.model = patch.model;
      if (patch.effort) session.effort = patch.effort;
      if (patch.fast !== undefined) session.fast = patch.fast;
      if (patch.planMode !== undefined) session.planMode = patch.planMode;
      if (patch.title?.trim()) session.title = patch.title.trim();
      if (patch.pendingPlan === null) delete session.pendingPlan;
      if (patch.claudeAccount === DEFAULT_CLAUDE_ACCOUNT)
        delete session.claudeAccount;
      else if (patch.claudeAccount !== undefined)
        session.claudeAccount = patch.claudeAccount;
      if (patch.claudeAccount !== undefined) fitModelToAccount(session);
      store.save();
      ctx.emitState();
    },
    transcript: (sessionId) => chats.transcript(sessionId),
    send,
    stop: async (sessionId) => chats.stop(sessionId),
    sendQueuedNow: (sessionId, itemId) =>
      chats.sendQueuedNow(sessionId, itemId),
    removeQueued: (sessionId, itemId) => chats.removeQueued(sessionId, itemId),
    async respondPermission(sessionId, itemId, response) {
      const answered = chats.respondPermission(sessionId, itemId, response);
      if (!answered.ok || !response.allow) return answered;
      return startApprovedPlan(
        sessionId,
        itemId,
        response.lanes ?? [],
        Boolean(response.unattended),
      );
    },
    approvePlan,
    approveMissionPlan: (workspaceId, tasks, planId) =>
      orchestration.approvePlan(workspaceId, tasks, planId),
    handoffPlan,
    async revert(sessionId, itemId) {
      const reverted = await chats.revert(sessionId, itemId);
      if (reverted.ok && missionPauses.wasStopped(sessionId))
        giveUpStoppedChat(sessionId);
      return reverted;
    },
    async changes(workspaceId) {
      const workspace = workspacePath(workspaceId);
      if (!workspace.archivedAt) return refreshStats(ctx, workspace);
      return changedFiles(git, workspace.path, workspace.baseBranch).catch(
        () => [],
      );
    },
    async fileDiff(workspaceId, file, range) {
      const workspace = workspacePath(workspaceId);
      if (range) return rangeFileDiff(git, workspace.path, range, file);
      return fileDiff(git, workspace.path, workspace.baseBranch, file);
    },
    rangeChanges: (workspaceId, range) =>
      rangeFiles(git, workspacePath(workspaceId).path, range),
    searchFiles: (workspaceId, query, options) =>
      searchFiles(git, workspacePath(workspaceId).path, query, options),
    searchChats: (query) => chats.search(query),
    async writeFile(workspaceId, file, contents) {
      const target = insideWorkspace(workspacePath(workspaceId).path, file);
      if (!target) return fail('That file is outside the workspace');
      try {
        await writeFile(target, contents);
      } catch (error) {
        return fail(errorMessage(error));
      }
      ctx.background(refreshStats(ctx, ctx.workspace(workspaceId)));
      return ok(undefined);
    },
    async prThreads(workspaceId, prUrl) {
      const workspace = workspacePath(workspaceId);
      return fetchPrThreads(deps.run, deps.env, workspace.path, prUrl);
    },
    async listFiles(workspaceId) {
      return listFiles(git, workspacePath(workspaceId).path);
    },
    readFile: (workspaceId, file) =>
      readTextFile(
        readablePath(workspacePath(workspaceId).path, deps.home, file),
      ),
    readImage: (sessionId, file) =>
      imageDataUrl(readablePath(sessionRoot(sessionId), deps.home, file)),
    async showFileMenu(workspaceId, file) {
      deps.showFileMenu(
        readablePath(workspacePath(workspaceId).path, deps.home, file),
      );
    },
    async listArtifacts(workspaceId) {
      return listArtifacts(workspacePath(workspaceId).path);
    },
    readWorkspaceImage: (workspaceId, file) =>
      imageDataUrl(
        readablePath(workspacePath(workspaceId).path, deps.home, file),
      ),
    prStatuses: (workspaceId) => refreshPrs(workspaceId),
    async prChecks(workspaceId, prUrl) {
      const prs = ctx.runtime(workspaceId).prs;
      return prs.find((pr) => pr.url === prUrl)?.checks ?? [];
    },
    async mergePr(workspaceId, prNumber) {
      const workspace = workspacePath(workspaceId);
      const pr = trackedPr(workspaceId, prNumber);
      if (!pr) return fail(`Pull request #${prNumber} is not tracked here`);
      const problem = await afterChecks(workspace, pr, () =>
        mergeInto(workspace, pr),
      );
      const refreshed = await refreshPrs(workspaceId);
      if (problem) return fail(problem);
      const now = refreshed.find((entry) => entry.url === pr.url);
      return ok(now?.state === 'MERGED' ? 'merged' : 'accepted');
    },
    mergeMission: (missionId, confirmed) =>
      missionMerges.start(missionId, confirmed),
    async stopMissionMerge(missionId) {
      missionMerges.stop(missionId);
    },
    async createPr(workspaceId, sessionId) {
      const workspace = ctx.workspace(workspaceId);
      askAgain(ctx, workspace.repoId);
      const checked = await workflow.createPr(workspaceId, sessionId);
      if (checked) return checked;
      return sendToActiveSession(
        workspaceId,
        sessionId,
        await actionPrompt(
          workspaceId,
          'create_pr',
          createPrPrompt(workspace.baseBranch),
        ),
      );
    },
    async resolveConflicts(workspaceId, sessionId, prNumber) {
      const workspace = ctx.workspace(workspaceId);
      const pr = trackedPr(workspaceId, prNumber);
      if (!pr) return fail(`Pull request #${prNumber} is not tracked here`);
      return sendToActiveSession(
        workspaceId,
        sessionId,
        await actionPrompt(
          workspaceId,
          'resolve_merge_conflicts',
          onPrBranch(
            resolveConflictsPrompt(workspace.baseBranch),
            pr,
            workspace.branch,
          ),
        ),
      );
    },
    async saveAttachment(workspaceId, name, base64) {
      if (!workspaceId)
        return ok(
          await writeAttachment(
            attachmentsDir(deps.userDataPath),
            name,
            base64,
            deps.now(),
          ),
        );
      const workspace = workspacePath(workspaceId);
      const saved = await writeAttachment(
        path.join(workspace.path, CONTEXT_DIR, ATTACHMENTS_DIR),
        name,
        base64,
        deps.now(),
      );
      return ok(path.relative(workspace.path, saved));
    },
    slashCommands: (workspaceId) =>
      slashCommandsAt(workspacePath(workspaceId).path),
    repoSlashCommands: (repoId) => slashCommandsAt(ctx.repo(repoId).path),
    async fixChecks(workspaceId, sessionId, prNumber) {
      const pr = trackedPr(workspaceId, prNumber);
      if (!pr) return fail(`Pull request #${prNumber} is not tracked here`);
      return sendToActiveSession(
        workspaceId,
        sessionId,
        await actionPrompt(
          workspaceId,
          'fix_errors',
          onPrBranch(
            fixChecksPrompt(pr.checks),
            pr,
            ctx.workspace(workspaceId).branch,
          ),
        ),
      );
    },
    async openIn(workspaceId, editorId: EditorId) {
      const workspace = workspacePath(workspaceId);
      const editor = EDITORS.find((entry) => entry.id === editorId);
      if (!editor) return fail('Unknown app');
      if (!editor.app) {
        await deps.openPath(workspace.path);
        return ok(undefined);
      }
      const result = await deps.run(
        'open',
        ['-a', editor.app, workspace.path],
        {
          env: deps.env,
          timeoutMs: 15_000,
        },
      );
      return result.exitCode === 0
        ? ok(undefined)
        : fail(result.stderr.trim() || `Could not open ${editor.label}`);
    },
    openExternal: (url) => deps.openExternal(url),
    updateSettings,
    async enableCommitSigning() {
      const enabled = await enableCommitSigning(
        deps.run,
        deps.env,
        deps.fs,
        signingKey(deps.userDataPath, deps.signer),
      );
      if (enabled.ok) await updateSettings({ signAgentCommits: true });
      return enabled;
    },
    async addClaudeAccount(name, token) {
      const account = { id: deps.newId(), name: name.trim() };
      const setupToken = cleanSetupToken(token);
      if (!account.name) return fail(MISSING_ACCOUNT_NAME);
      if (!isSetupToken(setupToken)) return fail(NOT_A_SETUP_TOKEN);
      await ctx.claudeTokens.save(account.id, setupToken);
      claudeAccountModels = {
        ...claudeAccountModels,
        [account.id]: await claudeAccountModelsOf(account.id),
      };
      await updateSettings({
        claudeAccounts: [...store.state.settings.claudeAccounts, account],
      });
      return ok(account);
    },
    async removeClaudeAccount(accountId) {
      const {
        claudeAccounts,
        claudeAccount,
        reviewModel,
        explainModel,
        autoTeam,
      } = store.state.settings;
      const tasksOnAccount = [
        reviewModel,
        explainModel,
        autoTeam.builder,
      ].filter((task) => task?.claudeAccount === accountId);
      const teamAgents = store.state.workspaces.flatMap(({ teamCopy }) =>
        teamCopy ? [teamCopy.lead, ...teamCopy.roles] : [],
      );
      for (const usesAccount of [
        ...allSessions(),
        ...tasksOnAccount,
        ...teamAgents,
      ])
        if (usesAccount?.claudeAccount === accountId)
          delete usesAccount.claudeAccount;
      delete claudeAccountModels[accountId];
      await updateSettings({
        claudeAccounts: claudeAccounts.filter(
          (account) => account.id !== accountId,
        ),
        claudeAccount: claudeAccount === accountId ? null : claudeAccount,
      });
      for (const task of tasksOnAccount) fitModelToAccount(task);
      store.save();
      ctx.emitState();
      await ctx.claudeTokens.remove(accountId);
    },
    remotePairing: () => deps.remote.pairing(),
    revokeRemoteDevices: () => deps.remote.revoke(),
    registerPushToken: (token) => deps.remote.registerPushToken(token),
    unregisterPushToken: (token) => deps.remote.unregisterPushToken(token),
    prepareDictation: async () => deps.dictation.prepare(),
    transcribe: (audioBase64) =>
      deps.dictation.transcribe(
        audioBase64,
        store.state.settings.dictationLanguage,
      ),
    cancelDictation: async () => deps.dictation.cancel(),
    runVoiceCommand: (spoken, options) => voice.run(spoken, options),
    checkForUpdates,
    installUpdate: async () =>
      update ? deps.installUpdate(update) : fail('No update is available'),
    dismissWhatsNew,
    async openTerminal(ref, workspaceId, kind, size, preset = 'shell', input) {
      assertOwnRef(ref, workspaceId);
      if (kind === 'shell' && !ctx.terminals.isRunning(ref)) {
        await openShell(ref, workspaceId, preset, input);
        ctx.emitState();
      }
      return ok(ctx.terminals.attach(ref, size) ?? '');
    },
    startScript: async (workspaceId, kind, scriptId) => {
      const workspace = workspacePath(workspaceId);
      askAgain(ctx, workspace.repoId);
      return new Promise((resolve, reject) => {
        const started = startScript(
          ctx,
          workspace,
          kind,
          scriptId ?? null,
          () => resolve(ok(undefined)),
        );
        started.then(resolve, reject);
        ctx.background(started.catch(() => undefined));
      });
    },
    async stopScript(workspaceId, kind) {
      if (!isScriptKind(kind)) return;
      ctx.terminals.close(terminalRef(workspaceId, kind));
      ctx.emitState();
    },
    scriptOutput: async (workspaceId, kind) =>
      isScriptKind(kind)
        ? ctx.terminals.output(terminalRef(workspaceId, kind))
        : null,
    writeTerminal: async (ref, data) => ctx.terminals.write(ref, data),
    resizeTerminal: async (ref, size) => ctx.terminals.resize(ref, size),
    async closeTerminal(ref) {
      ctx.terminals.close(ref);
      ctx.emitState();
    },
  };

  ctx.background(refreshAgents());
  for (const workspace of activeWorkspaces(ctx))
    ctx.background(refreshStats(ctx, workspace));
  ctx.background(refreshAllPrs());
  const prWatch = setInterval(
    () => ctx.background(refreshAllPrs()),
    PR_POLL_MS,
  );
  automations.tick();
  const automationWatch = setInterval(automations.tick, AUTOMATION_TICK_MS);
  ctx.background(teamSync.sync());
  const teamSyncWatch = setInterval(
    () => ctx.background(teamSync.sync()),
    TEAM_SYNC_MS,
  );
  startsQueuedTasks = true;
  unattendedQueue.startWaiting();

  return {
    api,
    runningAgents: () => ctx.runningSessions.size,
    hasBackgroundWork: () =>
      ctx.runningSessions.size > 0 ||
      store.state.automations.some((automation) => automation.enabled),
    settings: () => store.state.settings,
    updateSettings,
    showWhatsNew,
    emitState: () => ctx.emitState(),
    async shutdown() {
      shuttingDown = true;
      checkRuns.cancelAll();
      startsQueuedTasks = false;
      wakeOnShutdown.forEach((wake) => wake());
      clearInterval(prWatch);
      clearInterval(automationWatch);
      clearInterval(teamSyncWatch);
      teamSync.close();
      closeApprovals(ctx);
      await spotlight.disableAll();
      await ctx.settled();
      await chats.shutdown();
      await ctx.settled();
      ctx.terminals.closeAll();
      await deps.fs.remove(cliUrlPath);
      await agentServer.close();
      await store.flush();
    },
  };
}
