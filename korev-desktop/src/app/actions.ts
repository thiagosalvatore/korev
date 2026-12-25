import type {
  QuestionPicks,
  ChatSession,
  AgentKind,
  AskChat,
  AppState,
  EditorId,
  InboxPullRequest,
  PrStatus,
  PrThread,
  Result,
  SendOptions,
  TerminalPreset,
  TurnRange,
  Workspace,
  WorkspaceSource,
} from '../shared/model';
import { formatComments } from '../shared/comments';
import { explainedWorkspaceIds } from '../shared/explainer';
import { linkRepoId, type NewWorkspaceLink } from '../shared/korev-link';
import type { Mission } from '../shared/missions';
import { supportsClaudeShip } from '../shared/model';
import {
  activeWorkspaces,
  reviewExplainedBy,
  reviewOfPullRequest,
  workflowChatToOpen,
  workspaceLabel,
} from '../shared/workspaces';
import { api } from './bridge';
import { loadDraft, saveDraft } from './chat/Composer';
import {
  focusedGridPane,
  freeTab,
  isAskPane,
  paneCount,
  placeInPane,
  terminalTabs,
} from './grid';
import {
  AGENT_CHAT_TAB,
  isMissionOpen,
  openMission,
  openMissionPage,
  openWork,
} from './missions/navigation';
import { isWorker } from './missions/shown-workspace';
import { reportFailure, reportSendError, toast } from './ui/toast';
import {
  EMPTY_WORKSPACE_UI,
  getUi,
  setUi,
  tabKey,
  updateExplainerUi,
  updateWorkspaceUi,
  type GridLayout,
  type GridPane,
  type MainTab,
  type PrPickerPurpose,
  type WorkspacePane,
} from './ui-store';

export function selectWorkspace(workspaceId: string) {
  if (getUi().newUi) return openMission(workspaceId);
  setUi({ workspaceId, page: { kind: 'workspace' } });
  void api.focusWorkspaces([workspaceId]);
}

function loopChatToOpen(state: AppState, workspace: Workspace) {
  const workflow = workspace.workflow;
  if (!workflow) return null;
  const justFinished =
    workflow.reason !== null && state.runtime[workspace.id]?.unread;
  if (workflow.stage === 'idle' && !justFinished) return null;
  const sessionId = workflowChatToOpen(workflow);
  return workspace.sessions.some((session) => session.id === sessionId)
    ? sessionId
    : null;
}

export function openWorkspace(state: AppState, workspace: Workspace) {
  selectWorkspace(workspace.id);
  const waiting = workspace.sessions.find((session) =>
    state.waitingSessions.includes(session.id),
  );
  const sessionId = waiting?.id ?? loopChatToOpen(state, workspace);
  if (sessionId) showChat(state, workspace.id, sessionId);
}

function showChat(state: AppState, workspaceId: string, sessionId: string) {
  activateTab(workspaceId, tabKey({ kind: 'chat', sessionId }));
  if (!getUi().newUi) return;
  if (isWorker(state, workspaceId))
    return openWork(workspaceId, AGENT_CHAT_TAB);
  setUi({ missionPane: 'chat' });
}

export function openFoundChat(
  state: AppState,
  workspace: Workspace,
  sessionId: string,
) {
  openMissionPage({
    kind: 'mission',
    id: workspace.id,
    focus: workspace.archivedAt !== null,
  });
  showChat(state, workspace.id, sessionId);
}

export function toggleHandsFree() {
  setUi((ui) => ({ handsFree: !ui.handsFree }));
}

export const NEW_WORKSPACE_DRAFT_KEY = 'new-workspace';

export function openNewWorkspace(repoId: string | null, unattended = false) {
  if (getUi().newUi)
    return openMissionPage({
      kind: 'home',
      mode: 'build',
      repoIds: repoId ? [repoId] : [],
      worksAlone: unattended,
    });
  setUi({ page: { kind: 'new-workspace', repoId, unattended } });
  void api.focusWorkspaces([]);
}

