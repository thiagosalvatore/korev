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
