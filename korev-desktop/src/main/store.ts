import path from 'node:path';
import {
  EMPTY_SCRIPTS,
  loadoutKey,
  runScriptsFromText,
  taskIsRunning,
  type AgentKind,
  type AskChat,
  type Automation,
  type ChatItem,
  type ChatSession,
  type MissionPause,
  type OrchestrationRun,
  type Repo,
  type RepoFolder,
  type Settings,
  type UnattendedTask,
  type WorkspaceFolder,
  type Workspace,
} from '../shared/model';
import type { ExplainerContent, MissionPart } from '../shared/explainer';
import type { TeamSync } from '../shared/team-sync';
import { missionPause } from '../shared/missions';
import { ALL_DAYS } from '../shared/schedule';
import type { ApprovedCommands } from './command-approval';
import type { FileSystem } from './file-system';
import {
  allowedSettings,
  defaultSettings,
  hasUnknownSettings,
} from '../shared/settings-registry';

const STATE_FILE = 'korev-state.json';
const STATE_BACKUP_FILE = 'korev-state.backup.json';
const LEGACY_CODEX_DEFAULT_MODEL = 'default';
const TRANSCRIPTS_DIR = 'transcripts';
const EXPLAINERS_DIR = 'explainers';
const EXPLAINER_GUIDE = 'how-to-explain.md';
const INTERRUPTED_EXPLAINER =
  'Korev closed before the explanation was finished.';
export const ATTACHMENTS_DIR = 'attachments';
const SAVE_DELAY_MS = 400;
const JSON_EXTENSION = '.json';
const PATCH_EXTENSION = '.diff';

export interface PersistedState {
  repos: Repo[];
  folders: RepoFolder[];
  rootOrder: string[];
  workspaces: Workspace[];
  workspaceFolders: WorkspaceFolder[];
  askChats: AskChat[];
  runs: OrchestrationRun[];
  automations: Automation[];
  unattendedQueue: UnattendedTask[];
  settings: Settings;
  approvedCommands?: Record<string, ApprovedCommands>;
  copiedCommands?: string[];
  teamSync?: TeamSync;
}

type AutomationBeforeSchedules = Automation & { intervalMinutes?: number };

function withSchedule({
  intervalMinutes,
  ...automation
}: AutomationBeforeSchedules): Automation {
  if (automation.schedule || intervalMinutes === undefined) return automation;
  return {
    ...automation,
    schedule: {
      kind: 'interval',
      minutes: intervalMinutes,
      days: ALL_DAYS,
      window: null,
    },
  };
}

function pauseAfterRestart(pause: MissionPause): MissionPause {
  return {
    ...pause,
    stopped: [...pause.stopped, ...pause.waiting],
    waiting: [],
  };
}

function interruptedAfterRestart(run: OrchestrationRun): OrchestrationRun {
  return {
    ...run,
    heldMessages: run.heldMessages ?? [],
    questions: run.questions ?? [],
    gates: run.gates ?? [],
    tasks: run.tasks.map((task) =>
      taskIsRunning(task) ? { ...task, status: 'interrupted' } : task,
    ),
  };
}

function isLegacyCodexDefault(agent: AgentKind, model: string) {
  return agent === 'codex' && model === LEGACY_CODEX_DEFAULT_MODEL;
}

function withoutLegacyCodexDefault(agent: AgentKind, model: string) {
  return isLegacyCodexDefault(agent, model) ? '' : model;
}

function sessionWithoutLegacyCodexDefault(session: ChatSession): ChatSession {
  return {
    ...session,
    model: withoutLegacyCodexDefault(session.agent, session.model),
  };
}

function explainerAfterRestart(session: ChatSession): ChatSession {
  if (session.explainer?.status !== 'writing') return session;
  return {
    ...session,
    explainer: {
      ...session.explainer,
      status: 'failed',
      error: INTERRUPTED_EXPLAINER,
    },
  };
}

function restoredSession(session: ChatSession): ChatSession {
  return explainerAfterRestart(sessionWithoutLegacyCodexDefault(session));
}

function hasUncountedTurns({ costUsd, sessions }: Workspace): boolean {
  return (
    costUsd === undefined &&
    sessions.some(({ agentSessionId }) => Boolean(agentSessionId))
  );
}

