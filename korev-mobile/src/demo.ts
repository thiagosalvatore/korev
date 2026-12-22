import {
  AUTO_TEAM_ID,
  autoTeam,
  ONE_AGENT_TEAM_ID,
  soloTeam,
  type Team,
  type TeamEntry,
} from '../../korev-desktop/src/shared/teams';
import type {
  RemoteApi,
  RemoteMethod,
} from '../../korev-desktop/src/shared/api';
import {
  PLAN_TOOL,
  upsertChatItem,
  type AppState,
  type AskChat,
  type ChatItem,
  type ChatSession,
  type OrchestrationRun,
  type PermissionResponse,
  type Result,
  type Workspace,
} from '../../korev-desktop/src/shared/model';
import { findMission, missions } from '../../korev-desktop/src/shared/missions';
import { remoteState } from '../../korev-desktop/src/shared/remote-state';
import {
  movedFolder,
  movedRepo,
  reviewChatOf,
} from '../../korev-desktop/src/shared/workspaces';
import { without, withRunning, withRuntime, workspaceOf } from './appState';
import { apiFor, createEventListeners } from './bridge';
import type { Connection, ConnectionStatus } from './connection';
import {
  answerReply,
  createPrReply,
  DEMO_ARTIFACTS,
  DEMO_AUTOMATION_REPLY,
  DEMO_BRANCHES,
  DEMO_DICTATION,
  DEMO_FILES,
  DEMO_REPLY,
  DEMO_REVIEW_REPLY,
  DENIED_REPLY,
  DEMO_CHANGES,
  DEMO_CHANGES_REVIEW_REPLY,
  DEMO_DIFFS,
  DEMO_RUN_OUTPUT,
  DEMO_SETUP_OUTPUT,
  DEMO_SLASH_COMMANDS,
  DEMO_THREADS,
  demoFile,
  demoPullRequest,
  demoRepoUrl,
  demoRuntime,
  demoSession,
  demoWorkspace,
  demoWorld,
  NEW_CHAT_TITLE,
  PLAN,
  PLAN_APPROVED_REPLY,
  PLAN_REPLY,
  RUN_RESUMED_REPLY,
} from './demoContent';

const NO_DECISIONS: Result = {
  ok: false,
  message: 'The demo run has no questions or decisions.',
};
const NO_EXPLAINERS: Result<never> = {
  ok: false,
  message: 'The demo cannot explain pull requests.',
};
const NO_QUEUED_MESSAGES: Result = {
  ok: false,
  message: 'The demo has no queued messages.',
};
const NO_CHECKPOINTS: Result<never> = {
  ok: false,
  message: 'The demo has no file checkpoints to revert to.',
};
const DEMO_CHECKPOINT = { head: 'demo', snapshot: 'demo' };
const NO_SCRIPTS: Result = {
  ok: false,
  message: 'The demo has no setup or run scripts.',
};
const NO_CLONING: Result<never> = {
  ok: false,
  message: 'The demo cannot clone repositories.',
};
const NO_PULL_REQUEST: Result<never> = {
  ok: false,
  message: 'The demo has no such pull request.',
};
const STREAM_STEP_MS = 80;
const THINKING_MS = 1500;
const OPENING_REPLY_DELAY_MS = 8000;
const WORDS_PER_STEP = 3;
const TITLE_MAX_CHARS = 32;
const FIRST_DEMO_PR_NUMBER = 100;
const BRANCH_WORDS = 4;
const ONLINE: ConnectionStatus = { state: 'online', attempting: false };
const STOPPED = 'Stopped.';
const NO_WORKSPACE = 'This chat has no workspace.';
const ALREADY_ANSWERED = 'This was already answered.';
const STILL_RUNNING = 'This automation is still running.';
const NO_OP = () => undefined;
const REVIEW_TITLE = 'Code review';
const REVIEW_PROMPT =
  'Review the changes in this workspace. List what to fix, most severe first.';

function ok(): Result;
function ok<T>(value: T): Result<T>;
function ok<T>(value?: T): Result<T | undefined> {
  return { ok: true, value };
}

const SNIPPET_CHARS_BEFORE = 20;
const SNIPPET_CHARS_AFTER = 80;

