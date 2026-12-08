import { Button, Icon } from '../design-system';
import {
  failingRequiredChecks,
  type AppState,
  type PrStatus,
  type Workspace,
} from '../shared/model';
import { prNeedsYou, prsWithProblems, prSummary } from '../shared/workspaces';
import { fixErrors, openComments, resolveConflicts } from './actions';
import { api } from './bridge';
import { Banner } from './ui/Banner';

function PrFixButtons({
  workspace,
  pr,
}: {
  workspace: Workspace;
  pr: PrStatus;
}) {
  return (
    <>
      {failingRequiredChecks(pr).length ? (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => void fixErrors(workspace, pr)}
        >
          Fix #{pr.number} checks
        </Button>
      ) : null}
      {pr.mergeable === 'CONFLICTING' ? (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => void resolveConflicts(workspace, pr)}
        >
          Resolve #{pr.number} conflicts
        </Button>
      ) : null}
    </>
  );
}

export function PrHandbackBar({
  state,
  workspace,
}: {
  state: AppState;
  workspace: Workspace;
}) {
  if (!prNeedsYou(state, workspace)) return null;
  const prs = prsWithProblems(state.runtime[workspace.id]!);
  const hasThreads = prs.some((pr) => pr.unansweredThreads.length);
  return (
    <Banner
      tone="warning"
      icon={<Icon name="git-pull-request" size={14} />}
      className="mx-3 mt-2 flex-none"
      action={
        <div className="flex items-center gap-1.5">
          {prs.map((pr) => (
            <PrFixButtons key={pr.number} workspace={workspace} pr={pr} />
          ))}
          {hasThreads ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => openComments(workspace.id)}
            >
              Open comments
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void api.dismissPrProblems(workspace.id)}
          >
            Dismiss
          </Button>
        </div>
      }
    >
      <span className="block">These pull requests need you:</span>
      {prs.map((pr) => (
        <span key={pr.number} className="block">
          {prSummary(pr)}
        </span>
      ))}
    </Banner>
  );
}
