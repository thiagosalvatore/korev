import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AppState, DiffStats, Workspace } from '../../shared/model';
import { resetUiForTests } from '../ui-store';
import { DiffView } from './DiffView';

const NOTE = {
  path: 'note.txt',
  status: 'added',
  additions: 1,
  deletions: 0,
  patch: '',
};
const workspace = {
  id: 'ws',
  baseBranch: 'main',
  sessions: [],
  prs: [],
} as unknown as Workspace;

let changes: (typeof NOTE)[] = [];

function view(stats: DiffStats | null) {
  const state = {
    workspaces: [workspace],
    runningSessions: [],
    runtime: { ws: { stats, prs: [] } },
  } as unknown as AppState;
  return (
    <DiffView
      state={state}
      workspace={workspace}
      tab={{ kind: 'diff', file: null }}
      onSendComments={() => undefined}
    />
  );
}

beforeEach(() => {
  resetUiForTests();
  vi.stubGlobal('korev', {
    call: async (method: string) => (method === 'changes' ? changes : null),
    onEvent: () => () => undefined,
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('shows a change as soon as Korev counts it', async () => {
  changes = [];
  const { rerender } = render(view(null));
  await screen.findByText(/No changes yet/);
  changes = [NOTE];
  rerender(view({ additions: 1, deletions: 0 }));
  await screen.findByText('1 file · 0 viewed');
});
