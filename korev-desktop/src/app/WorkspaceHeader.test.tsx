import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppState, Workspace } from '../shared/model';
import { resetUiForTests } from './ui-store';
import { WorkspaceHeader } from './WorkspaceHeader';

afterEach(() => {
  cleanup();
  resetUiForTests();
});

const workspace = {
  id: 'w1',
  repoId: 'web',
  name: 'login-page',
  branch: 'login-page',
  baseBranch: 'main',
  keepAfterMerge: false,
  sessions: [],
  prs: [],
} as unknown as Workspace;

const state = {
  workspaces: [workspace],
  runtime: {},
  editors: [],
  agents: [],
  settings: {},
} as unknown as AppState;

let call: ReturnType<typeof vi.fn>;

beforeEach(() => {
  call = vi.fn(async () => null);
  window.korev = { call, on: () => () => {} } as unknown as Window['korev'];
});

describe('WorkspaceHeader keep after merge', () => {
  it('toggles keep after merge for the workspace', () => {
    render(<WorkspaceHeader state={state} workspace={workspace} />);
    const toggle = screen.getByRole('button', { name: 'Keep after merge' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(call).toHaveBeenCalledWith('setKeepAfterMerge', ['w1', true]);
  });
});

describe('WorkspaceHeader unattended', () => {
  it('turns it on from the Agent review menu', () => {
    render(<WorkspaceHeader state={state} workspace={workspace} />);
    expect(screen.queryByRole('button', { name: /Unattended/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Agent review' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Run unattended/ }));
    expect(call).toHaveBeenCalledWith('setUnattended', ['w1', true]);
  });

  it('turns it off from the pill', () => {
    const unattended = { ...workspace, unattended: true };
    render(<WorkspaceHeader state={state} workspace={unattended} />);
    fireEvent.click(screen.getByRole('button', { name: /Unattended/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Attended/ }));
    expect(call).toHaveBeenCalledWith('setUnattended', ['w1', false]);
  });

  it('switches to goal mode from the pill', () => {
    const unattended = { ...workspace, unattended: true };
    render(<WorkspaceHeader state={state} workspace={unattended} />);
    fireEvent.click(screen.getByRole('button', { name: /Unattended/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /until done/ }));
    expect(call).toHaveBeenCalledWith('setUnattended', ['w1', true, true]);
  });
});