function addToDraft(text: string) {
  const draft = loadDraft(NEW_WORKSPACE_DRAFT_KEY).trimEnd();
  saveDraft(NEW_WORKSPACE_DRAFT_KEY, draft ? `${draft}\n\n${text}` : text);
}

export function openAddedRepo(repoId: string) {
  if (getUi().newUi)
    setUi(({ addedRepoIds }) => ({ addedRepoIds: [...addedRepoIds, repoId] }));
  openNewWorkspace(repoId);
}

let linksOpened = 0;

export function openNewWorkspaceLink(state: AppState, link: NewWorkspaceLink) {
  if (getUi().newUi) {
    if (link.prompt) addToDraft(link.prompt);
    return openNewWorkspace(linkRepoId(state.repos, link.repo));
  }
  if (link.prompt) saveDraft(NEW_WORKSPACE_DRAFT_KEY, link.prompt);
  linksOpened += 1;
  setUi({
    page: {
      kind: 'new-workspace',
      repoId: linkRepoId(state.repos, link.repo),
      linkId: linksOpened,
    },
  });
  void api.focusWorkspaces([]);
}

export const NEW_ASK_DRAFT_KEY = 'new-ask';

export function openAsk(
  askChatId: string | null,
  repoIds: string[] = [],
  prefill?: string,
) {
  if (getUi().newUi) {
    if (askChatId) return openMission(askChatId);
    return openMissionPage({ kind: 'home', mode: 'ask', repoIds, prefill });
  }
  setUi({ page: { kind: 'ask', askChatId, repoIds, prefill } });
  void api.focusWorkspaces([]);
}

export async function openKorevChat() {
  const ask = await api.openKorevChat();
  openAsk(ask.id);
}

export async function startAsk(
  repoIds: string[],
  question: SendOptions,
  onStarted: (ask: AskChat) => void,
) {
  const ask = await api.createAskChat(repoIds);
  onStarted(ask);
  return reportFailure(
    await api.send(ask.session.id, {
      ...question,
      model: question.model || ask.session.model,
    }),
  );
}

function isAskOpen(askChatId: string): boolean {
  const { newUi, page } = getUi();
  if (newUi) return isMissionOpen(askChatId);
  return page.kind === 'ask' && page.askChatId === askChatId;
}

export async function deleteAsk(ask: AskChat) {
  await api.deleteAskChat(ask.id);
  if (isAskOpen(ask.id)) openAsk(null, ask.repoIds);
}

export async function archiveQuestion(ask: AskChat) {
  await api.archiveAskChat(ask.id);
  toast(`Archived ${ask.session.title}`);
}

export async function restoreAsk(ask: AskChat) {
  await api.restoreAskChat(ask.id);
  openAsk(ask.id);
}

export function openSettings(section = 'general') {
  if (getUi().newUi) return openMissionPage({ kind: 'settings', section });
  setUi({ page: { kind: 'settings', section } });
}

export function activateTab(workspaceId: string, key: string) {
  updateWorkspaceUi(workspaceId, () => ({ activeKey: key }));
}

function openExtraTab(workspaceId: string, tab: MainTab) {
  if (getUi().newUi) {
    addExtraTab(workspaceId, tab);
    return openWork(workspaceId);
  }
  if (getUi().page.kind === 'grid') selectWorkspace(workspaceId);
  addExtraTab(workspaceId, tab);
}

function addExtraTab(workspaceId: string, tab: MainTab) {
  updateWorkspaceUi(workspaceId, (current) => {
    const key = tabKey(tab);
    const exists = current.extraTabs.some((entry) => tabKey(entry) === key);
    const extraTabs = exists
      ? current.extraTabs.map((entry) => (tabKey(entry) === key ? tab : entry))
      : [...current.extraTabs, tab];
    return getUi().newUi
      ? { extraTabs, workKey: key }
      : { extraTabs, activeKey: key };
  });
}

