import type { PrReview } from './pr-review';
import type {
  AgentKind,
  Announcement,
  AppCommand,
  AskChat,
  AskFile,
  Automation,
  AutomationDraft,
  AppState,
  ChatItem,
  ChatMatch,
  ChatSession,
  ChatUpdate,
  ClaudeAccount,
  EditorId,
  FileChange,
  FileContents,
  FoundChecks,
  RepoCheck,
  TriedCheck,
  InboxPullRequest,
  IssueSummary,
  ListeningState,
  MergeOutcome,
  MergingPr,
  NewUnattendedTask,
  PermissionResponse,
  PlanLane,
  PlannedTask,
  PullRequestDetails,
  PullRequestSummary,
  RemotePairing,
  RepoConfig,
  SearchMatch,
  SearchOptions,
  TurnRange,
  WorkspaceSource,
  PrCheck,
  PrStatus,
  PrThread,
  Repo,
  RepoFolder,
  Result,
  ScriptKind,
  SendOptions,
  Settings,
  Skill,
  TerminalExit,
  TerminalKind,
  TerminalPreset,
  TerminalOutput,
  TerminalSize,
  VoiceReply,
  Workspace,
  WorkspaceFolder,
} from './model';
import type { CostLimitAnswer } from './mission-cost';
import type { Explainer, ExplainerOpened, ExplainerTarget } from './explainer';
import type { NewWorkspaceLink } from './korev-link';
import type {
  RepoLayer,
  RepoSettingsPatch,
  RepoSettingsTarget,
  RepoSettingsView,
} from './repo-settings';
import type { SyncSide } from './team-sync';
import type { TeamDraft, TeamEntry } from './teams';