function demoSearchSnippet(text: string, query: string): string | null {
  if (!query) return null;
  const pr = /^#(\d+)$/.exec(query);
  const pattern = pr
    ? new RegExp(`(?:#|/pull/)${pr[1]}(?!\\d)`)
    : new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const match = pattern.exec(text);
  if (!match) return null;
  const start = Math.max(0, match.index - SNIPPET_CHARS_BEFORE);
  const end = match.index + match[0].length + SNIPPET_CHARS_AFTER;
  return `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${end < text.length ? '…' : ''}`;
}

function failed(message: string): Result<never> {
  return { ok: false, message };
}

function titleFrom(text: string): string {
  const line = text.trim().split('\n')[0];
  return line.length > TITLE_MAX_CHARS
    ? `${line.slice(0, TITLE_MAX_CHARS - 1).trimEnd()}…`
    : line;
}

function branchFrom(text: string, fallback: string): string {
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return words.slice(0, BRANCH_WORDS).join('-') || fallback;
}

function sessionOf(
  state: AppState,
  sessionId: string,
): ChatSession | undefined {
  return [
    ...state.workspaces.flatMap((workspace) => workspace.sessions),
    ...state.askChats.map((ask) => ask.session),
  ].find((session) => session.id === sessionId);
}

function withWorkspace(
  state: AppState,
  workspaceId: string,
  change: (workspace: Workspace) => Workspace,
): AppState {
  return {
    ...state,
    workspaces: state.workspaces.map((workspace) =>
      workspace.id === workspaceId ? change(workspace) : workspace,
    ),
  };
}

function withAsk(
  state: AppState,
  askChatId: string,
  patch: Partial<AskChat>,
): AppState {
  return {
    ...state,
    askChats: state.askChats.map((ask) =>
      ask.id === askChatId ? { ...ask, ...patch } : ask,
    ),
  };
}

function withSession(
  state: AppState,
  sessionId: string,
  change: (session: ChatSession) => ChatSession,
): AppState {
  const changeIfMatch = (session: ChatSession) =>
    session.id === sessionId ? change(session) : session;
  return {
    ...state,
    workspaces: state.workspaces.map((workspace) => ({
      ...workspace,
      sessions: workspace.sessions.map(changeIfMatch),
    })),
    askChats: state.askChats.map((ask) => ({
      ...ask,
      session: changeIfMatch(ask.session),
    })),
  };
}

function withWaiting(state: AppState, sessionId: string): AppState {
  const next = {
    ...state,
    runningSessions: without(state.runningSessions, sessionId),
    waitingSessions: [...without(state.waitingSessions, sessionId), sessionId],
  };
  return withRuntime(next, workspaceOf(state, sessionId)?.id, () => ({
    status: 'waiting',
  }));
}

function withRun(
  state: AppState,
  runId: string,
  change: (run: OrchestrationRun) => OrchestrationRun,
): AppState {
  return {
    ...state,
    runs: state.runs.map((run) => (run.id === runId ? change(run) : run)),
  };
}

function chosenAnswer(response: PermissionResponse): string {
  return Object.values(response.answers ?? {}).join(', ');
}

function demoTeam(id: string, team: Team): TeamEntry {
  return {
    id,
    source: 'built-in',
    repoId: null,
    file: null,
    name: team.name,
    team,
    problem: null,
  };
}