export function openDiff(
  workspaceId: string,
  file: string | null = null,
  range: TurnRange | null = null,
) {
  openExtraTab(workspaceId, { kind: 'diff', file, range });
}

export function openFile(
  workspaceId: string,
  file: string,
  options: { line?: number | null; editing?: boolean } = {},
) {
  openExtraTab(workspaceId, { kind: 'file', file, ...options });
}

export function openSearch(workspaceId: string) {
  openExtraTab(workspaceId, { kind: 'search' });
}

export function openComments(workspaceId: string) {
  openExtraTab(workspaceId, { kind: 'comments' });
}

const CONVERSATION_FILE = 'PR conversation';

export function addThreadToChat(
  workspaceId: string,
  thread: PrThread,
  code = '',
) {
  const id = `gh-${thread.id}`;
  const body = thread.comments
    .map((comment) => `@${comment.author} on GitHub: ${comment.body}`)
    .join('\n  ');
  updateWorkspaceUi(workspaceId, (current) =>
    current.comments.some((comment) => comment.id === id)
      ? {}
      : {
          comments: [
            ...current.comments,
            {
              id,
              file: thread.path ?? CONVERSATION_FILE,
              line: thread.line ?? 0,
              code,
              body,
            },
          ],
        },
  );
}

function tabId(): string {
  return Date.now().toString(36);
}

export function terminalTabRef(workspaceId: string, id: string): string {
  return `${workspaceId}:tab-${id}`;
}

export function openTerminalTab(workspaceId: string, preset: TerminalPreset) {
  openExtraTab(workspaceId, { kind: 'terminal', id: tabId(), preset });
}

const CLAUDE_SHIP_LINE = /^\/(ship|steward)(\s.*)?$/;

export function isClaudeShipLine(text: string): boolean {
  return CLAUDE_SHIP_LINE.test(text.trim());
}

export function claudeShipCommand(
  state: AppState,
  workspace: Workspace,
): '/ship' | '/steward' {
  const branchHasOpenPr = (state.runtime[workspace.id]?.prs ?? []).some(
    (pr) => pr.state === 'OPEN' && pr.headRefName === workspace.branch,
  );
  return branchHasOpenPr ? '/steward' : '/ship';
}

export function claudeShipLabel(command: string): string {
  return `Open Claude Ship (${command})`;
}

export function openClaudeShip(workspace: Workspace, input: string) {
  openExtraTab(workspace.id, {
    kind: 'terminal',
    id: tabId(),
    preset: 'ship',
    input,
  });
}

export function openBrowser(workspaceId: string, url: string) {
  openExtraTab(workspaceId, { kind: 'browser', id: tabId(), url });
}

export async function newChat(workspace: Workspace, agent: AgentKind) {
  const session = await api.newSession(workspace.id, agent);
  activateTab(workspace.id, tabKey({ kind: 'chat', sessionId: session.id }));
  return session;
}

export async function newChatInMission(state: AppState, workspace: Workspace) {
  const session = await newChat(workspace, state.settings.defaultAgent);
  showChat(state, workspace.id, session.id);
}

export async function reviewChanges(state: AppState, workspace: Workspace) {
  const started = await api.startReview(workspace.id);
  if (reportFailure(started)) showChat(state, workspace.id, started.value);
}

export async function sendToChat(
  session: ChatSession,
  text: string,
  answers?: QuestionPicks,
): Promise<boolean> {
  const { agent, model, effort, planMode, fast } = session;
  return reportFailure(
    await api.send(session.id, {
      text,
      agent,
      model,
      effort,
      planMode,
      fast,
      answers,
    }),
  );
}