export interface KorevApi {
  getState(): Promise<AppState>;
  refreshAgents(): Promise<void>;
  addRepo(): Promise<Result<Repo | null>>;
  cloneRepo(url: string): Promise<Result<Repo>>;
  importFromConductor(): Promise<{ repos: number; settings: number }>;
  chooseNotificationSound(): Promise<boolean>;
  removeRepo(repoId: string): Promise<Result>;
  updateRepo(repoId: string, patch: { defaultBranch?: string }): Promise<void>;
  saveRepoSettings(
    repoId: string,
    patch: RepoSettingsPatch,
    target: RepoSettingsTarget,
  ): Promise<Result>;
  convertKorevJson(repoId: string): Promise<Result>;
  teams(): Promise<TeamEntry[]>;
  saveTeam(draft: TeamDraft): Promise<Result<string>>;
  deleteTeam(id: string): Promise<Result>;
  teamSyncRepos(): Promise<Result<string[]>>;
  startTeamSync(repo: string | null): Promise<Result>;
  stopTeamSync(): Promise<void>;
  syncTeams(): Promise<void>;
  chooseSyncedTeam(file: string, keep: SyncSide): Promise<Result>;
  approveMissionPlan(
    workspaceId: string,
    tasks: PlannedTask[],
    planId: string,
  ): Promise<Result>;
  answerCommands(
    repoId: string,
    commandIds: string[],
    allow: boolean,
  ): Promise<void>;
  openRepoSettingsFile(repoId: string, layer: RepoLayer): Promise<void>;
  toggleSpotlight(workspaceId: string): Promise<Result>;
  createFolder(name: string): Promise<RepoFolder>;
  renameFolder(folderId: string, name: string): Promise<void>;
  deleteFolder(folderId: string): Promise<void>;
  moveRepo(
    repoId: string,
    target: { folderId: string | null; beforeId: string | null },
  ): Promise<void>;
  moveFolder(folderId: string, beforeId: string | null): Promise<void>;
  createWorkspaceFolder(
    repoId: string | null,
    name: string,
  ): Promise<WorkspaceFolder>;
  renameWorkspaceFolder(folderId: string, name: string): Promise<void>;
  deleteWorkspaceFolder(folderId: string): Promise<void>;
  moveWorkspace(workspaceId: string, folderId: string | null): Promise<void>;
  moveMission(missionId: string, folderId: string | null): Promise<void>;
  createWorkspaces(
    repoIds: string[],
    task: SendOptions | null,
    source?: WorkspaceSource,
    team?: string,
  ): Promise<Result<Workspace[]>>;
  openPrAsWorkspace(
    workspaceId: string,
    prNumber: number,
  ): Promise<Result<Workspace>>;
  listBranches(repoId: string): Promise<string[]>;
  listPullRequests(
    repoId: string,
    query?: string,
  ): Promise<PullRequestSummary[]>;
  listIssues(repoId: string, query?: string): Promise<IssueSummary[]>;
  pullRequestInbox(): Promise<Result<InboxPullRequest[]>>;
  pullRequest(
    repoId: string,
    prNumber: number,
  ): Promise<Result<PullRequestDetails>>;
  postPrReview(
    repoId: string,
    prNumber: number,
    review: PrReview,
  ): Promise<Result>;
  reviewPullRequest(
    repoId: string,
    prNumber: number,
  ): Promise<Result<{ askChatId: string }>>;
  setBaseBranch(workspaceId: string, branch: string): Promise<void>;
  setKeepAfterMerge(workspaceId: string, keep: boolean): Promise<void>;
  setKeepPrReady(workspaceId: string, keep: boolean): Promise<void>;
  pauseAgentReview(workspaceId: string, paused: boolean): Promise<void>;
  setUnattended(
    workspaceId: string,
    unattended: boolean,
    goal?: boolean,
  ): Promise<void>;
  runAgentReview(workspaceId: string): Promise<Result>;
  checkOutput(workspaceId: string, runId: string): Promise<string | null>;
  sendFailedChecks(workspaceId: string): Promise<Result>;
  findChecks(repoId: string): Promise<FoundChecks>;
  tryCheck(repoId: string, check: RepoCheck): Promise<TriedCheck | null>;
  stopTry(repoId: string): Promise<void>;
  queueUnattended(task: NewUnattendedTask): Promise<void>;
  removeQueuedTask(taskId: string): Promise<void>;
  moveQueuedTask(taskId: string, index: number): Promise<void>;
  dismissPrProblems(workspaceId: string): Promise<void>;
  untrackPr(workspaceId: string, prUrl: string): Promise<void>;
  renameWorkspace(workspaceId: string, label: string): Promise<void>;
  workspaceConfig(workspaceId: string): Promise<RepoConfig>;
  repoConfig(repoId: string): Promise<RepoSettingsView>;
  listSkills(repoId: string): Promise<Skill[]>;
  repoIcon(repoId: string): Promise<string | null>;
  repoGithubUrl(repoId: string): Promise<string | null>;
  startReview(workspaceId: string): Promise<Result<string>>;
  startExplainer(target: ExplainerTarget): Promise<Result<ExplainerOpened>>;
  explainer(sessionId: string): Promise<Explainer | null>;
  updateExplainer(sessionId: string): Promise<Result>;
  resumeRun(runId: string): Promise<Result>;
  resumeTask(runId: string, taskId: string): Promise<Result>;
  answerQuestion(
    runId: string,
    questionId: string,
    answer: string,
  ): Promise<Result>;
  resolveGate(runId: string, gateId: string, choice: string): Promise<Result>;
  archiveWorkspace(workspaceId: string): Promise<Result>;
  archiveMission(workspaceIds: string[]): Promise<Result>;
  restoreMission(workspaceIds: string[]): Promise<Result>;
  pauseMission(workspaceId: string): Promise<Result>;
  resumeMission(workspaceId: string): Promise<Result>;
  answerCostLimit(
    workspaceId: string,
    answer: CostLimitAnswer,
  ): Promise<Result>;
  retryWorkspace(workspaceId: string): Promise<Result>;
  restoreWorkspace(workspaceId: string): Promise<Result>;
  deleteWorkspace(workspaceId: string): Promise<void>;
  focusWorkspaces(workspaceIds: string[]): Promise<void>;
  focusAsk(askChatId: string | null): Promise<void>;
  markRead(id: string): Promise<void>;
  createAskChat(repoIds: string[]): Promise<AskChat>;
  openKorevChat(): Promise<AskChat>;
  deleteAskChat(askChatId: string): Promise<void>;
  archiveAskChat(askChatId: string): Promise<void>;
  restoreAskChat(askChatId: string): Promise<void>;
  readAskFile(askChatId: string, file: string): Promise<AskFile | null>;
  createAutomation(draft: AutomationDraft): Promise<Automation>;
  updateAutomation(
    automationId: string,
    patch: Partial<AutomationDraft>,
  ): Promise<void>;
  deleteAutomation(automationId: string): Promise<void>;
  runAutomation(automationId: string): Promise<Result<string>>;
  startFromAsk(askChatId: string, team?: string): Promise<Result<Workspace[]>>;
  newSession(workspaceId: string, agent: AgentKind): Promise<ChatSession>;
  closeSession(workspaceId: string, sessionId: string): Promise<void>;
  updateSession(
    sessionId: string,
    patch: {
      agent?: AgentKind;
      model?: string;
      effort?: string;
      fast?: boolean;
      planMode?: boolean;
      title?: string;
      pendingPlan?: null;
      claudeAccount?: string | null;
    },
  ): Promise<void>;
  transcript(sessionId: string): Promise<ChatItem[]>;
  send(sessionId: string, options: SendOptions): Promise<Result>;
  stop(sessionId: string): Promise<void>;
  sendQueuedNow(sessionId: string, itemId: string): Promise<Result>;
  removeQueued(sessionId: string, itemId: string): Promise<Result>;
  respondPermission(
    sessionId: string,
    itemId: string,
    response: PermissionResponse,
  ): Promise<Result>;
  approvePlan(
    sessionId: string,
    lanes: PlanLane[],
    unattended?: boolean,
  ): Promise<Result>;
  handoffPlan(sessionId: string): Promise<Result<string>>;
  revert(sessionId: string, itemId: string): Promise<Result<string>>;
  saveAttachment(
    workspaceId: string | null,
    name: string,
    base64: string,
  ): Promise<Result<string>>;
  slashCommands(workspaceId: string): Promise<string[]>;
  repoSlashCommands(repoId: string): Promise<string[]>;
  createPr(workspaceId: string, sessionId: string): Promise<Result>;
  fixChecks(
    workspaceId: string,
    sessionId: string,
    prNumber: number,
  ): Promise<Result>;
  resolveConflicts(
    workspaceId: string,
    sessionId: string,
    prNumber: number,
  ): Promise<Result>;
  changes(workspaceId: string): Promise<FileChange[]>;
  fileDiff(
    workspaceId: string,
    path: string,
    range?: TurnRange | null,
  ): Promise<string>;
  rangeChanges(workspaceId: string, range: TurnRange): Promise<FileChange[]>;
  searchFiles(
    workspaceId: string,
    query: string,
    options: SearchOptions,
  ): Promise<SearchMatch[]>;
  searchChats(query: string): Promise<ChatMatch[]>;
  writeFile(
    workspaceId: string,
    path: string,
    contents: string,
  ): Promise<Result>;
  prThreads(workspaceId: string, prUrl: string): Promise<PrThread[]>;
  listFiles(workspaceId: string): Promise<string[]>;
  readFile(workspaceId: string, path: string): Promise<FileContents>;
  readImage(sessionId: string, path: string): Promise<string | null>;
  listArtifacts(workspaceId: string): Promise<string[]>;
  showFileMenu(workspaceId: string, path: string): Promise<void>;
  readWorkspaceImage(workspaceId: string, path: string): Promise<string | null>;
  prStatuses(workspaceId: string): Promise<PrStatus[]>;
  prChecks(workspaceId: string, prUrl: string): Promise<PrCheck[]>;
  mergePr(workspaceId: string, prNumber: number): Promise<Result<MergeOutcome>>;
  mergeMission(missionId: string, confirmed: MergingPr[]): Promise<Result>;
  stopMissionMerge(missionId: string): Promise<void>;
  openIn(workspaceId: string, editor: EditorId): Promise<Result>;
  openExternal(url: string): Promise<void>;
  updateSettings(patch: Partial<Settings>): Promise<void>;
  enableCommitSigning(): Promise<Result>;
  addClaudeAccount(name: string, token: string): Promise<Result<ClaudeAccount>>;
  removeClaudeAccount(accountId: string): Promise<void>;
  remotePairing(): Promise<RemotePairing | null>;
  revokeRemoteDevices(): Promise<void>;
  registerPushToken(token: string): Promise<void>;
  unregisterPushToken(token: string): Promise<void>;
  prepareDictation(): Promise<void>;
  transcribe(audioBase64: string): Promise<string>;
  cancelDictation(): Promise<void>;
  runVoiceCommand(
    spoken: string,
    options?: { awake?: boolean },
  ): Promise<VoiceReply>;
  checkForUpdates(): Promise<boolean>;
  installUpdate(): Promise<Result>;
  dismissWhatsNew(): Promise<void>;
  openTerminal(
    ref: string,
    workspaceId: string,
    kind: TerminalKind,
    size: TerminalSize,
    preset?: TerminalPreset,
    input?: string,
  ): Promise<Result<string>>;
  startScript(
    workspaceId: string,
    kind: TerminalKind,
    scriptId?: string,
  ): Promise<Result>;
  stopScript(workspaceId: string, kind: TerminalKind): Promise<void>;
  scriptOutput(workspaceId: string, kind: ScriptKind): Promise<string | null>;
  writeTerminal(ref: string, data: string): Promise<void>;
  resizeTerminal(ref: string, size: TerminalSize): Promise<void>;
  closeTerminal(ref: string): Promise<void>;
}

