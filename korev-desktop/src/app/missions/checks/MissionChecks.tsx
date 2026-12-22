import type { Mission } from '../../../shared/missions';
import type { AppState, Workspace } from '../../../shared/model';

export interface MissionChecksProps {
  state: AppState;
  mission: Mission;
  workspace: Workspace;
}

export function MissionChecks(_props: MissionChecksProps) {
  return null;
}
