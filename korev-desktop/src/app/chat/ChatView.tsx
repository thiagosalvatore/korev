import { useRef, useState, type ReactNode } from 'react';
import { Button, cn, Icon, Spinner, Tabs } from '../../design-system';
import {
  AGENT_LABELS,
  PLAN_FEEDBACK_PLACEHOLDER,
  QUESTION_REPLY_PLACEHOLDER,
  chatClaudeAccount,
  pendingDecisions,
  planLimitsKey,
  STOP_BEFORE_SWITCHING,
  supportsClaudeShip,
  type AppState,
  type AskChat,
  type ChatItem,
  type ChatSession,
  type ContextUsage,
  type ModelChoice,
  type OrchestrationRun,
  type Workspace,
} from '../../shared/model';
import {
  focusComposerIn,
  isClaudeShipLine,
  openClaudeShip,
  openDiff,
  openAsk,
  openFile,
  resumeMission,
  selectWorkspace,
  sendToChat,
} from '../actions';
import { AGENT_ICONS } from '../agentIcons';
import { api } from '../bridge';
import { loadoutChoices, modelChoices } from '../../shared/format';
import { toWorkspaceRelative } from '../../shared/fileRefs';
import { missionPause, missionWorkspaces } from '../../shared/missions';
import { CostLimitBar } from '../missions/teams/CostLimit';
import { useRepoGithubUrl, useTranscript } from '../hooks';
import { reportFailure, toast } from '../ui/toast';
import {
  crossRepoLead,
  groupRepoName,
  waitsForLane,
  workspaceLabel,
} from '../../shared/workspaces';
import {
  EMPTY_EXPLAINER_UI,
  EMPTY_WORKSPACE_UI,
  updateExplainerUi,
  updateWorkspaceUi,
  useUi,
  type DiffComment,
  type ExplainerMode,
} from '../ui-store';
import { ExplainerView } from '../explainer/ExplainerView';
import { Composer, saveDraft } from './Composer';
import { ClaudeAccountPicker } from './ClaudeAccountPicker';
import { QUEUED_HINT } from './ComposerToolbar';
import { RunDecisions } from '../RunsPage';
import { PlanReview } from './PermissionCard';
import { QuestionPanel } from './QuestionPanel';
import { QueuedMessages } from './QueuedMessages';
import { Transcript } from './Transcript';
import { usePendingAnswer } from './usePendingAnswer';

export interface ChatViewProps {
  state: AppState;
  workspace: Workspace | null;
  session: ChatSession;
  empty?: ReactNode;
  placeholder?: string;
  repoId?: string | null;
  autoFocus?: boolean;
  answersByKey?: boolean;
  linkedExplainer?: AskChat;
  closed?: ReactNode;
}

const NO_COMMENTS: DiffComment[] = [];
const EXPLAINER_TABS = [
  { id: 'explainer', label: 'Explanation', icon: 'book-open-text' as const },
  { id: 'chat', label: 'Chat', icon: 'message-square' as const },
];
const EXPLAINER_PLACEHOLDER = 'Ask a question about this change';
const SEND_AT_ONCE_HINT = 'Sent to the agent at once';
const PLAN_FEEDBACK_HINT = 'Sends feedback on the plan';
const QUESTION_REPLY_SEND_HINT = 'Answers the question';
const SWITCH_REPLAYS_CHAT =
  'Switching agents mid-chat replays the conversation, so the next reply is slower and uses more tokens';

function latestContext(items: ChatItem[] | null): ContextUsage | null {
  const result = items?.findLast(
    (item) => item.kind === 'result' && item.context,
  );
  return result?.kind === 'result' ? (result.context ?? null) : null;
}

type UserItem = Extract<ChatItem, { kind: 'user' }>;

function isQueued(item: ChatItem): item is UserItem {
  return item.kind === 'user' && Boolean(item.queued);
}

function splitQueued(items: ChatItem[]) {
  return {
    queued: items.filter(isQueued),
    sent: items.filter((item) => !isQueued(item)),
  };
}

