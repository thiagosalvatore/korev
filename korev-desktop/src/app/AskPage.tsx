import { useState } from 'react';
import { Button, cn, Icon, IconButton, type IconName } from '../design-system';
import type { AppState, AskChat } from '../shared/model';
import {
  deleteAsk,
  explainPullRequest,
  NEW_ASK_DRAFT_KEY,
  openAsk,
  openPrPicker,
  startAsk,
  startFromAsk,
} from './actions';
import { api } from './bridge';
import { ChatView } from './chat/ChatView';
import { ClaudeAccountMenu } from './chat/ClaudeAccountPicker';
import { parsePrUrl } from '../shared/explainer';
import { Composer } from './chat/Composer';
import { ShareChatButton } from './chat/exportConversation';
import { WideChatButton } from './chat/WideChatButton';
import { askRepoNames, loadoutChoices, modelChoices } from '../shared/format';
import { explainerOfReview } from '../shared/workspaces';
import { useModelChoice } from './hooks';
import { DRAG_REGION, NO_DRAG, TRAFFIC_LIGHT_GUTTER } from './layout';
import { RepoPicker } from './RepoPicker';
import { useUi } from './ui-store';

export function AskForm({
  state,
  initialRepoIds,
  autoFocus,
  onStarted,
}: {
  state: AppState;
  initialRepoIds: string[];
  autoFocus: boolean;
  onStarted(ask: AskChat): void;
}) {
  const [repoIds, setRepoIds] = useState(initialRepoIds);
  const {
    agent,
    model,
    effort,
    claudeAccount,
    account,
    setEffort,
    choose,
    chooseAccount,
  } = useModelChoice(state);
  const [fast, setFast] = useState(false);

  return (
    <>
      <RepoPicker state={state} selected={repoIds} onChange={setRepoIds} />
      <Composer
        draftKey={NEW_ASK_DRAFT_KEY}
        agent={agent}
        models={modelChoices(state, agent, account)}
        loadout={loadoutChoices(state, agent, account)}
        snippets={state.settings.snippets}
        fast={fast}
        repoId={repoIds[0] ?? null}
        onFastChange={setFast}
        model={model}
        effort={effort}
        planMode={false}
        running={false}
        workspaceId={null}
        autoFocus={autoFocus}
        placeholder="Ask a question. Enter sends it."
        accountPicker={
          <ClaudeAccountMenu
            agent={agent}
            claudeAccount={claudeAccount}
            settings={state.settings}
            onChange={chooseAccount}
          />
        }
        onModelChange={choose}
        onEffortChange={setEffort}
        onPlanModeChange={() => undefined}
        onSend={async (text) =>
          startAsk(
            repoIds,
            {
              text,
              agent,
              model,
              effort,
              planMode: false,
              fast,
              claudeAccount,
            },
            onStarted,
          )
        }
      />
    </>
  );
}

function AskShortcut({
  icon,
  title,
  description,
  onClick,
}: {
  icon: IconName;
  title: string;
  description: string;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      className="flex cursor-pointer items-center gap-3 rounded-md border border-border-1 bg-transparent px-4 py-3 text-left hover:bg-hover"
      onClick={onClick}
    >
      <Icon name={icon} size={16} className="text-accent-text" />
      <span className="flex flex-1 flex-col gap-0.5">
        <span className="text-sm font-medium text-fg-1">{title}</span>
        <span className="text-xs text-fg-3">{description}</span>
      </span>
      <Icon name="chevron-right" size={14} className="text-fg-4" />
    </button>
  );
}

function NewAsk({
  state,
  initialRepoIds,
}: {
  state: AppState;
  initialRepoIds: string[];
}) {
  const sidebar = useUi((ui) => ui.sidebar);

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div
        className={cn(
          'h-11 flex-none',
          DRAG_REGION,
          !sidebar && TRAFFIC_LIGHT_GUTTER,
        )}
      />
      <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 pt-[12vh]">
        <div className="flex w-full max-w-[720px] flex-col gap-4">
          <h1 className="m-0 type-h2 text-fg-1">Ask</h1>
          <p className="m-0 text-sm text-fg-3">
            Ask a question without creating a workspace. Pick repositories to
            ask about their code: the agent reads the latest default branch and
            cannot change anything.
          </p>
          <AskForm
            state={state}
            initialRepoIds={initialRepoIds}
            autoFocus
            onStarted={(ask) => openAsk(ask.id)}
          />
          <AskShortcut
            icon="book-open-text"
            title="Explain a pull request"
            description="Get a plain-words walkthrough of a teammate's pull request before you review it."
            onClick={() => openPrPicker('explain')}
          />
          <AskShortcut
            icon="git-pull-request"
            title="Review a pull request"
            description="Pick a teammate's pull request, then say what to review or run a review skill."
            onClick={() => openPrPicker('review')}
          />
        </div>
      </div>
    </div>
  );
}

