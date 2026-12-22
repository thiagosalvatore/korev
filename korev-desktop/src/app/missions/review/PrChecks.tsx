import type { AppState, PrStatus, Workspace } from '../../../shared/model';
import { CheckList, PrActions, PrState } from '../../GitPanel';

export interface PrChecksProps {
  state: AppState;
  workspace: Workspace;
  pr: PrStatus;
}

export function PrChecks({ state, workspace, pr }: PrChecksProps) {
  return (
    <div className="flex flex-col gap-3 px-5 py-3">
      <PrState pr={pr} />
      <PrActions state={state} workspace={workspace} pr={pr} />
      <CheckList checks={pr.checks} />
    </div>
  );
}
