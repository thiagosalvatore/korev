import {
  mergePlan,
  missionMergeHolder,
} from '../../korev-desktop/src/shared/merge-order';
import type { Mission } from '../../korev-desktop/src/shared/missions';
import type { AppState } from '../../korev-desktop/src/shared/model';

export function mergeActionLabel(
  state: AppState,
  mission: Mission,
): string | null {
  const merge = missionMergeHolder(mission)?.merge;
  if (merge) {
    const done = merge.prs.filter((pr) => pr.state === 'merged').length;
    const label = merge.stoppedAt ? 'Merge stopped at' : 'Merged';
    return `${label} ${done} of ${merge.prs.length}`;
  }
  if (mission.status !== 'ready-to-merge') return null;
  const count = mergePlan(state, mission).ready.length;
  return count > 1 ? `Merge ${count} pull requests` : null;
}