function sanitize(raw: unknown, home: string): PersistedState {
  const value = (raw ?? {}) as Partial<PersistedState>;
  const defaults = defaultSettings(home);
  const settings = allowedSettings(value.settings, home);
  settings.defaultModels = {
    ...defaults.defaultModels,
    ...settings.defaultModels,
  };
  settings.defaultModels.codex = withoutLegacyCodexDefault(
    'codex',
    settings.defaultModels.codex,
  );
  if (
    settings.reviewModel &&
    isLegacyCodexDefault(settings.reviewModel.agent, settings.reviewModel.model)
  )
    settings.reviewModel = null;
  settings.loadout = settings.loadout.filter(
    (key) => key !== loadoutKey('codex', LEGACY_CODEX_DEFAULT_MODEL),
  );
  settings.defaultEffort = {
    ...defaults.defaultEffort,
    ...settings.defaultEffort,
  };
  const repos = Array.isArray(value.repos) ? value.repos : [];
  const isPaused = (run: OrchestrationRun) =>
    missionPause(
      { workspaces: value.workspaces ?? [], runs: value.runs ?? [] },
      run.coordinatorWorkspaceId,
    ) !== null;
  return {
    repos: repos.map((repo) => ({
      ...repo,
      scripts: {
        ...EMPTY_SCRIPTS,
        ...repo.scripts,
        run: runScriptsFromText(repo.scripts?.run),
      },
      folderId: repo.folderId ?? null,
    })),
    folders: Array.isArray(value.folders) ? value.folders : [],
    rootOrder: Array.isArray(value.rootOrder) ? value.rootOrder : [],
    workspaces: (Array.isArray(value.workspaces) ? value.workspaces : []).map(
      (workspace) => ({
        ...workspace,
        pause: workspace.pause && pauseAfterRestart(workspace.pause),
        archiveSnapshot: workspace.archiveSnapshot ?? null,
        restoredAt: workspace.restoredAt ?? null,
        label: workspace.label ?? null,
        keepAfterMerge: workspace.keepAfterMerge ?? false,
        pausePrReady: workspace.pausePrReady ?? false,
        keepPrReady: workspace.keepPrReady ?? false,
        prReadyHandled: workspace.prReadyHandled ?? [],
        prProblemsDismissed: workspace.prProblemsDismissed ?? [],
        untrackedPrs: workspace.untrackedPrs ?? [],
        awaitsLane: workspace.awaitsLane ?? false,
        groupId: workspace.groupId ?? null,
        folderId: workspace.folderId ?? null,
        prs: workspace.prs ?? [],
        costIsPartial: workspace.costIsPartial ?? hasUncountedTurns(workspace),
        sessions: workspace.sessions.map((session) => ({
          ...restoredSession(session),
          effort: session.effort ?? defaults.defaultEffort[session.agent],
          fast: session.fast ?? false,
          forkOnNextTurn: session.forkOnNextTurn ?? false,
          planMode: session.planMode ?? settings.defaultPlanMode,
        })),
      }),
    ),
    workspaceFolders: Array.isArray(value.workspaceFolders)
      ? value.workspaceFolders
      : [],
    askChats: (Array.isArray(value.askChats) ? value.askChats : []).map(
      (ask) => ({
        ...ask,
        session: restoredSession(ask.session),
        lastMessageAt: ask.lastMessageAt ?? ask.createdAt,
        reReview:
          ask.reReview && 'lastReplyAt' in ask.reReview
            ? ask.reReview
            : undefined,
      }),
    ),
    runs: (Array.isArray(value.runs) ? value.runs : []).map((run) =>
      isPaused(run) ? run : interruptedAfterRestart(run),
    ),
    automations: (Array.isArray(value.automations)
      ? value.automations
      : []
    ).map(withSchedule),
    unattendedQueue: Array.isArray(value.unattendedQueue)
      ? value.unattendedQueue
      : [],
    settings,
    approvedCommands: value.approvedCommands,
    copiedCommands: value.copiedCommands,
    teamSync: value.teamSync,
  };
}

