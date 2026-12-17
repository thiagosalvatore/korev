import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppState, UnattendedTask } from '../shared/model';
import { QueuePage } from './QueuePage';

const call = vi.fn(async () => undefined);

function task(id: string, prompt: string, goal = false): UnattendedTask {
  return { id, repoId: 'repo', prompt, goal, source: 'cli' };
}

const state = {
  repos: [{ id: 'repo', name: 'acme' }],
  workspaces: [
    {
      id: 'ws',
      repoId: 'repo',
      name: 'billing-tests',
      label: null,
      archivedAt: null,
      unattended: true,
      sessions: [],
      prs: [],
    },
  ],
  runtime: { ws: { status: 'running', prs: [] } },
  unattendedQueue: [
    task('a', 'Remove dead flags\nThey live in checkout.', true),
    task('b', 'Add loading states'),
  ],
  settings: { maxUnattended: 3 },
} as unknown as AppState;

beforeEach(() => {
  window.korev = { call, on: () => () => {} } as unknown as Window['korev'];
});

afterEach(() => {
  cleanup();
  call.mockClear();
});

describe('QueuePage', () => {
  it('lists running workspaces and waiting tasks, and reorders and removes tasks', () => {
    render(<QueuePage state={state} />);

    expect(screen.getByText('Running · 1 of 3')).toBeTruthy();
    expect(screen.getByText('billing-tests')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Move up' })[1]);
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Remove from the queue' })[0],
    );

    expect(call).toHaveBeenCalledWith('moveQueuedTask', ['b', 0]);
    expect(call).toHaveBeenCalledWith('removeQueuedTask', ['a']);
  });
});
