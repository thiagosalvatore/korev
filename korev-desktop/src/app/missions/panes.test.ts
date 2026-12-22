import { expect, it } from 'vitest';
import type { Mission } from '../../shared/missions';
import { chatInPane, missionsInPanes, withPick } from './panes';

const mission = (id: string, extra: Partial<Mission> = {}) =>
  ({
    id,
    status: 'working',
    ask: null,
    needs: [],
    runs: [],
    workspaces: [{ id, sessions: [{ id: `${id}-chat` }] }],
    ...extra,
  }) as unknown as Mission;

const ids = (missions: Mission[]) => missions.map(({ id }) => id);

it('keeps the missions you picked in their pane, and fills the others', () => {
  const all = [
    mission('a'),
    mission('b'),
    mission('waits', { status: 'waiting', workspaces: [] }),
    mission('gone', { status: 'archived' }),
    mission('c', { status: 'needs-you' }),
    mission('d'),
    mission('e'),
  ];
  expect(ids(missionsInPanes(all, []))).toEqual(['c', 'a', 'b', 'd']);
  expect(ids(missionsInPanes(all, [null, 'e', 'gone', 'a']))).toEqual([
    'c',
    'e',
    'b',
    'a',
  ]);
});

it('swaps two panes when you pick a mission that is already shown', () => {
  expect(withPick(['a', 'b', 'c'], 0, 'c')).toEqual(['c', 'b', 'a']);
  expect(withPick(['a', 'b', 'c'], 1, 'z')).toEqual(['a', 'z', 'c']);
});

it('shows the chat that waits for an answer, and else the lead', () => {
  const workspaces = ['lead', 'worker'].map((id) => ({
    id,
    sessions: [{ id: `${id}-old` }, { id: `${id}-new` }],
  })) as unknown as Mission['workspaces'];
  const team = mission('lead', { workspaces });
  const asks = mission('lead', {
    workspaces,
    needs: [
      {
        kind: 'answer',
        workspaceId: 'worker',
        sessionId: 'worker-old',
        text: '',
      },
    ],
  });
  expect(chatInPane(team)?.session.id).toBe('lead-new');
  expect(chatInPane(asks)?.session.id).toBe('worker-old');
});