export const REMOTE_METHODS = [
  'getState',
  'transcript',
  'searchChats',
  'send',
  'stop',
  'sendQueuedNow',
  'removeQueued',
  'revert',
  'respondPermission',
  'approvePlan',
  'handoffPlan',
  'newSession',
  'closeSession',
  'updateSession',
  'cloneRepo',
  'createWorkspaces',
  'openPrAsWorkspace',
  'createWorkspaceFolder',
  'renameWorkspaceFolder',
  'deleteWorkspaceFolder',
  'moveWorkspace',
  'moveMission',
  'archiveWorkspace',
  'archiveMission',
  'restoreMission',
  'pauseMission',
  'resumeMission',
  'answerCostLimit',
  'retryWorkspace',
  'restoreWorkspace',
  'deleteWorkspace',
  'renameWorkspace',
  'listBranches',
  'setBaseBranch',
  'listPullRequests',
  'listIssues',
  'pullRequestInbox',
  'pullRequest',
  'postPrReview',
  'reviewPullRequest',
  'startReview',
  'slashCommands',
  'repoSlashCommands',
  'changes',
  'fileDiff',
  'rangeChanges',
  'listFiles',
  'listArtifacts',
  'readFile',
  'readImage',
  'saveAttachment',
  'prStatuses',
  'prChecks',
  'prThreads',
  'createPr',
  'fixChecks',
  'resolveConflicts',
  'mergePr',
  'mergeMission',
  'stopMissionMerge',
  'repoIcon',
  'repoGithubUrl',
  'createAskChat',
  'startFromAsk',
  'startExplainer',
  'explainer',
  'updateExplainer',
  'registerPushToken',
  'unregisterPushToken',
  'deleteAskChat',
  'archiveAskChat',
  'restoreAskChat',
  'markRead',
  'createAutomation',
  'updateAutomation',
  'deleteAutomation',
  'runAutomation',
  'prepareDictation',
  'transcribe',
  'runVoiceCommand',
  'moveRepo',
  'moveFolder',
  'resumeRun',
  'resumeTask',
  'answerQuestion',
  'resolveGate',
  'startScript',
  'answerCommands',
  'teams',
  'approveMissionPlan',
  'stopScript',
  'scriptOutput',
  'checkOutput',
] as const satisfies readonly (keyof KorevApi)[];