function ReviewedPrButton({ url }: { url: string }) {
  const number = parsePrUrl(url)?.number;
  return (
    <Button
      size="sm"
      variant="ghost"
      icon="git-pull-request"
      className={NO_DRAG}
      title="Open PR on GitHub"
      onClick={() => void api.openExternal(url)}
    >
      {number ? `#${number}` : 'Open PR'}
    </Button>
  );
}

function ExplainReviewedPrButton({
  state,
  repoId,
  url,
}: {
  state: AppState;
  repoId: string;
  url: string;
}) {
  const [explaining, setExplaining] = useState(false);
  const number = parsePrUrl(url)?.number;
  if (!number) return null;
  return (
    <Button
      size="sm"
      variant="ghost"
      icon="book-open-text"
      className={NO_DRAG}
      loading={explaining}
      title="Open an explainer that walks through what this pull request changes"
      onClick={async () => {
        setExplaining(true);
        await explainPullRequest(state, repoId, number);
        setExplaining(false);
      }}
    >
      Explain
    </Button>
  );
}

function AskChatView({ state, ask }: { state: AppState; ask: AskChat }) {
  const sidebar = useUi((ui) => ui.sidebar);
  const running = state.runningSessions.includes(ask.session.id);
  const [starting, setStarting] = useState(false);
  const repoNames = askRepoNames(state, ask);
  return (
    <div className="flex min-w-0 flex-1 flex-col bg-app">
      <header
        className={cn(
          'flex h-11 flex-none items-center gap-2 border-b border-border-1 bg-app pr-2',
          DRAG_REGION,
          sidebar ? 'pl-3' : TRAFFIC_LIGHT_GUTTER,
        )}
      >
        <Icon name="message-circle-question" size={14} className="text-fg-3" />
        <span className="truncate text-sm font-semibold text-fg-1">
          {ask.session.title}
        </span>
        <span className="truncate text-xs text-fg-3">
          {ask.automationRun ? 'Automation run' : `${repoNames} · read-only`}
        </span>
        <span className="flex-1" />
        {ask.reviewOf && ask.repoIds[0] ? (
          <ExplainReviewedPrButton
            state={state}
            repoId={ask.repoIds[0]}
            url={ask.reviewOf}
          />
        ) : null}
        {ask.reviewOf ? <ReviewedPrButton url={ask.reviewOf} /> : null}
        {ask.repoIds.length ? (
          <Button
            size="sm"
            variant="primary"
            icon="git-branch-plus"
            className={NO_DRAG}
            disabled={running}
            loading={starting}
            title={`Continue this conversation in a new workspace in ${ask.repoIds.length > 1 ? 'each repository' : 'this repository'}`}
            onClick={async () => {
              setStarting(true);
              await startFromAsk(ask);
              setStarting(false);
            }}
          >
            {ask.repoIds.length > 1 ? 'Start workspaces' : 'Start workspace'}
          </Button>
        ) : null}
        <WideChatButton className={NO_DRAG} />
        <ShareChatButton
          session={ask.session}
          context={{ repo: repoNames, branch: null }}
          className={NO_DRAG}
        />
        <IconButton
          icon="trash-2"
          label="Delete chat"
          size="sm"
          className={NO_DRAG}
          onClick={() => deleteAsk(ask)}
        />
      </header>
      <ChatView
        key={ask.session.id}
        state={state}
        workspace={null}
        repoId={ask.repoIds[0] ?? null}
        session={ask.session}
        placeholder="Ask a follow-up"
        linkedExplainer={explainerOfReview(state, ask)}
      />
    </div>
  );
}

export function AskPage({
  state,
  askChatId,
  repoIds,
}: {
  state: AppState;
  askChatId: string | null;
  repoIds: string[];
}) {
  const ask = state.askChats.find((entry) => entry.id === askChatId);
  if (ask) return <AskChatView state={state} ask={ask} />;
  return <NewAsk state={state} initialRepoIds={repoIds} />;
}
