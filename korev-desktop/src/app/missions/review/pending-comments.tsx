import { useState } from 'react';
import { Button } from '../../../design-system';
import { formatComments, type DiffComment } from '../../../shared/comments';
import type { Mission } from '../../../shared/missions';
import type { AppState, Workspace } from '../../../shared/model';
import { REVIEWER_ROLE } from '../../../shared/teams';
import { workspaceLabel } from '../../../shared/workspaces';
import { activeSessionId, sendToChat } from '../../actions';
import { reportSendError, toast } from '../../ui/toast';
import {
  EMPTY_WORKSPACE_UI,
  updateWorkspaceUi,
  useUi,
  type UiState,
} from '../../ui-store';
import { openMission } from '../navigation';

const REQUEST = 'Look at my review of your work.';

interface Pending {
  workspace: Workspace;
  comments: DiffComment[];
}

function pendingOf(mission: Mission, workspaces: UiState['workspaces']) {
  return mission.workspaces
    .filter(({ archivedAt }) => !archivedAt)
    .map(
      (workspace): Pending => ({
        workspace,
        comments: workspaces[workspace.id]?.comments ?? [],
      }),
    )
    .filter(({ comments }) => comments.length);
}

export function usePendingComments(mission: Mission): Pending[] {
  return pendingOf(
    mission,
    useUi((ui) => ui.workspaces),
  );
}

export function useWorkspaceUi(workspaceId: string) {
  return useUi((ui) => ui.workspaces[workspaceId] ?? EMPTY_WORKSPACE_UI);
}

export function addComment(workspaceId: string, comment: DiffComment) {
  updateWorkspaceUi(workspaceId, ({ comments }) => ({
    comments: [...comments, comment],
  }));
}

export function deleteComments(workspaceId: string, ids: string[]) {
  updateWorkspaceUi(workspaceId, ({ comments }) => ({
    comments: comments.filter(({ id }) => !ids.includes(id)),
  }));
}

function codingSession(workspace: Workspace) {
  const active = activeSessionId(workspace);
  const coding = workspace.sessions.filter(
    ({ id, explainer, role }) =>
      !explainer &&
      role !== REVIEWER_ROLE &&
      id !== workspace.workflow?.reviewSessionId,
  );
  return coding.find(({ id }) => id === active) ?? coding[0];
}

async function sendToAgent({ workspace, comments }: Pending) {
  const session = codingSession(workspace);
  if (!session) return toast('This workspace has no chat', 'danger');
  const text = REQUEST + formatComments(comments);
  const chat = { ...session, planMode: false };
  if (!(await sendToChat(chat, text).catch(reportSendError))) return;
  deleteComments(
    workspace.id,
    comments.map(({ id }) => id),
  );
  toast('The agent works on your comments');
}

function SendButton({
  state,
  entry,
  to,
}: {
  state: AppState;
  entry: Pending;
  to: string;
}) {
  const [sending, setSending] = useState(false);
  const session = codingSession(entry.workspace);
  const count = entry.comments.length;
  if (session && state.waitingSessions.includes(session.id))
    return (
      <Button
        size="sm"
        icon="message-circle-question"
        className="w-full"
        onClick={() => openMission(entry.workspace.id)}
      >
        Answer the agent before you send
      </Button>
    );
  const send = async () => {
    setSending(true);
    await sendToAgent(entry);
    setSending(false);
  };
  return (
    <Button
      size="sm"
      variant="primary"
      icon="send"
      className="w-full"
      disabled={sending}
      onClick={send}
    >
      Send {count} {count === 1 ? 'comment' : 'comments'}
      {to}
    </Button>
  );
}

export function SendComments({
  state,
  mission,
}: {
  state: AppState;
  mission: Mission;
}) {
  const pending = usePendingComments(mission);
  if (!pending.length) return null;
  const { workspaces } = mission;
  const receiver = (workspace: Workspace) => {
    if (workspaces.length < 2) return '';
    const { repoId } = workspace;
    const sameRepo = workspaces.filter((entry) => entry.repoId === repoId);
    if (sameRepo.length > 1) return ` to ${workspaceLabel(workspace)}`;
    return ` to ${state.repos.find(({ id }) => id === repoId)?.name}`;
  };
  return (
    <div className="flex flex-none flex-col gap-1.5 border-t border-border-1 p-2">
      {pending.map((entry) => (
        <SendButton
          key={entry.workspace.id}
          state={state}
          entry={entry}
          to={receiver(entry.workspace)}
        />
      ))}
    </div>
  );
}
