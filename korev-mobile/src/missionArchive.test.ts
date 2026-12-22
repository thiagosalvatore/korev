import { describe, expect, it } from 'vitest';
import { missions } from '../../korev-desktop/src/shared/missions';
import type { AppState } from '../../korev-desktop/src/shared/model';
import { demoWorld } from './demoContent';
import { archiveOrder, archiveWarning } from './missionArchive';

const { state } = demoWorld(Date.now());

function missionIn(current: AppState, title: string) {
  return missions(current).find((mission) => mission.title === title)!;
}

describe('archiveOrder', () => {
  it('archives the lead before a worker that is older than it', () => {
    const older = {
      ...state,
      workspaces: state.workspaces.map((workspace) =>
        workspace.id === 'demo-ws-webhooks'
          ? { ...workspace, createdAt: '2020-01-01T00:00:00.000Z' }
          : workspace,
      ),
    };
    const order = archiveOrder(missionIn(older, 'Webhook retries'));
    expect(order.map(({ id }) => id)).toEqual([
      'demo-ws-payments',
      'demo-ws-webhooks',
      'demo-ws-checkout',
    ]);
  });
});

describe('archiveWarning', () => {
  it('says that agents stop, also when the mission waits for an answer', () => {
    const lead = state.workspaces.find(({ id }) => id === 'demo-ws-payments')!;
    const running = { ...state, runningSessions: [lead.sessions[0].id] };
    const warning = (current: AppState) =>
      archiveWarning(current, missionIn(current, 'Reliable payments'));
    expect(missionIn(running, 'Reliable payments').status).toBe('needs-you');
    expect(warning(running)).toMatch('Running agents stop.');
    expect(warning(state)).not.toMatch('Running agents stop.');
  });

  it('asks nothing before it archives merged work or an answered question', () => {
    for (const title of ['Onboarding copy', 'How are sessions refreshed?'])
      expect(archiveWarning(state, missionIn(state, title))).toBeNull();
  });
});