export async function sendDiffComments(state: AppState, workspace: Workspace) {
  const { comments } = getUi().workspaces[workspace.id] ?? EMPTY_WORKSPACE_UI;
  const sessionId = activeSessionId(workspace);
  const session = workspace.sessions.find((entry) => entry.id === sessionId)!;
  showChat(state, workspace.id, sessionId);
  if (state.waitingSessions.includes(sessionId)) return;
  updateWorkspaceUi(workspace.id, () => ({ comments: [] }));
  const text = formatComments(comments).trim();
  if (await sendToChat(session, text).catch(reportSendError)) return;
  updateWorkspaceUi(workspace.id, (current) => ({
    comments: [...comments, ...current.comments],
  }));
}

export async function handoffPlan(workspace: Workspace, sessionId: string) {
  const result = await api.handoffPlan(sessionId);
  if (!reportFailure(result)) return;
  activateTab(workspace.id, tabKey({ kind: 'chat', sessionId: result.value }));
}

export function activeSessionId(workspace: Workspace): string {
  const ui = getUi().workspaces[workspace.id] ?? EMPTY_WORKSPACE_UI;
  const key = ui.activeKey ?? '';
  const session = workspace.sessions.find(
    (entry) => key === `chat:${entry.id}`,
  );
  if (!session && getUi().newUi) return workspace.sessions[0].id;
  return (session ?? workspace.sessions.at(-1) ?? workspace.sessions[0]).id;
}

export async function closeTab(workspace: Workspace, key: string) {
  const ui = getUi().workspaces[workspace.id] ?? EMPTY_WORKSPACE_UI;
  if (key.startsWith('chat:')) {
    if (workspace.sessions.length <= 1) return;
    await api.closeSession(workspace.id, key.slice('chat:'.length));
  } else {
    const closing = ui.extraTabs.find((tab) => tabKey(tab) === key);
    if (closing?.kind === 'terminal')
      void api.closeTerminal(terminalTabRef(workspace.id, closing.id));
    updateWorkspaceUi(workspace.id, (current) => ({
      extraTabs: current.extraTabs.filter((tab) => tabKey(tab) !== key),
    }));
  }
  updateWorkspaceUi(workspace.id, (current) => ({
    activeKey: current.activeKey === key ? null : current.activeKey,
    workKey: current.workKey === key ? null : current.workKey,
  }));
}

function openCreated(created: Result<Workspace[]>) {
  if (!reportFailure(created)) return false;
  selectWorkspace(created.value[0].id);
  return true;
}

export async function createWorkspaces(
  repoIds: string[],
  task: SendOptions | null,
  source?: WorkspaceSource,
  keepAfterMerge = false,
  team?: string,
) {
  const created = await api.createWorkspaces(
    repoIds,
    task,
    source,
    ...(team ? [team] : []),
  );
  if (created.ok && keepAfterMerge) {
    await Promise.all(
      created.value.map((workspace) =>
        api.setKeepAfterMerge(workspace.id, true),
      ),
    );
  }
  return openCreated(created);
}

export async function startFromAsk(ask: AskChat) {
  return openCreated(await api.startFromAsk(ask.id));
}

export async function archiveWorkspace(state: AppState, workspace: Workspace) {
  const remaining = activeWorkspaces(state).filter(
    (ws) => ws.id !== workspace.id,
  );
  const result = await api.archiveWorkspace(workspace.id);
  if (!reportFailure(result)) return;
  toast(`Archived ${workspaceLabel(workspace)}`, 'neutral');
  if (getUi().newUi || getUi().workspaceId !== workspace.id) return;
  const next =
    remaining.find((ws) => ws.repoId === workspace.repoId) ?? remaining[0];
  if (next) selectWorkspace(next.id);
  else openNewWorkspace(workspace.repoId);
}

export async function archiveMission(mission: Mission) {
  const result = await api.archiveMission(
    mission.workspaces.map((workspace) => workspace.id),
  );
  if (reportFailure(result)) toast(`Archived ${mission.title}`);
}

export function requestArchiveMission(mission: Mission) {
  if (mission.ask) return void archiveQuestion(mission.ask);
  if (mission.status === 'merged') return void archiveMission(mission);
  setUi({ archivingMission: mission.id });
}

