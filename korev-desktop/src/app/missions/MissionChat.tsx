import type { ReactNode } from 'react';
import { hasWorktree, type AppState, type Workspace } from '../../shared/model';
import { activateTab, activeSessionId, closeTab } from '../actions';
import { AGENT_ICONS } from '../agentIcons';
import { ChatView } from '../chat/ChatView';
import { PrHandbackBar } from '../PrHandbackBar';
import { useUi } from '../ui-store';
import { WorktreePending } from '../WorkspaceView';
import { ClosableTabs } from './ClosableTabs';

function ChatTabs({
  state,
  workspace,
  selected,
}: {
  state: AppState;
  workspace: Workspace;
  selected: string;
}) {
  if (workspace.sessions.length < 2) return null;
  const chatKey = (sessionId: string) => `chat:${sessionId}`;
  return (
    <ClosableTabs
      label="Chats"
      tabs={workspace.sessions.map((session) => ({
        key: chatKey(session.id),
        label: session.title,
        icon: AGENT_ICONS[session.agent],
        running: state.runningSessions.includes(session.id),
        onClose: workspace.archivedAt
          ? undefined
          : () => void closeTab(workspace, chatKey(session.id)),
      }))}
      selected={chatKey(selected)}
      onSelect={(key) => activateTab(workspace.id, key)}
    />
  );
}

export function MissionChat({
  state,
  workspace,
  placeholder,
  answersByKey,
  closed,
}: {
  state: AppState;
  workspace: Workspace;
  placeholder: string;
  answersByKey?: boolean;
  closed?: ReactNode;
}) {
  const sessionId = useUi(() => activeSessionId(workspace));
  const session = workspace.sessions.find((entry) => entry.id === sessionId)!;
  const runtime = state.runtime[workspace.id];
  if (runtime && !hasWorktree(runtime))
    return (
      <WorktreePending state={state} workspace={workspace} runtime={runtime} />
    );
  return (
    <>
      <ChatTabs state={state} workspace={workspace} selected={session.id} />
      <PrHandbackBar state={state} workspace={workspace} />
      <ChatView
        key={session.id}
        state={state}
        workspace={workspace}
        session={session}
        placeholder={placeholder}
        answersByKey={answersByKey}
        closed={closed}
      />
    </>
  );
}
