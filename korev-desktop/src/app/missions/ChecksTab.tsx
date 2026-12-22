import { IconButton } from '../../design-system';
import type { Mission } from '../../shared/missions';
import {
  primaryPr,
  type AppState,
  type PrStatus,
  type Workspace,
} from '../../shared/model';
import { PrComments } from '../comments/PrComments';
import { Menu } from '../ui/Menu';
import { useUi } from '../ui-store';
import { prMenuItems } from '../WorkspaceHeader';
import { MissionChecks } from './checks/MissionChecks';
import { PrChecks } from './review/PrChecks';

function PullRequestSection({
  state,
  workspace,
  pr,
}: {
  state: AppState;
  workspace: Workspace;
  pr: PrStatus;
}) {
  const prs = state.runtime[workspace.id]?.prs ?? [];
  return (
    <section aria-label="Pull request">
      <div className="flex items-center gap-2 px-5 pt-4 pb-1">
        <h2 className="m-0 min-w-0 flex-1 truncate text-sm font-semibold text-fg-1">
          #{pr.number} {pr.title}
        </h2>
        <Menu
          label="Pull requests"
          align="right"
          items={prMenuItems(workspace, pr, prs)}
          trigger={({ toggle }) => (
            <IconButton
              icon="ellipsis"
              label="Choose pull request"
              size="sm"
              onClick={toggle}
            />
          )}
        />
      </div>
      <PrChecks state={state} workspace={workspace} pr={pr} />
      {pr.state === 'OPEN' ? (
        <PrComments state={state} workspace={workspace} />
      ) : null}
    </section>
  );
}

export function ChecksTab({
  state,
  mission,
  workspace,
}: {
  state: AppState;
  mission: Mission;
  workspace: Workspace;
}) {
  const prUrl = useUi((ui) => ui.workspaces[workspace.id]?.prUrl);
  const pr = primaryPr(workspace, state.runtime[workspace.id], prUrl);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <MissionChecks state={state} mission={mission} workspace={workspace} />
      {pr ? (
        <PullRequestSection state={state} workspace={workspace} pr={pr} />
      ) : (
        <p className="m-0 px-5 py-4 text-sm text-fg-3">
          The checks and comments of the pull request show here when it opens.
        </p>
      )}
    </div>
  );
}