export async function reopenMission(mission: Mission) {
  const result = await api.restoreMission(
    mission.workspaces.map((workspace) => workspace.id),
  );
  if (reportFailure(result)) toast(`Reopened ${mission.title}`, 'success');
}

export async function pauseMission(workspaceId: string) {
  reportFailure(await api.pauseMission(workspaceId));
}

export async function resumeMission(workspaceId: string) {
  reportFailure(await api.resumeMission(workspaceId));
}

export async function retryWorkspace(workspace: Workspace) {
  reportFailure(await api.retryWorkspace(workspace.id));
}

export async function restoreWorkspace(workspace: Workspace) {
  const result = await api.restoreWorkspace(workspace.id);
  if (reportFailure(result)) selectWorkspace(workspace.id);
}

export async function openIn(workspace: Workspace, editor: EditorId) {
  reportFailure(await api.openIn(workspace.id, editor));
}

export async function createPr(state: AppState, workspace: Workspace) {
  if (
    state.settings.createPrWith === 'claude-ship' &&
    supportsClaudeShip(state.agents)
  )
    return openClaudeShip(workspace, '/ship');
  reportFailure(await api.createPr(workspace.id, activeSessionId(workspace)));
}

export async function fixErrors(workspace: Workspace, pr: PrStatus) {
  reportFailure(
    await api.fixChecks(workspace.id, activeSessionId(workspace), pr.number),
  );
}

export async function resolveConflicts(workspace: Workspace, pr: PrStatus) {
  reportFailure(
    await api.resolveConflicts(
      workspace.id,
      activeSessionId(workspace),
      pr.number,
    ),
  );
}

export async function openPrAsWorkspace(workspace: Workspace, pr: PrStatus) {
  const opened = await api.openPrAsWorkspace(workspace.id, pr.number);
  if (reportFailure(opened)) selectWorkspace(opened.value.id);
}

export async function explainWorkspace(state: AppState, workspace: Workspace) {
  const started = await api.startExplainer({
    kind: 'workspace',
    workspaceId: workspace.id,
  });
  if (!reportFailure(started)) return;
  const { newUi, page } = getUi();
  if (!newUi && page.kind !== 'workspace') selectWorkspace(workspace.id);
  showChat(state, workspace.id, started.value.sessionId);
}

export function openPrPicker(purpose: PrPickerPurpose) {
  setUi({ prPicker: purpose });
}

function showExplanationIn(review: AskChat) {
  updateExplainerUi(review.session.id, () => ({ mode: 'explainer' }));
  openAsk(review.id);
}

export function openExplainerChat(ask: AskChat) {
  updateExplainerUi(ask.session.id, () => ({ mode: 'chat' }));
  openAsk(ask.id);
}

export function openExplanation(state: AppState, sessionId: string) {
  const explainerChat = state.askChats.find(
    (entry) => entry.session.id === sessionId,
  );
  const review = explainerChat && reviewExplainedBy(state, explainerChat);
  if (review) return showExplanationIn(review);
  const explained = explainerChat?.session.explainer;
  const reviewed =
    explained &&
    explainedWorkspaceIds(explained).find((id) =>
      state.workspaces.some((ws) => ws.id === id),
    );
  if (getUi().newUi && reviewed)
    return openMissionPage({
      kind: 'review',
      id: reviewed,
      briefingAt: Date.now(),
    });
  updateExplainerUi(sessionId, () => ({ mode: 'explainer' }));
  const workspace = state.workspaces.find((ws) =>
    ws.sessions.some((session) => session.id === sessionId),
  );
  if (workspace) {
    selectWorkspace(workspace.id);
    return showChat(state, workspace.id, sessionId);
  }
  const ask = state.askChats.find((entry) => entry.session.id === sessionId);
  if (ask) openAsk(ask.id);
}

