import { describe, expect, it } from 'vitest';
import type { AppState } from '../../korev-desktop/src/shared/model';
import { demoWorld } from './demoContent';
import { history } from './history';

const { state } = demoWorld(Date.now());

function archived(ids: string[], at: string): AppState {
  return {
    ...state,
    workspaces: state.workspaces
      .filter((workspace) => workspace.id !== 'demo-ws-pricing')
      .map((workspace) =>
        ids.includes(workspace.id)
          ? { ...workspace, archivedAt: at }
          : workspace,
      ),
  };
}

const LINKED = [
  'demo-ws-session-refresh-demo-repo-web',
  'demo-ws-session-refresh-demo-repo-api',
];

describe('history', () => {
  it('shows an archived mission with several workspaces as one entry', () => {
    expect(
      history(archived(LINKED, '2026-11-01T10:00:00.000Z')).map((entry) => ({
        title: entry.title,
        workspaces: entry.workspaces.map(({ id }) => id),
      })),
    ).toEqual([{ title: 'Session refresh', workspaces: LINKED }]);
  });

  it('shows an archived workspace of a mission that is still open', () => {
    const entries = history(archived([LINKED[1]], '2026-11-01T10:00:00.000Z'));
    expect(entries.map((entry) => entry.workspaces[0].id)).toEqual([LINKED[1]]);
  });

  it('puts the newest first, questions included', () => {
    const workspaces = archived(LINKED, '2026-11-01T10:00:00.000Z');
    const entries = history({
      ...workspaces,
      askChats: state.askChats.map((ask) => ({
        ...ask,
        archivedAt: '2026-11-03T10:00:00.000Z',
      })),
    });
    expect(entries.map((entry) => entry.title)).toEqual([
      'How are sessions refreshed?',
      'Session refresh',
    ]);
  });
});