function PausedBar({ workspaceId }: { workspaceId: string }) {
  return (
    <div className="mb-2 flex items-center gap-2.5 rounded-lg bg-raised px-3.5 py-2 text-sm text-fg-2">
      <Icon name="circle-pause" size={15} className="flex-none text-fg-3" />
      <span className="flex-1">
        This mission is paused. Messages wait until it continues.
      </span>
      <Button size="sm" onClick={() => void resumeMission(workspaceId)}>
        Resume
      </Button>
    </div>
  );
}

function WaitingForLane({ lead, repo }: { lead: Workspace; repo: string }) {
  return (
    <div className="flex max-w-md flex-col items-center gap-3 text-center">
      <Icon name="link" size={22} className="text-fg-3" />
      <p className="m-0 text-sm text-fg-2">
        This workspace's agent starts when you approve the plan in {repo}.
      </p>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => selectWorkspace(lead.id)}
      >
        Open {repo}
      </Button>
    </div>
  );
}

function EmptyChat({
  state,
  session,
  workspace,
}: {
  state: AppState;
  session: ChatSession;
  workspace: Workspace;
}) {
  const lead = waitsForLane(state, workspace)
    ? crossRepoLead(state, workspace)
    : null;
  if (lead)
    return (
      <WaitingForLane lead={lead} repo={groupRepoName(state, lead) ?? ''} />
    );
  return (
    <div className="flex max-w-md flex-col items-center gap-2 text-center">
      <Icon name={AGENT_ICONS[session.agent]} size={22} className="text-fg-3" />
      <p className="m-0 text-lg font-semibold text-fg-1">
        {AGENT_LABELS[session.agent]} in {workspaceLabel(workspace)}
      </p>
      <p className="m-0 text-sm text-fg-3">
        Working on <span className="font-mono">{workspace.branch}</span>.
        Describe a task to get started.
      </p>
    </div>
  );
}

function hasOneChoice(run?: OrchestrationRun): boolean {
  if (!run) return false;
  const { gates, questions } = pendingDecisions(run);
  const open = [...gates, ...questions];
  return open.length === 1 && open[0].options.length > 0;
}

