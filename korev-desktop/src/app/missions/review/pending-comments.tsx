import { Button } from '../../../design-system';
import { formatComments, type DiffComment } from '../../../shared/comments';
import type { Mission } from '../../../shared/missions';
import type { AppState, Workspace } from '../../../shared/model';
import { activeSessionId } from '../../actions';
import { api } from '../../bridge';
import { reportFailure, toast } from '../../ui/toast';
import {
  EMPTY_WORKSPACE_UI,
  updateWorkspaceUi,
  useUi,
  type UiState,
} from '../../ui-store';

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
  const coding = workspace.sessions.filter((session) => !session.explainer);
  return coding.find(({ id }) => id === active) ?? coding.at(-1);
}

async function sendToAgent({ workspace, comments }: Pending) {
  const session = codingSession(workspace);
  if (!session) return toast('This workspace has no chat', 'danger');
  const { agent, model, effort, fast, claudeAccount } = session;
  const sent = await api.send(session.id, {
    text: REQUEST + formatComments(comments),
    agent,
    model,
    effort,
    fast,
    claudeAccount,
    planMode: false,
  });
  if (!reportFailure(sent)) return;
  deleteComments(
    workspace.id,
    comments.map(({ id }) => id),
  );
  toast('The agent works on your comments');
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
  const repoName = ({ repoId }: Workspace) =>
    state.repos.find(({ id }) => id === repoId)?.name;
  return (
    <div className="flex flex-none flex-col gap-1.5 border-t border-border-1 p-2">
      {pending.map((entry) => {
        const count = entry.comments.length;
        return (
          <Button
            key={entry.workspace.id}
            size="sm"
            variant="primary"
            icon="send"
            className="w-full"
            onClick={() => sendToAgent(entry)}
          >
            Send {count} {count === 1 ? 'comment' : 'comments'}
            {mission.workspaces.length > 1
              ? ` to ${repoName(entry.workspace)}`
              : ''}
          </Button>
        );
      })}
    </div>
  );
}
