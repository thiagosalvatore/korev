import { describe, expect, it } from 'vitest';
import type { Workspace } from '../../korev-desktop/src/shared/model';
import { demoWorld } from './demoContent';
import { archivedWorkspaces } from './history';

describe('archivedWorkspaces', () => {
  it('lists only archived workspaces, newest first', () => {
    const { state } = demoWorld(Date.now());
    const [first, second, third] = state.workspaces;
    const archive = (workspace: Workspace, at: string) => ({
      ...workspace,
      archivedAt: at,
    });
    const workspaces = [
      archive(first, '2026-11-01T10:00:00.000Z'),
      { ...second, archivedAt: null },
      archive(third, '2026-11-03T10:00:00.000Z'),
    ];
    expect(
      archivedWorkspaces({ ...state, workspaces }).map((entry) => entry.id),
    ).toEqual([third.id, first.id]);
  });
});