export function ChatView({
  state,
  workspace,
  session,
  empty,
  placeholder,
  repoId,
  autoFocus = true,
  answersByKey = false,
  linkedExplainer,
  closed,
}: ChatViewProps) {
  const items = useTranscript(session.id);
  const explained =
    linkedExplainer?.session ?? (session.explainer ? session : null);
  const explainerItems = useTranscript(explained?.id ?? session.id);
  const { queued, sent } = splitQueued(items ?? []);
  const running = state.runningSessions.includes(session.id);
  const onlyWaitsInBackground = running && sent.at(-1)?.kind === 'result';
  const comments = useUi((ui) =>
    workspace
      ? (ui.workspaces[workspace.id] ?? EMPTY_WORKSPACE_UI).comments
      : NO_COMMENTS,
  );
  const [draftVersion, setDraftVersion] = useState(0);
  const pending = usePendingAnswer(state, workspace, session, items);
  const { question, picks, textPlan, reviewingPlan } = pending;
  const agent = state.agents.find((entry) => entry.agent === session.agent);
  const claudeAccount = chatClaudeAccount(session, state.settings);
  const archived = Boolean(workspace?.archivedAt);
  const pause = workspace && missionPause(state, workspace.id);
  const chatRepoId = workspace?.repoId ?? repoId ?? null;
  const repoUrl = useRepoGithubUrl(chatRepoId);
  const wide = useUi((ui) => ui.wideChat);
  const explainerMode = useUi(
    (ui) => (ui.explainers[session.id] ?? EMPTY_EXPLAINER_UI).mode,
  );
  const explaining = Boolean(explained) && explainerMode === 'explainer';

  function setExplainerMode(mode: ExplainerMode) {
    updateExplainerUi(session.id, () => ({ mode }));
  }

  const root = useRef<HTMLDivElement>(null);

  function prefillComposer(text: string) {
    saveDraft(session.id, text);
    setDraftVersion((version) => version + 1);
    requestAnimationFrame(() => {
      focusComposerIn(root.current);
      const input = document.activeElement;
      if (input instanceof HTMLTextAreaElement)
        input.setSelectionRange(input.value.length, input.value.length);
    });
  }

  function changeModel(choice: ModelChoice) {
    if (choice.agent === session.agent)
      return void api.updateSession(session.id, { model: choice.id });
    if (running) return toast(STOP_BEFORE_SWITCHING);
    if (items?.length) toast(SWITCH_REPLAYS_CHAT);
    void api.updateSession(session.id, {
      agent: choice.agent,
      model: choice.id,
    });
  }

  function opensClaudeShip(text: string): boolean {
    return (
      session.agent === 'claude' &&
      supportsClaudeShip(state.agents) &&
      isClaudeShipLine(text)
    );
  }

  function send(text: string) {
    if (workspace && opensClaudeShip(text)) {
      openClaudeShip(workspace, text.trim());
      return Promise.resolve(true);
    }
    if (explained) setExplainerMode('chat');
    return sendToChat(session, text, question ? picks : undefined);
  }

  const coordinatedRun = state.runs.findLast(
    (run) => run.coordinatorSessionId === session.id,
  );
  const hasAnswerKeys =
    answersByKey && !question && hasOneChoice(coordinatedRun);
  const [startsInComposer] = useState(autoFocus && !hasAnswerKeys);

  function composerPlaceholder() {
    if (explaining) return EXPLAINER_PLACEHOLDER;
    if (reviewingPlan) return PLAN_FEEDBACK_PLACEHOLDER;
    if (question) return QUESTION_REPLY_PLACEHOLDER;
    return placeholder;
  }

  function composerSendHint() {
    if (reviewingPlan) return PLAN_FEEDBACK_HINT;
    if (question) return QUESTION_REPLY_SEND_HINT;
    if (onlyWaitsInBackground) return SEND_AT_ONCE_HINT;
    if (running && state.settings.queueWhileRunning) return QUEUED_HINT;
    return undefined;
  }

  async function sendQueuedNow(itemId: string) {
    reportFailure(await api.sendQueuedNow(session.id, itemId));
  }

  async function removeQueued(itemId: string) {
    reportFailure(await api.removeQueued(session.id, itemId));
  }

  async function revert(itemId: string) {
    const result = await api.revert(session.id, itemId);
    if (!reportFailure(result)) return;
    saveDraft(session.id, result.value);
    setDraftVersion((version) => version + 1);
  }

  return (
    <div ref={root} className="flex min-h-0 flex-1 flex-col">
      {explained ? (
        <div className="flex flex-none justify-center pt-3">
          <Tabs
            variant="pill"
            tabs={EXPLAINER_TABS}
            value={explainerMode}
            onChange={(mode) => setExplainerMode(mode as ExplainerMode)}
          />
        </div>
      ) : null}
      {explained?.explainer && explaining ? (
        <ExplainerView
          sessionId={explained.id}
          explainerRef={explained.explainer}
          items={explainerItems}
          onAsk={prefillComposer}
          onShowChat={
            linkedExplainer
              ? () => openAsk(linkedExplainer.id)
              : () => setExplainerMode('chat')
          }
          onOpenInDiff={
            workspace ? (file) => openDiff(workspace.id, file) : null
          }
        />
      ) : items ? (
        <Transcript
          sessionId={session.id}
          items={sent}
          running={running}
          activity={state.settings.chatActivity}
          empty={
            empty ??
            (workspace ? (
              <EmptyChat
                state={state}
                session={session}
                workspace={workspace}
              />
            ) : null)
          }
          onRevert={(itemId) => void revert(itemId)}
          onOpenTurnFile={(file, range) => {
            if (workspace) openDiff(workspace.id, file, range);
          }}
          onOpenFile={
            workspace
              ? (file, line) =>
                  openFile(
                    workspace.id,
                    toWorkspaceRelative(workspace.path, file),
                    { line },
                  )
              : undefined
          }
          onRespond={pending.respond}
          onRetry={(text) => void send(text)}
          onHandoff={pending.handoff}
          onOpenExplainer={
            explained ? () => setExplainerMode('explainer') : undefined
          }
          laneRepos={pending.laneRepos}
          repoUrl={repoUrl}
          wide={wide}
          autoFocus={autoFocus}
          footer={
            <>
              {textPlan ? (
                <PlanReview
                  key={textPlan.id}
                  plan={textPlan.plan}
                  showPlan={false}
                  laneRepos={pending.laneRepos}
                  onApprove={pending.approvePlan}
                  onHandoff={pending.handoff}
                />
              ) : null}
              {coordinatedRun ? (
                <RunDecisions run={coordinatedRun} hasKeys={hasAnswerKeys} />
              ) : null}
            </>
          }
        />
      ) : (
        <Spinner />
      )}
      <div className={cn('mx-auto w-full px-6 pb-4', !wide && 'max-w-[820px]')}>
        {closed ? (
          closed
        ) : archived ? (
          <p className="m-0 rounded-md bg-active px-3 py-2 text-sm text-fg-2">
            This workspace is archived. Unarchive it from History to keep
            working.
          </p>
        ) : (
          <>
            {question?.questions ? (
              <QuestionPanel
                key={question.id}
                questions={question.questions}
                picks={picks}
                onPick={(questionText, labels) =>
                  pending.pick(question.id, questionText, labels)
                }
                onRespond={(response) => pending.respond(question.id, response)}
              />
            ) : null}
            {pause?.by === 'you' ? (
              <PausedBar workspaceId={workspace!.id} />
            ) : null}
            {pause && pause.by !== 'you' ? (
              <CostLimitBar
                pause={pause}
                workspaces={missionWorkspaces(state, workspace!.id)}
              />
            ) : null}
            <QueuedMessages
              messages={queued}
              onSendNow={
                pause ? undefined : (itemId) => void sendQueuedNow(itemId)
              }
              onRemove={(itemId) => void removeQueued(itemId)}
            />
            <Composer
              key={`${session.id}:${draftVersion}`}
              draftKey={session.id}
              agent={session.agent}
              models={modelChoices(state, session.agent, claudeAccount)}
              loadout={loadoutChoices(state, session.agent, claudeAccount)}
              snippets={state.settings.snippets}
              fast={session.fast}
              repoId={chatRepoId}
              onFastChange={(fast) =>
                void api.updateSession(session.id, { fast })
              }
              model={session.model}
              effort={session.effort}
              planMode={session.planMode}
              running={running}
              workspaceId={workspace?.id ?? null}
              comments={comments}
              otherTabs={
                workspace?.sessions.filter(
                  (entry) => entry.id !== session.id,
                ) ?? []
              }
              pendingPlan={session.pendingPlan}
              onDiscardPendingPlan={() =>
                void api.updateSession(session.id, { pendingPlan: null })
              }
              placeholder={composerPlaceholder()}
              sendHint={composerSendHint()}
              sendReady={pending.answerReady}
              autoFocus={(startsInComposer || draftVersion > 0) && !explaining}
              usage={{
                context: latestContext(items),
                limits:
                  state.planLimits[planLimitsKey(session, state.settings)] ??
                  [],
              }}
              accountPicker={
                <ClaudeAccountPicker
                  session={session}
                  settings={state.settings}
                />
              }
              onModelChange={changeModel}
              onEffortChange={(effort) =>
                void api.updateSession(session.id, { effort })
              }
              onPlanModeChange={(planMode) =>
                void api.updateSession(session.id, { planMode })
              }
              onClearComments={() => {
                if (workspace)
                  updateWorkspaceUi(workspace.id, () => ({ comments: [] }));
              }}
              onStop={() => void api.stop(session.id)}
              onSend={send}
            />
          </>
        )}
        {agent && !agent.version ? (
          <p className="mt-2 mb-0 text-xs text-danger-text">
            {AGENT_LABELS[session.agent]} CLI was not found on your PATH.
            Install it to chat.
          </p>
        ) : null}
      </div>
    </div>
  );
}
