import type { Workspace } from './model';

export interface MissionCost {
  spent: number;
  isPartial: boolean;
}

export function missionCost(
  workspaces: Pick<Workspace, 'costUsd' | 'costIsPartial'>[],
): MissionCost {
  return {
    spent: workspaces.reduce((sum, { costUsd = 0 }) => sum + costUsd, 0),
    isPartial: workspaces.some(({ costIsPartial }) => costIsPartial),
  };
}

export function costText({ spent, isPartial }: MissionCost): string | null {
  if (!spent) return null;
  const dollars = `$${spent.toFixed(2)}`;
  return isPartial ? `at least ${dollars}` : dollars;
}

export const COST_LIMIT_STEP = 5;

export type CostLimitAnswer = 'add' | 'no-limit' | 'stop';

type LimitedWorkspace = Pick<
  Workspace,
  'costLimit' | 'teamCopy' | 'costUsd' | 'costIsPartial'
>;

export function costLimitOf({
  costLimit,
  teamCopy,
}: Pick<Workspace, 'costLimit' | 'teamCopy'>): number | null {
  return costLimit === undefined ? (teamCopy?.limits.cost ?? null) : costLimit;
}

export function isAtCostLimit([oldest, ...others]: LimitedWorkspace[]) {
  const limit = oldest ? costLimitOf(oldest) : null;
  return limit !== null && missionCost([oldest, ...others]).spent >= limit;
}

export function limitAfterAdding(workspaces: LimitedWorkspace[]): number {
  const limit = costLimitOf(workspaces[0]) ?? 0;
  return Math.max(limit, missionCost(workspaces).spent) + COST_LIMIT_STEP;
}

export function limitText(limit: number): string {
  return `$${Number.isInteger(limit) ? limit : limit.toFixed(2)}`;
}
