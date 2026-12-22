import { expect, it } from 'vitest';
import {
  costLimitOf,
  costText,
  isAtCostLimit,
  limitAfterAdding,
  missionCost,
} from './mission-cost';
import type { Workspace } from './model';
import { defaultSettings } from './settings-registry';
import { soloTeam } from './teams';

const team = soloTeam(defaultSettings('/home'));
const teamCopy = { ...team, limits: { ...team.limits, cost: 10 } };

it('adds all workspaces, and says "at least" when an agent did not report', () => {
  const textOf = (...workspaces: Parameters<typeof missionCost>[0]) =>
    costText(missionCost(workspaces));

  expect(textOf({ costUsd: 1.5 }, {}, { costUsd: 2 })).toBe('$3.50');
  expect(textOf({ costUsd: 1.5 }, { costIsPartial: true })).toBe(
    'at least $1.50',
  );
  expect(textOf({ costIsPartial: true })).toBeNull();
});

it('uses the limit of the team until you change it for the mission', () => {
  expect(costLimitOf({ teamCopy })).toBe(10);
  expect(costLimitOf({ teamCopy, costLimit: 15 })).toBe(15);
  expect(costLimitOf({ teamCopy, costLimit: null })).toBeNull();
  expect(costLimitOf({})).toBeNull();
});

it('counts the added agents, and lets a mission go on after you add money', () => {
  const lead = { teamCopy, costUsd: 4 } as Workspace;
  const worker = { costUsd: 19 } as Workspace;

  expect(isAtCostLimit([lead])).toBe(false);
  expect(isAtCostLimit([lead, worker])).toBe(true);
  const costLimit = limitAfterAdding([lead, worker]);
  expect(costLimit).toBe(28);
  expect(isAtCostLimit([{ ...lead, costLimit }, worker])).toBe(false);
});
