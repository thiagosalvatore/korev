import { expect, it } from 'vitest';
import { missionCost } from '../shared/mission-cost';
import type { Workspace } from '../shared/model';
import type { Context } from './context';
import { createCostLimits } from './cost-limit';

it('keeps the limit and the cost of a mission when its first workspace is deleted', () => {
  const workspace = (id: string, extra: Partial<Workspace>) =>
    ({
      id,
      groupId: 'mission',
      createdAt: id,
      archivedAt: null,
      ...extra,
    }) as Workspace;
  const lead = workspace('1', { archivedAt: 'x', costLimit: 10, costUsd: 8 });
  const worker = workspace('2', { costUsd: 3 });
  const ctx = {
    store: { state: { workspaces: [lead, worker], runs: [] } },
    workspace: () => lead,
  } as unknown as Context;
  const pauses = {} as Parameters<typeof createCostLimits>[1];

  createCostLimits(ctx, pauses).handOver(lead.id);

  expect(worker.costLimit).toBe(10);
  expect(missionCost([worker]).spent).toBe(11);
});
