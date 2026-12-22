import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppState, Workspace } from '../../shared/model';
import { CommandPalette } from '../CommandPalette';
import { runCommand } from '../useCommands';
import { getUi, resetUiForTests, setUi } from '../ui-store';
import { MissionsApp } from './MissionsApp';

const call = vi.fn(async (..._args: unknown[]): Promise<unknown> => []);

function workspace(id: string, extra: Partial<Workspace> = {}): Workspace {
  return {
    id,
    repoId: 'web',
    name: id,
    label: null,
    branch: id,
    createdAt: '2026-01-01',
    groupId: null,
    archivedAt: null,
    sessions: [{ id: `${id}-chat`, title: id }],
    prs: [],
    prProblemsDismissed: [],
    ...extra,
  } as unknown as Workspace;
}

const state = {
  repos: [{ id: 'web', name: 'acme-web' }],
  workspaces: [
    workspace('dark-mode'),
    workspace('billing'),
    workspace('old', { archivedAt: '2026-01-02' }),
  ],
  workspaceFolders: [],
  askChats: [],
  runs: [],
  unattendedQueue: [],
  automations: [],
  runningSessions: [],
  waitingSessions: [],
  runtime: {
    'dark-mode': { status: 'working', prs: [] },
    billing: { status: 'waiting', prs: [] },
  },
  agents: [],
  settings: { theme: 'dark' },
} as unknown as AppState;

beforeEach(() => {
  window.korev = { call, on: () => () => {} } as unknown as Window['korev'];
});

afterEach(() => {
  cleanup();
  resetUiForTests();
  call.mockClear();
});

function search(query: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), {
    target: { value: query },
  });
}

describe('the switch', () => {
  it('shows the new UI in the command menu only for its full name', () => {
    setUi({ palette: 'all' });
    render(<CommandPalette state={state} />);
    const option = () =>
      screen.queryByRole('option', { name: 'Try the new Korev' });

    search('new korev');
    expect(option()).toBeNull();
    search('try the new korev');
    fireEvent.click(option()!);

    expect(getUi()).toMatchObject({ newUi: true, palette: false });
  });

  it('goes back to the old UI from the command menu', () => {
    setUi({ newUi: true });
    render(<MissionsApp state={state} />);
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.click(
      screen.getByRole('option', { name: 'Go back to the current Korev' }),
    );
    expect(getUi().newUi).toBe(false);
  });
});

describe('MissionsApp', () => {
  it('lists open missions by what they need and opens one', () => {
    setUi({ newUi: true });
    render(<MissionsApp state={state} />);
    const list = screen.getByRole('navigation', { name: 'Missions' });

    expect(list.textContent).toMatch(/Needs you.*billing.*Working.*dark-mode/);
    expect(list.textContent).not.toContain('old');

    fireEvent.click(screen.getByRole('button', { name: /billing/ }));
    expect(getUi().missionPage).toEqual({ kind: 'mission', id: 'billing' });
    expect(screen.getByRole('heading', { name: 'billing' })).toBeTruthy();
  });

  it.each([
    ['Home', 'Home'],
    ['Pull requests', 'Pull requests'],
    ['Scheduled', 'Scheduled'],
    ['All missions', 'All missions'],
    ['Settings', 'Settings'],
  ])('opens %s from the sidebar', (entry, title) => {
    setUi({ newUi: true, missionPage: { kind: 'mission', id: 'billing' } });
    render(<MissionsApp state={state} />);
    fireEvent.click(screen.getByRole('button', { name: entry }));
    expect(screen.getByRole('heading', { name: title })).toBeTruthy();
  });
});

describe('commands in the new UI', () => {
  it('never act on the workspace that the old UI had open', () => {
    setUi({ newUi: true, workspaceId: 'dark-mode' });
    runCommand(state, 'archive-workspace');
    runCommand(state, 'create-pr');
    runCommand(state, 'cancel-agent');
    expect(call).not.toHaveBeenCalled();
  });

  it('open the new pages', () => {
    setUi({ newUi: true });
    runCommand(state, 'toggle-board');
    expect(getUi().missionPage).toEqual({ kind: 'missions', layout: 'board' });
    runCommand(state, 'show-settings');
    expect(getUi().missionPage).toEqual({
      kind: 'settings',
      section: 'General',
    });
    runCommand(state, 'new-workspace');
    expect(getUi().missionPage).toEqual({ kind: 'home' });
  });
});
