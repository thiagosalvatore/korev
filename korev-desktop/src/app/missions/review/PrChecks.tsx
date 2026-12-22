import type { AppState, PrStatus, Workspace } from '../../../shared/model';

export interface PrChecksProps {
  state: AppState;
  workspace: Workspace;
  pr: PrStatus;
}

export function PrChecks(_props: PrChecksProps) {
  return null;
}
