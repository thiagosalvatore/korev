import { describe, expect, it } from 'vitest';
import {
  missions,
  type Mission,
} from '../../korev-desktop/src/shared/missions';
import type { PauseReason } from '../../korev-desktop/src/shared/model';
import { demoWorld } from './demoContent';
import {
  isHeld,
  needsElsewhere,
  taskDetails,
  withoutTask,
} from './missionTasks';

const { state } = demoWorld(Date.now());

function missionWith(workspaceId: string, current = state): Mission {
  return missions(current).find(({ workspaces }) =>
    workspaces.some(({ id }) => id === workspaceId),
  )!;
}

describe('taskDetails', () => {
  it('names the tasks that come first, and what the agent reported', () => {
    const mission = missionWith('demo-ws-payments');
    const [checkout, , docs] = mission.tasks;
    expect(taskDetails(state, mission, docs)).toMatchObject({
      after:
        'After Fix the flaky checkout test, Retry failed webhooks with backoff',
      need: undefined,
      summary: undefined,
    });
    expect(taskDetails(state, mission, checkout).summary).toMatch(
      /^The test clicked Pay/,
    );
  });
});

describe('withoutTask', () => {
  it('leaves the lead, because it has no task of its own', () => {
    const mission = missionWith('demo-ws-payments');
    expect(withoutTask(mission).map(({ id }) => id)).toEqual([
      'demo-ws-payments',
    ]);
  });
});

describe('needsElsewhere', () => {
  it('is true for the other workspaces of a mission, not for the one that needs you', () => {
    const { workspaces } = missions(state).find(
      ({ title }) => title === 'Session refresh',
    )!;
    const [waiting, other] = workspaces.map(({ id }) => id);
    const mission = missionWith(waiting, {
      ...state,
      runtime: {
        ...state.runtime,
        [waiting]: { ...state.runtime[waiting], status: 'waiting' },
      },
    });
    expect(needsElsewhere(mission, waiting)).toBe(false);
    expect(needsElsewhere(mission, other)).toBe(true);
  });
});

describe('isHeld', () => {
  it('lets finished work merge after you stopped at the cost limit', () => {
    const paused = (by: PauseReason, status: Mission['status']) =>
      isHeld({
        ...missionWith('demo-ws-search'),
        status,
        pause: { by, at: '', stopped: [], waiting: [] },
      });
    expect(paused('you', 'needs-you')).toBe(true);
    expect(paused('cost-limit', 'needs-you')).toBe(true);
    expect(paused('stopped-at-limit', 'paused')).toBe(true);
    expect(paused('stopped-at-limit', 'ready-to-merge')).toBe(false);
  });
});