export async function explainPullRequest(
  state: AppState,
  repoId: string,
  number: number,
) {
  const started = await api.startExplainer({ kind: 'pr', repoId, number });
  if (!reportFailure(started)) return;
  setUi({ prPicker: null });
  const review = reviewOfPullRequest(state, repoId, number);
  if (review) return showExplanationIn(review);
  openAsk(started.value.askChatId);
}

export async function reviewPullRequest(repoId: string, number: number) {
  const started = await api.reviewPullRequest(repoId, number);
  if (!reportFailure(started)) return;
  setUi({ prPicker: null });
  openAsk(started.value.askChatId);
}

export async function mergePr(workspace: Workspace, pr: PrStatus) {
  const result = await api.mergePr(workspace.id, pr.number);
  if (!reportFailure(result)) return;
  if (result.value === 'merged') return toast('Pull request merged', 'success');
  toast(
    `GitHub accepted the merge of #${pr.number}, but has not merged it yet`,
    'neutral',
  );
}

export async function toggleRunScript(state: AppState, workspace: Workspace) {
  const ref = `${workspace.id}:run`;
  updateWorkspaceUi(workspace.id, () => ({ terminalTab: 'run' }));
  setUi({ terminal: true, panel: true });
  if (state.runningTerminals.includes(ref)) {
    await api.stopScript(workspace.id, 'run');
    return;
  }
  const scriptId = getUi().workspaces[workspace.id]?.runScriptId ?? undefined;
  reportFailure(await api.startScript(workspace.id, 'run', scriptId));
}

export async function startRunScript(workspace: Workspace, scriptId: string) {
  updateWorkspaceUi(workspace.id, () => ({
    terminalTab: 'run',
    runScriptId: scriptId,
  }));
  setUi({ terminal: true, panel: true });
  reportFailure(await api.startScript(workspace.id, 'run', scriptId));
}

export function focusComposerIn(chat: ParentNode | null) {
  chat?.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus();
}

export function focusComposer() {
  const { newUi, page } = getUi();
  const scope = !newUi && page.kind === 'grid' ? '[data-grid-focused] ' : '';
  document
    .querySelector<HTMLTextAreaElement>(`${scope}[data-composer]`)
    ?.focus();
}

export function openRuns() {
  setUi({ page: { kind: 'runs' } });
}

export function openGrid() {
  setUi({ page: { kind: 'grid' } });
}

export function openBoard() {
  setUi({ page: { kind: 'board' } });
}

export function showOnBoard(swimlaneId: string | null, name: string) {
  setUi({
    page: { kind: 'board' },
    boardLayout: 'task',
    boardTarget: swimlaneId,
  });
  if (!swimlaneId) toast(`Everything in ${name} is archived`, 'neutral');
}

export function openAutomations() {
  setUi({ page: { kind: 'automations' } });
}

export function openQueue() {
  setUi({ page: { kind: 'queue' } });
}

export function openPullRequests() {
  setUi({ page: { kind: 'pull-requests' } });
}

export async function reviewInboxPullRequest(
  pr: Pick<InboxPullRequest, 'repoId' | 'number'>,
) {
  const started = await api.reviewPullRequest(pr.repoId, pr.number);
  if (reportFailure(started))
    toast(`Started a review of #${pr.number}`, 'success');
}

export async function explainInboxPullRequest({
  repoId,
  number,
}: Pick<InboxPullRequest, 'repoId' | 'number'>) {
  const started = await api.startExplainer({ kind: 'pr', repoId, number });
  if (reportFailure(started))
    toast(`Started an explanation of #${number}`, 'success');
}

type PrBranch = Pick<
  InboxPullRequest,
  'repoId' | 'number' | 'headRefName' | 'baseRefName'
>;

export async function checkOutPullRequest(
  pr: PrBranch,
): Promise<string | null> {
  const created = await api.createWorkspaces([pr.repoId], null, {
    kind: 'pr',
    number: pr.number,
    branch: pr.headRefName,
    baseBranch: pr.baseRefName,
  });
  if (!reportFailure(created)) return null;
  selectWorkspace(created.value[0].id);
  return created.value[0].id;
}

