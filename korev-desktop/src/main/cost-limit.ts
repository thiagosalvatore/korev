import {
  costLimitOf,
  isAtCostLimit,
  limitAfterAdding,
  limitText,
  missionCost,
  type CostLimitAnswer,
} from '../shared/mission-cost';
import { missionPause, missionWorkspaces } from '../shared/missions';
import type { MissionPause, PauseReason, Result } from '../shared/model';
import { workspaceLabel } from '../shared/workspaces';
import type { Context } from './context';
import type { MissionPauses } from './mission-pause';

const UNKNOWN_MISSION = 'This mission does not exist any more.';

export interface CostLimits {
  holdsTurn(workspaceId: string): boolean;
  turnFinished(workspaceId: string): void;
  resume(workspaceId: string): Promise<Result>;
  handOver(workspaceId: string): void;
  answer(workspaceId: string, answer: CostLimitAnswer): Promise<Result>;
}

export function createCostLimits(
  ctx: Context,
  pauses: Pick<MissionPauses, 'pause' | 'resume' | 'isPaused'>,
): CostLimits {
  const { state } = ctx.store;
  const continued = new WeakSet<MissionPause>();

  function pauseAtLimit(workspaceId: string) {
    const [oldest] = missionWorkspaces(state, workspaceId);
    ctx.background(
      pauses.pause(workspaceId, 'cost-limit').then(() => undefined),
    );
    if (ctx.deps.isWindowFocused()) return;
    ctx.deps.notify({
      title: `${workspaceLabel(oldest)} reached its cost limit`,
      body: `All agents are paused at ${limitText(costLimitOf(oldest) ?? 0)}. Their work is saved.`,
      workspaceId,
    });
  }

  function changeReason(pause: MissionPause, by: PauseReason): Result {
    pause.by = by;
    ctx.store.save();
    ctx.emitState();
    return { ok: true, value: undefined };
  }

  const isAtLimit = (workspaceId: string) =>
    isAtCostLimit(missionWorkspaces(state, workspaceId));

  return {
    holdsTurn(workspaceId) {
      if (pauses.isPaused(workspaceId)) return true;
      if (!isAtLimit(workspaceId)) return false;
      pauseAtLimit(workspaceId);
      return true;
    },
    turnFinished(workspaceId) {
      if (pauses.isPaused(workspaceId) || !isAtLimit(workspaceId)) return;
      const othersRun = missionWorkspaces(state, workspaceId).some(
        ({ sessions }) =>
          sessions.some(({ id }) => ctx.runningSessions.has(id)),
      );
      if (othersRun) pauseAtLimit(workspaceId);
    },
    async resume(workspaceId) {
      const pause = missionPause(state, workspaceId);
      return pause && !continued.has(pause) && isAtLimit(workspaceId)
        ? changeReason(pause, 'cost-limit')
        : pauses.resume(workspaceId);
    },
    handOver(workspaceId) {
      const deleted = ctx.workspace(workspaceId);
      const [oldest, second] = missionWorkspaces(state, workspaceId);
      const heir = oldest === deleted ? second : oldest;
      if (!deleted.archivedAt || !heir) return;
      const limit = costLimitOf(deleted);
      if (oldest === deleted && limit !== null) heir.costLimit = limit;
      const { spent, isPartial } = missionCost([deleted, heir]);
      heir.costUsd = spent;
      if (isPartial) heir.costIsPartial = true;
    },
    async answer(workspaceId, answer) {
      const workspaces = missionWorkspaces(state, workspaceId);
      if (!workspaces.length) return { ok: false, message: UNKNOWN_MISSION };
      const pause = missionPause(state, workspaceId);
      if (!pause || pause.by === 'you' || continued.has(pause))
        return { ok: true, value: undefined };
      if (answer === 'stop') return changeReason(pause, 'stopped-at-limit');
      continued.add(pause);
      workspaces[0].costLimit =
        answer === 'add' ? limitAfterAdding(workspaces) : null;
      return pauses.resume(workspaceId);
    },
  };
}
