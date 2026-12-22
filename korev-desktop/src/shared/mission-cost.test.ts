import { expect, it } from 'vitest';
import { costText, missionCost } from './mission-cost';

it('adds all workspaces, and says "at least" when an agent did not report', () => {
  const textOf = (...workspaces: Parameters<typeof missionCost>[0]) =>
    costText(missionCost(workspaces));

  expect(textOf({ costUsd: 1.5 }, {}, { costUsd: 2 })).toBe('$3.50');
  expect(textOf({ costUsd: 1.5 }, { costIsPartial: true })).toBe(
    'at least $1.50',
  );
  expect(textOf({ costIsPartial: true })).toBeNull();
});