export async function keepPullRequestReady(pr: PrBranch) {
  const workspaceId = await checkOutPullRequest(pr);
  if (workspaceId) await api.setKeepPrReady(workspaceId, true);
}

export function toggleBoard() {
  if (getUi().page.kind !== 'board') return openBoard();
  setUi({ page: { kind: 'workspace' } });
}

export function focusedPane(): GridPane | null {
  return focusedGridPane(getUi().grid);
}

export function expandPane(pane: GridPane) {
  if (isAskPane(pane)) return openAsk(pane.askChatId);
  selectWorkspace(pane.workspaceId);
  activateTab(pane.workspaceId, pane.tabKey);
}

export function toggleGrid() {
  if (getUi().page.kind !== 'grid') return openGrid();
  const pane = focusedPane();
  if (pane) return expandPane(pane);
  setUi({ page: { kind: 'workspace' } });
}

export function toggleCompactNav() {
  setUi((ui) => ({ compactNav: !ui.compactNav }));
}

export function toggleHideIdleRepos() {
  setUi((ui) => ({ hideIdleRepos: !ui.hideIdleRepos }));
}

export function toggleWideChat() {
  setUi((ui) => ({ wideChat: !ui.wideChat }));
}

export function focusPane(index: number) {
  setUi((ui) => ({ grid: { ...ui.grid, focused: index } }));
  const pane = getUi().grid.panes[index];
  if (pane) activatePaneTab(pane);
}

function activatePaneTab(pane: GridPane) {
  if (!isAskPane(pane)) activateTab(pane.workspaceId, pane.tabKey);
}

export function showInPane(index: number, pane: GridPane | null) {
  setUi((ui) => ({
    grid: {
      ...ui.grid,
      panes: placeInPane(ui.grid.panes, index, pane),
      focused: index,
    },
  }));
  if (!pane) return;
  activatePaneTab(pane);
  requestAnimationFrame(focusComposer);
}

export function chatPane(
  workspaceId: string,
  sessionId: string,
): WorkspacePane {
  return { workspaceId, tabKey: tabKey({ kind: 'chat', sessionId }) };
}

export function clearPane(index: number) {
  showInPane(index, null);
}

function panesByLastUse(workspace: Workspace): WorkspacePane[] {
  const { workspaces } = getUi();
  const chats = [...workspace.sessions]
    .reverse()
    .map((session) => chatPane(workspace.id, session.id));
  const terminals = terminalTabs(workspaces, workspace.id).map(
    (tab): WorkspacePane => ({
      workspaceId: workspace.id,
      tabKey: tabKey(tab),
    }),
  );
  const tabs = [...chats, ...terminals];
  const activeKey = workspaces[workspace.id]?.activeKey;
  return [...tabs.filter((pane) => pane.tabKey === activeKey), ...tabs];
}

export function fillPane(
  index: number,
  workspace: Workspace,
  agent: AgentKind,
) {
  const pane = freeTab(getUi().grid.panes, index, panesByLastUse(workspace));
  if (pane) return showInPane(index, pane);
  void newChatInPane(index, workspace, agent);
}

export function newTerminalInPane(
  index: number,
  workspaceId: string,
  preset: TerminalPreset,
) {
  const tab: MainTab = { kind: 'terminal', id: tabId(), preset };
  addExtraTab(workspaceId, tab);
  showInPane(index, { workspaceId, tabKey: tabKey(tab) });
}

export async function newChatInPane(
  index: number,
  workspace: Workspace,
  agent: AgentKind,
) {
  const session = await newChat(workspace, agent);
  showInPane(index, chatPane(workspace.id, session.id));
}

export function setGridLayout(layout: GridLayout) {
  setUi((ui) => ({
    grid: {
      ...ui.grid,
      layout,
      focused: ui.grid.focused < paneCount(layout) ? ui.grid.focused : 0,
    },
  }));
}