export function createDemoConnection(): Connection {
  const world = demoWorld(Date.now());
  let state = world.state;
  const transcripts = world.transcripts;
  const events = createEventListeners();
  const connectListeners = new Set<() => void>();
  const replies = new Map<string, ReturnType<typeof setTimeout>>();
  let lastId = 0;
  let nextPrNumber = FIRST_DEMO_PR_NUMBER;
  let started = false;

  const newId = (prefix: string) => `demo-${prefix}-${++lastId}`;
  const now = () => new Date().toISOString();

  function setState(next: AppState) {
    state = next;
    events.emit('state', remoteState(state));
  }

  function addItem(sessionId: string, item: ChatItem) {
    transcripts.set(
      sessionId,
      upsertChatItem(transcripts.get(sessionId) ?? [], item),
    );
    events.emit('chat', { sessionId, item });
  }

  function removeItem(sessionId: string, item: ChatItem) {
    transcripts.set(
      sessionId,
      (transcripts.get(sessionId) ?? []).filter(
        (entry) => entry.id !== item.id,
      ),
    );
    events.emit('chat', { sessionId, item, removed: true });
  }

  function queuedItem(sessionId: string, itemId: string) {
    const item = transcripts
      .get(sessionId)
      ?.find((entry) => entry.id === itemId);
    return item?.kind === 'user' && item.queued ? item : null;
  }

  function cancelReply(sessionId: string) {
    clearTimeout(replies.get(sessionId));
    replies.delete(sessionId);
  }

  function finishReply(sessionId: string, startedAt: number, completed = true) {
    cancelReply(sessionId);
    addItem(sessionId, {
      id: newId('result'),
      kind: 'result',
      ok: completed,
      text: completed ? '' : STOPPED,
      durationMs: Date.now() - startedAt,
      costUsd: null,
    });
    setState(withRunning(state, sessionId, false));
  }

  function streamReply(
    sessionId: string,
    text: string,
    {
      delayMs = THINKING_MS,
      onDone = (startedAt: number) => finishReply(sessionId, startedAt),
    } = {},
  ) {
    cancelReply(sessionId);
    const id = newId('reply');
    const words = text.split(' ');
    const startedAt = Date.now();
    let shown = 0;
    const schedule = (ms: number) =>
      replies.set(sessionId, setTimeout(step, ms));
    function step() {
      shown = Math.min(words.length, shown + WORDS_PER_STEP);
      addItem(sessionId, {
        id,
        kind: 'assistant',
        text: words.slice(0, shown).join(' '),
      });
      if (shown < words.length) return schedule(STREAM_STEP_MS);
      replies.delete(sessionId);
      onDone(startedAt);
    }
    setState(withRunning(state, sessionId, true));
    schedule(delayMs);
  }

  function askToApprovePlan(sessionId: string) {
    addItem(sessionId, {
      id: newId('plan'),
      kind: 'permission',
      tool: PLAN_TOOL,
      summary: 'Approve the plan',
      detail: PLAN,
      questions: null,
      plan: PLAN,
      status: 'pending',
    });
    setState(withWaiting(state, sessionId));
  }

  function replyWithPlan(sessionId: string) {
    streamReply(sessionId, PLAN_REPLY, {
      onDone: () => askToApprovePlan(sessionId),
    });
  }

  function addSession(workspaceId: string, session: ChatSession) {
    setState(
      withWorkspace(state, workspaceId, (workspace) => ({
        ...workspace,
        sessions: [...workspace.sessions, session],
      })),
    );
  }

  function addPullRequest(
    workspace: Workspace,
    sessionId: string,
    number: number,
  ) {
    const repo = state.repos.find((entry) => entry.id === workspace.repoId);
    const pr = demoPullRequest(
      { name: repo?.name ?? workspace.repoId },
      number,
      workspace.name,
      workspace.branch,
      now(),
      { reviewDecision: null },
    );
    const withTrackedPr = withWorkspace(state, workspace.id, (entry) => ({
      ...entry,
      prs: [...entry.prs, { url: pr.url, sessionId }],
    }));
    setState(
      withRuntime(withTrackedPr, workspace.id, (runtime) => ({
        prs: [...runtime.prs, pr],
      })),
    );
  }

  function createWorkspace(repoId: string, text: string): Workspace {
    const repo = state.repos.find((entry) => entry.id === repoId);
    const id = newId('workspace');
    const branch = branchFrom(text, id);
    return demoWorkspace(
      id,
      { id: repoId, name: repo?.name ?? repoId },
      branch,
      text ? titleFrom(text) : branch,
      demoSession(newId('session'), NEW_CHAT_TITLE, now()),
    );
  }

  const api: RemoteApi = {
    async getState() {
      return remoteState(state);
    },
    async transcript(sessionId) {
      return transcripts.get(sessionId) ?? [];
    },
    async searchChats(query) {
      const threads = [
        ...state.workspaces.flatMap((workspace) =>
          workspace.sessions.map((session) => ({
            session,
            owner: { kind: 'workspace' as const, id: workspace.id },
          })),
        ),
        ...state.askChats.map((ask) => ({
          session: ask.session,
          owner: { kind: 'ask' as const, id: ask.id },
        })),
      ];
      return threads.flatMap(({ session, owner }) => {
        const snippet = demoSearchSnippet(
          [
            session.title,
            ...(transcripts.get(session.id) ?? []).flatMap((item) =>
              item.kind === 'user' || item.kind === 'assistant'
                ? [item.text]
                : [],
            ),
          ].join(' '),
          query.trim(),
        );
        return snippet
          ? [{ sessionId: session.id, owner, title: session.title, snippet }]
          : [];
      });
    },
    async send(sessionId, options) {
      const queue = state.runningSessions.includes(sessionId);
      addItem(sessionId, {
        id: newId('user'),
        kind: 'user',
        text: options.text,
        at: now(),
        checkpoint: DEMO_CHECKPOINT,
        ...(queue ? { queued: true } : {}),
      });
      if (queue) return ok();
      if (sessionOf(state, sessionId)?.title === NEW_CHAT_TITLE)
        setState(
          withSession(state, sessionId, (session) => ({
            ...session,
            title: titleFrom(options.text),
          })),
        );
      if (options.planMode) replyWithPlan(sessionId);
      else streamReply(sessionId, DEMO_REPLY);
      return ok();
    },
    async stop(sessionId) {
      if (state.runningSessions.includes(sessionId))
        finishReply(sessionId, Date.now(), false);
    },
    async sendQueuedNow(sessionId, itemId) {
      const item = queuedItem(sessionId, itemId);
      if (!item) return NO_QUEUED_MESSAGES;
      removeItem(sessionId, item);
      addItem(sessionId, { ...item, queued: false });
      return ok();
    },
    async removeQueued(sessionId, itemId) {
      const item = queuedItem(sessionId, itemId);
      if (!item) return NO_QUEUED_MESSAGES;
      removeItem(sessionId, item);
      return ok();
    },
    async revert(sessionId, itemId) {
      const items = transcripts.get(sessionId) ?? [];
      const index = items.findIndex((entry) => entry.id === itemId);
      const item = items[index];
      if (item?.kind !== 'user' || !item.checkpoint) return NO_CHECKPOINTS;
      for (const later of items.slice(index)) removeItem(sessionId, later);
      return ok(item.text);
    },
    async respondPermission(sessionId, itemId, response) {
      const item = transcripts
        .get(sessionId)
        ?.find((entry) => entry.id === itemId);
      if (item?.kind !== 'permission' || item.status !== 'pending')
        return failed(ALREADY_ANSWERED);
      addItem(sessionId, {
        ...item,
        status: response.allow ? 'allowed' : 'denied',
      });
      if (item.plan && !response.allow && response.message)
        replyWithPlan(sessionId);
      else if (!response.allow) streamReply(sessionId, DENIED_REPLY);
      else if (item.plan) streamReply(sessionId, PLAN_APPROVED_REPLY);
      else streamReply(sessionId, answerReply(chosenAnswer(response)));
      return ok();
    },
    async approvePlan(sessionId) {
      streamReply(sessionId, PLAN_APPROVED_REPLY);
      return ok();
    },
    async handoffPlan(sessionId) {
      const workspace = workspaceOf(state, sessionId);
      if (!workspace) return failed(NO_WORKSPACE);
      const session = demoSession(newId('session'), NEW_CHAT_TITLE, now());
      addSession(workspace.id, session);
      streamReply(session.id, PLAN_APPROVED_REPLY);
      return ok(session.id);
    },
    async startReview(workspaceId) {
      const session = demoSession(newId('session'), REVIEW_TITLE, now());
      addSession(workspaceId, session);
      addItem(session.id, {
        id: newId('user'),
        kind: 'user',
        text: REVIEW_PROMPT,
        at: now(),
        checkpoint: null,
      });
      streamReply(session.id, DEMO_CHANGES_REVIEW_REPLY);
      return ok(session.id);
    },
    async newSession(workspaceId, agent) {
      const session = demoSession(
        newId('session'),
        NEW_CHAT_TITLE,
        now(),
        agent,
      );
      addSession(workspaceId, session);
      return session;
    },
    async closeSession(workspaceId, sessionId) {
      setState(
        withWorkspace(state, workspaceId, (workspace) => ({
          ...workspace,
          sessions: workspace.sessions.filter(
            (session) => session.id !== sessionId,
          ),
        })),
      );
    },
    async updateSession(sessionId, patch) {
      setState(
        withSession(state, sessionId, (session) => ({
          ...session,
          ...patch,
          pendingPlan: undefined,
        })),
      );
    },
    cloneRepo: async () => NO_CLONING,
    async createWorkspaces(repoIds, task) {
      const groupId = repoIds.length > 1 ? newId('group') : null;
      const created = repoIds.map((repoId) => ({
        ...createWorkspace(repoId, task?.text ?? ''),
        groupId,
      }));
      setState({
        ...state,
        workspaces: [...state.workspaces, ...created],
        runtime: {
          ...state.runtime,
          ...Object.fromEntries(
            created.map((workspace) => [workspace.id, demoRuntime()]),
          ),
        },
      });
      if (task && created[0]) await api.send(created[0].sessions[0].id, task);
      return ok(created);
    },
    async openPrAsWorkspace(workspaceId, prNumber) {
      const origin = state.workspaces.find((entry) => entry.id === workspaceId);
      const pr = state.runtime[workspaceId]?.prs.find(
        (entry) => entry.number === prNumber,
      );
      if (!origin || !pr)
        return failed(`Pull request #${prNumber} is not tracked here`);
      const repo = state.repos.find((entry) => entry.id === origin.repoId);
      const workspace: Workspace = {
        ...demoWorkspace(
          newId('workspace'),
          { id: origin.repoId, name: repo?.name ?? origin.repoId },
          pr.headRefName,
          pr.title,
          demoSession(newId('session'), pr.title, now()),
        ),
        prs: [{ url: pr.url, sessionId: null }],
      };
      const moved = withRuntime(
        withWorkspace(state, origin.id, (entry) => ({
          ...entry,
          prs: entry.prs.filter((tracked) => tracked.url !== pr.url),
        })),
        origin.id,
        (runtime) => ({
          prs: runtime.prs.filter((entry) => entry.url !== pr.url),
        }),
      );
      setState({
        ...moved,
        workspaces: [...moved.workspaces, workspace],
        runtime: {
          ...moved.runtime,
          [workspace.id]: demoRuntime({ prs: [pr] }),
        },
      });
      return ok(workspace);
    },
    async createWorkspaceFolder(repoId, name) {
      const folder = { id: newId('folder'), repoId, name: name.trim() };
      setState({
        ...state,
        workspaceFolders: [...state.workspaceFolders, folder],
      });
      return folder;
    },
    async renameWorkspaceFolder(folderId, name) {
      setState({
        ...state,
        workspaceFolders: state.workspaceFolders.map((folder) =>
          folder.id === folderId ? { ...folder, name: name.trim() } : folder,
        ),
      });
    },
    async deleteWorkspaceFolder(folderId) {
      setState({
        ...state,
        workspaceFolders: state.workspaceFolders.filter(
          (folder) => folder.id !== folderId,
        ),
        workspaces: state.workspaces.map((workspace) =>
          workspace.folderId === folderId
            ? { ...workspace, folderId: null }
            : workspace,
        ),
      });
    },
    async moveWorkspace(workspaceId, folderId) {
      setState(
        withWorkspace(state, workspaceId, (workspace) => ({
          ...workspace,
          folderId,
        })),
      );
    },
    async moveMission(missionId, folderId) {
      const inFolder = <Part extends { id: string }>(part: Part) =>
        part.id === missionId ? { ...part, folderId } : part;
      const parts = findMission(missions(state), missionId)?.workspaces ?? [];
      setState({
        ...state,
        askChats: state.askChats.map(inFolder),
        unattendedQueue: state.unattendedQueue.map(inFolder),
        workspaces: state.workspaces.map((workspace) =>
          parts.includes(workspace) ? { ...workspace, folderId } : workspace,
        ),
      });
    },
    async archiveMission(workspaceIds) {
      for (const id of workspaceIds) await api.archiveWorkspace(id);
      return ok();
    },

    async restoreMission(workspaceIds) {
      for (const id of workspaceIds) await api.restoreWorkspace(id);
      return ok();
    },

    async pauseMission(workspaceId) {
      const paused = state.workspaces.find(({ id }) => id === workspaceId);
      for (const { id } of paused?.sessions ?? []) await api.stop(id);
      setState(
        withWorkspace(state, workspaceId, (workspace) => ({
          ...workspace,
          pause: { by: 'you', at: now(), stopped: [], waiting: [] },
        })),
      );
      return ok();
    },

    answerCostLimit: async () => ({ ok: true, value: undefined }),
    async resumeMission(workspaceId) {
      setState(
        withWorkspace(state, workspaceId, (workspace) => ({
          ...workspace,
          pause: undefined,
        })),
      );
      return ok();
    },

    async archiveWorkspace(workspaceId) {
      setState(
        withWorkspace(state, workspaceId, (workspace) => ({
          ...workspace,
          archivedAt: now(),
        })),
      );
      return ok();
    },
    async retryWorkspace() {
      return ok();
    },
    async restoreWorkspace(workspaceId) {
      setState(
        withWorkspace(state, workspaceId, (workspace) => ({
          ...workspace,
          archivedAt: null,
        })),
      );
      return ok();
    },
    async deleteWorkspace(workspaceId) {
      setState({
        ...state,
        workspaces: state.workspaces.filter(
          (workspace) => workspace.id !== workspaceId || !workspace.archivedAt,
        ),
      });
    },
    async renameWorkspace(workspaceId, label) {
      setState(
        withWorkspace(state, workspaceId, (workspace) => ({
          ...workspace,
          label: label.trim() || null,
        })),
      );
    },
    async listBranches() {
      return DEMO_BRANCHES;
    },
    async setBaseBranch(workspaceId, branch) {
      setState(
        withWorkspace(state, workspaceId, (workspace) => ({
          ...workspace,
          baseBranch: branch,
        })),
      );
    },
    async listPullRequests(repoId) {
      return world.inbox
        .filter((pr) => pr.repoId === repoId)
        .map(
          ({ number, title, headRefName, baseRefName, author, isDraft }) => ({
            number,
            title,
            headRefName,
            baseRefName,
            author,
            isDraft,
          }),
        );
    },
    async listIssues() {
      return [];
    },
    async pullRequestInbox() {
      return ok(world.inbox);
    },
    async pullRequest() {
      return NO_PULL_REQUEST;
    },
    async postPrReview() {
      return NO_PULL_REQUEST;
    },
    async reviewPullRequest(repoId, prNumber) {
      const pr = world.inbox.find(
        (entry) => entry.repoId === repoId && entry.number === prNumber,
      );
      if (!pr) return NO_PULL_REQUEST;
      const reviewing = reviewChatOf(state, pr.url);
      if (reviewing) return ok({ askChatId: reviewing.id });
      const ask = {
        id: newId('ask'),
        repoIds: [repoId],
        session: demoSession(
          newId('session'),
          `Review #${pr.number} ${pr.title}`,
          now(),
        ),
        createdAt: now(),
        lastMessageAt: now(),
        reviewOf: pr.url,
      };
      setState({ ...state, askChats: [...state.askChats, ask] });
      addItem(ask.session.id, {
        id: newId('user'),
        kind: 'user',
        text: `Review pull request #${pr.number} ${pr.title} (${pr.url}).`,
        at: now(),
        checkpoint: null,
      });
      streamReply(ask.session.id, DEMO_REVIEW_REPLY);
      return ok({ askChatId: ask.id });
    },
    async slashCommands() {
      return DEMO_SLASH_COMMANDS;
    },
    async repoSlashCommands() {
      return DEMO_SLASH_COMMANDS;
    },
    async changes() {
      return DEMO_CHANGES;
    },
    async fileDiff(_workspaceId: string, path: string) {
      return DEMO_DIFFS[path] ?? '';
    },
    async rangeChanges() {
      return DEMO_CHANGES;
    },
    async listFiles() {
      return DEMO_FILES;
    },
    async listArtifacts() {
      return DEMO_ARTIFACTS;
    },
    async readFile(_workspaceId, path) {
      return demoFile(path);
    },
    async readImage() {
      return null;
    },
    async saveAttachment(_workspaceId, name) {
      return ok(name);
    },
    async prStatuses(workspaceId) {
      return state.runtime[workspaceId]?.prs ?? [];
    },
    async prChecks(workspaceId, prUrl) {
      const prs = state.runtime[workspaceId]?.prs ?? [];
      return prs.find((pr) => pr.url === prUrl)?.checks ?? [];
    },
    async prThreads() {
      return DEMO_THREADS;
    },
    async createPr(workspaceId, sessionId) {
      const workspace = state.workspaces.find(
        (entry) => entry.id === workspaceId,
      );
      if (!workspace) return failed(NO_WORKSPACE);
      const number = nextPrNumber++;
      streamReply(sessionId, createPrReply(workspace.branch, number), {
        onDone: (startedAt) => {
          addPullRequest(workspace, sessionId, number);
          finishReply(sessionId, startedAt);
        },
      });
      return ok();
    },
    async fixChecks(_workspaceId, sessionId) {
      streamReply(sessionId, DEMO_REPLY);
      return ok();
    },
    async resolveConflicts(_workspaceId, sessionId) {
      streamReply(sessionId, DEMO_REPLY);
      return ok();
    },
    async mergePr(workspaceId, prNumber) {
      setState(
        withRuntime(state, workspaceId, (runtime) => ({
          prs: runtime.prs.map((pr) =>
            pr.number === prNumber
              ? { ...pr, state: 'MERGED' as const, mergedAt: now() }
              : pr,
          ),
        })),
      );
      return { ok: true, value: 'merged' };
    },
    async mergeMission(_missionId, confirmed) {
      for (const pr of confirmed) await api.mergePr(pr.workspaceId, pr.number);
      return ok();
    },
    async stopMissionMerge() {},
    async repoIcon() {
      return null;
    },
    async repoGithubUrl(repoId) {
      const repo = state.repos.find((entry) => entry.id === repoId);
      return repo ? demoRepoUrl(repo) : null;
    },
    async startFromAsk(askChatId) {
      const ask = state.askChats.find((entry) => entry.id === askChatId);
      if (!ask) return failed('Ask chat not found');
      if (state.runningSessions.includes(ask.session.id))
        return failed('Wait for the answer to finish');
      return api.createWorkspaces(ask.repoIds, {
        text: ask.session.title,
        agent: ask.session.agent,
        model: ask.session.model,
        effort: ask.session.effort,
        planMode: false,
        fast: ask.session.fast,
      });
    },
    async createAskChat(repoIds) {
      const ask = {
        id: newId('ask'),
        repoIds,
        session: demoSession(newId('session'), NEW_CHAT_TITLE, now()),
        createdAt: now(),
        lastMessageAt: now(),
      };
      setState({ ...state, askChats: [...state.askChats, ask] });
      return ask;
    },
    async createAutomation(draft) {
      const automation = {
        ...draft,
        id: newId('automation'),
        createdAt: now(),
        lastRunAt: null,
        usedKeys: [],
      };
      setState({ ...state, automations: [...state.automations, automation] });
      return automation;
    },
    async updateAutomation(automationId, patch) {
      setState({
        ...state,
        automations: state.automations.map((entry) =>
          entry.id === automationId ? { ...entry, ...patch } : entry,
        ),
      });
    },
    async deleteAutomation(automationId) {
      setState({
        ...state,
        automations: state.automations.filter(
          (entry) => entry.id !== automationId,
        ),
        askChats: state.askChats.filter(
          (ask) => ask.automationRun?.automationId !== automationId,
        ),
      });
    },
    async runAutomation(automationId) {
      const automation = state.automations.find(
        (entry) => entry.id === automationId,
      );
      if (!automation) return failed('Automation not found');
      const running = state.askChats.some(
        (ask) =>
          ask.automationRun?.automationId === automationId &&
          state.runningSessions.includes(ask.session.id),
      );
      if (running) return failed(STILL_RUNNING);
      const ask: AskChat = {
        id: newId('ask'),
        repoIds: [],
        session: demoSession(newId('session'), automation.name, now()),
        createdAt: now(),
        lastMessageAt: now(),
        automationRun: { automationId, workspaceIds: [], notes: [] },
      };
      setState({
        ...state,
        askChats: [...state.askChats, ask],
        automations: state.automations.map((entry) =>
          entry.id === automationId ? { ...entry, lastRunAt: now() } : entry,
        ),
      });
      addItem(ask.session.id, {
        id: newId('user'),
        kind: 'user',
        text: automation.prompt,
        at: now(),
        checkpoint: null,
      });
      streamReply(ask.session.id, DEMO_AUTOMATION_REPLY);
      return ok(ask.id);
    },
    async deleteAskChat(askChatId) {
      setState({
        ...state,
        askChats: state.askChats.filter((ask) => ask.id !== askChatId),
      });
    },
    async archiveAskChat(askChatId) {
      setState(withAsk(state, askChatId, { archivedAt: now() }));
    },
    async restoreAskChat(askChatId) {
      setState(withAsk(state, askChatId, { archivedAt: undefined }));
    },
    async markRead(id) {
      setState(
        withRuntime(withAsk(state, id, { unread: undefined }), id, () => ({
          unread: false,
        })),
      );
    },
    async registerPushToken() {},
    async unregisterPushToken() {},
    async prepareDictation() {},
    async transcribe() {
      return DEMO_DICTATION;
    },
    async runVoiceCommand() {
      return { reply: '' };
    },
    async moveRepo(repoId, destination) {
      setState({ ...state, ...movedRepo(state, repoId, destination) });
    },
    async moveFolder(folderId, beforeId) {
      setState({ ...state, ...movedFolder(state, folderId, beforeId) });
    },
    async resumeRun(runId) {
      const run = state.runs.find((entry) => entry.id === runId);
      if (!run) return failed('Run not found');
      setState(
        withRun(state, runId, (entry) => ({
          ...entry,
          paused: false,
          wakes: 0,
        })),
      );
      streamReply(run.coordinatorSessionId, RUN_RESUMED_REPLY);
      return ok();
    },
    async resumeTask(runId, taskId) {
      const task = state.runs
        .find((entry) => entry.id === runId)
        ?.tasks.find((entry) => entry.id === taskId);
      if (task?.status !== 'interrupted' || !task.sessionId)
        return failed('This task is not interrupted');
      setState(
        withRun(state, runId, (run) => ({
          ...run,
          tasks: run.tasks.map((entry) =>
            entry.id === taskId ? { ...entry, status: 'dispatched' } : entry,
          ),
        })),
      );
      streamReply(task.sessionId, DEMO_REPLY);
      return ok();
    },
    answerQuestion: async () => NO_DECISIONS,
    resolveGate: async () => NO_DECISIONS,
    startExplainer: async () => NO_EXPLAINERS,
    explainer: async () => null,
    updateExplainer: async () => NO_EXPLAINERS,
    async startScript(workspaceId, kind) {
      if (kind !== 'run') return NO_SCRIPTS;
      const ref = `${workspaceId}:${kind}`;
      setState({
        ...state,
        runningTerminals: [...state.runningTerminals, ref],
      });
      events.emit('terminal-output', { ref, data: DEMO_RUN_OUTPUT });
      return ok();
    },
    answerCommands: async () => undefined,
    approveMissionPlan: async () => ({ ok: true, value: undefined }),
    teams: async () => [
      demoTeam(AUTO_TEAM_ID, autoTeam(state.settings)),
      demoTeam(ONE_AGENT_TEAM_ID, soloTeam(state.settings)),
    ],
    async stopScript(workspaceId, kind) {
      const ref = `${workspaceId}:${kind}`;
      setState({
        ...state,
        runningTerminals: state.runningTerminals.filter(
          (entry) => entry !== ref,
        ),
      });
      events.emit('terminal-exit', { ref, exitCode: 0 });
    },
    async checkOutput() {
      return null;
    },
    async scriptOutput(_workspaceId, kind) {
      return kind === 'setup' ? DEMO_SETUP_OUTPUT : null;
    },
  };

  const bridge = {
    async call(method: string, args: unknown[]) {
      const handler = api[method as RemoteMethod] as
        | ((...handlerArgs: unknown[]) => Promise<unknown>)
        | undefined;
      if (!handler) throw new Error(`The demo cannot ${method}.`);
      return handler(...args);
    },
    on: events.on,
  };

  return {
    ...bridge,
    api: apiFor(bridge),
    onConnect(listener) {
      connectListeners.add(listener);
      return () => connectListeners.delete(listener);
    },
    status: () => ONLINE,
    onStatus: () => NO_OP,
    open() {
      connectListeners.forEach((listener) => listener());
      if (started) return;
      started = true;
      for (const reply of world.replies)
        streamReply(reply.sessionId, reply.text, {
          delayMs: OPENING_REPLY_DELAY_MS,
        });
    },
    close() {
      replies.forEach((timer) => clearTimeout(timer));
      replies.clear();
    },
  };
}