export type RemoteMethod = (typeof REMOTE_METHODS)[number];

export type RemoteApi = Pick<KorevApi, RemoteMethod>;

export type QuitChoice = 'quit' | 'wait' | 'cancel';

export interface DesktopApi {
  chooseQuit(choice: QuitChoice): void;
  setHandsFree(on: boolean): void;
  showListening(state: ListeningState): void;
  takeLinks(): Promise<NewWorkspaceLink[]>;
}

export interface Toast {
  title: string;
  tone: 'danger' | 'success' | 'neutral';
}

export interface KorevEvents {
  state: AppState;
  chat: ChatUpdate;
  'terminal-output': TerminalOutput;
  'terminal-exit': TerminalExit;
  command: AppCommand;
  'focus-workspace': string;
  'focus-ask': string;
  'open-link': null;
  toast: Toast;
  announce: Announcement;
  listening: ListeningState;
}

export type Unsubscribe = () => void;

export interface KorevBridge {
  call(method: string, args: unknown[]): Promise<unknown>;
  on<E extends keyof KorevEvents>(
    event: E,
    listener: (payload: KorevEvents[E]) => void,
  ): Unsubscribe;
}

export const CALL_CHANNEL = 'korev:call';

export function eventChannel(event: keyof KorevEvents): string {
  return `korev:event:${event}`;
}