export interface Store {
  state: PersistedState;
  save(): void;
  flush(): Promise<void>;
  loadTranscript(sessionId: string): Promise<ChatItem[]>;
  saveTranscript(sessionId: string, items: ChatItem[]): Promise<void>;
  removeSession(sessionId: string): Promise<void>;
  explainersDir: string;
  explainerPatchPath(sessionId: string): string;
  loadExplainer(sessionId: string): Promise<StoredExplainer>;
  saveExplainerPatch(sessionId: string, patch: string): Promise<void>;
  saveExplainerGuide(guide: string): Promise<string>;
  saveExplainerContent(
    sessionId: string,
    content: StoredContent,
  ): Promise<void>;
}

export interface StoredContent extends ExplainerContent {
  explained?: {
    patch: string;
    revision: string;
    parts?: MissionPart[];
    writtenAt: string;
  };
}

export interface StoredExplainer {
  patch: string;
  content: StoredContent | null;
}

export function attachmentsDir(userDataPath: string): string {
  return path.join(userDataPath, ATTACHMENTS_DIR);
}

const SESSION_ID_PATTERN = /^[\w-]+$/;

export async function openStore(
  fs: FileSystem,
  userDataPath: string,
  home: string,
): Promise<Store> {
  const statePath = path.join(userDataPath, STATE_FILE);
  const sessionFile = (dir: string, sessionId: string, extension: string) => {
    if (!SESSION_ID_PATTERN.test(sessionId)) {
      throw new Error(`Invalid session id ${sessionId}`);
    }
    return path.join(userDataPath, dir, `${sessionId}${extension}`);
  };
  const transcriptPath = (sessionId: string) =>
    sessionFile(TRANSCRIPTS_DIR, sessionId, JSON_EXTENSION);
  const explainerPatchPath = (sessionId: string) =>
    sessionFile(EXPLAINERS_DIR, sessionId, PATCH_EXTENSION);
  const explainerContentPath = (sessionId: string) =>
    sessionFile(EXPLAINERS_DIR, sessionId, JSON_EXTENSION);

  async function readJson(file: string): Promise<unknown> {
    const contents = await fs.read(file);
    if (!contents) return null;
    try {
      return JSON.parse(contents.toString('utf8'));
    } catch {
      return null;
    }
  }
  const raw = await fs.read(statePath);
  let parsed: unknown = null;
  try {
    parsed = raw ? JSON.parse(raw.toString('utf8')) : null;
  } catch {
    parsed = null;
  }
  if (raw && hasUnknownSettings((parsed as Partial<PersistedState>)?.settings))
    await fs.writeAtomic(path.join(userDataPath, STATE_BACKUP_FILE), raw);
  const state = sanitize(parsed, home);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastWrite: Promise<void> = Promise.resolve();

  function flush() {
    if (timer) clearTimeout(timer);
    timer = null;
    const write = () =>
      fs.writeAtomic(statePath, JSON.stringify(state, null, 2));
    lastWrite = lastWrite.catch(() => undefined).then(write);
    return lastWrite;
  }

  return {
    state,
    save() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void flush(), SAVE_DELAY_MS);
    },
    flush,
    async loadTranscript(sessionId) {
      const items = await readJson(transcriptPath(sessionId));
      return Array.isArray(items) ? (items as ChatItem[]) : [];
    },
    saveTranscript: (sessionId, items) =>
      fs.writeAtomic(transcriptPath(sessionId), JSON.stringify(items)),
    async removeSession(sessionId) {
      await Promise.all([
        fs.remove(transcriptPath(sessionId)),
        fs.remove(explainerPatchPath(sessionId)),
        fs.remove(explainerContentPath(sessionId)),
      ]);
    },
    explainersDir: path.join(userDataPath, EXPLAINERS_DIR),
    explainerPatchPath,
    async loadExplainer(sessionId) {
      const [patch, content] = await Promise.all([
        fs.read(explainerPatchPath(sessionId)),
        readJson(explainerContentPath(sessionId)),
      ]);
      return {
        patch: patch?.toString('utf8') ?? '',
        content: (content as StoredContent | null) ?? null,
      };
    },
    saveExplainerPatch: (sessionId, patch) =>
      fs.writeAtomic(explainerPatchPath(sessionId), patch),
    async saveExplainerGuide(guide) {
      const file = path.join(userDataPath, EXPLAINERS_DIR, EXPLAINER_GUIDE);
      await fs.writeAtomic(file, guide);
      return file;
    },
    saveExplainerContent: (sessionId, content) =>
      fs.writeAtomic(explainerContentPath(sessionId), JSON.stringify(content)),
  };
}
