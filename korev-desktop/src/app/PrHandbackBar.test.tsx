import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppState, Workspace } from '../shared/model';
import { PrHandbackBar } from './PrHandbackBar';

afterEach(cleanup);

const call = vi.fn(async () => null);

beforeEach(() => {
  call.mockClear();
  window.korev = { call, on: () => () => {} } as unknown as Window['korev'];
});

const workspace = {
  id: 'w1',
  sessions: [{ id: 's1' }],
  pausePrReady: false,
  prReadyHandled: ['check:Semgrep@abc'],
  prProblemsDismissed: [],
} as unknown as Workspace;

const handedBack = {
  settings: { keepPrsReady: true },
  runtime: {
    w1: {
      status: 'idle',
      unread: false,
      prs: [
        {
          number: 42,
          state: 'OPEN',
          mergeable: 'MERGEABLE',
          headRefOid: 'abc',
          baseRefName: 'main',
          unansweredThreads: [],
          checks: [{ name: 'Semgrep', required: true, state: 'failure' }],
        },
      ],
    },
  },
} as unknown as AppState;

describe('PrHandbackBar', () => {
  it('says which pull request problem is left and lets you dismiss it', () => {
    render(<PrHandbackBar state={handedBack} workspace={workspace} />);

    expect(screen.getByRole('status').textContent).toContain(
      'PR #42 · Semgrep failing',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));

    expect(call).toHaveBeenCalledWith('dismissPrProblems', ['w1']);
  });
});
