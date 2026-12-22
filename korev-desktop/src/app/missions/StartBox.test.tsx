import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppState } from '../../shared/model';
import { Toaster } from '../ui/toast';
import { getUi, resetUiForTests, setUi, type MissionRoute } from '../ui-store';
import { StartBox } from './StartBox';

const ISSUE = {
  number: 415,
  title: 'Export fails',
  body: 'It times out.',
  url: 'https://github.com/acme/web/issues/415',
};

const replies: Record<string, unknown> = {
  createWorkspaces: { ok: true, value: [{ id: 'new-mission' }] },
  createAskChat: { id: 'new-question', session: { id: 'chat', model: 'opus' } },
  send: { ok: true, value: undefined },
  listIssues: [ISSUE],
  listBranches: ['main', 'release'],
};
const call = vi.fn(async (method: string, _args: unknown[]) => replies[method]);

const state = {
  repos: [
    { id: 'api', name: 'acme-api', defaultBranch: 'main' },
    { id: 'web', name: 'acme-web', defaultBranch: 'main' },
  ],
  workspaces: [{ id: 'w', repoId: 'web', createdAt: '2026-01-01' }],
  askChats: [],
  agents: [],
  unattendedQueue: [],
  dictation: { status: 'missing' },
  settings: {
    defaultAgent: 'claude',
    defaultModels: { claude: 'opus' },
    defaultEffort: { claude: 'high' },
    defaultPlanMode: false,
    loadout: [],
    snippets: [],
    claudeAccounts: [],
    claudeAccount: null,
  },
} as unknown as AppState;

beforeEach(() => {
  setUi({ newUi: true });
  window.korev = { call, on: () => () => {} } as unknown as Window['korev'];
});

afterEach(() => {
  cleanup();
  resetUiForTests();
  localStorage.clear();
  call.mockClear();
});

function show(start: Partial<Extract<MissionRoute, { kind: 'home' }>> = {}) {
  render(
    <>
      <StartBox state={state} start={{ kind: 'home', ...start }} />
      <Toaster />
    </>,
  );
}

function message() {
  return screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message' });
}

function send(text: string) {
  fireEvent.change(message(), { target: { value: text } });
  fireEvent.keyDown(message(), { key: 'Enter' });
}

function addFromMenu(item: string) {
  fireEvent.click(screen.getByRole('button', { name: 'More options' }));
  fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(item) }));
}

function argsOf(method: string) {
  return call.mock.calls.find(([name]) => name === method)?.[1];
}

describe('StartBox', () => {
  it('starts a mission in the repository you used last, and opens it', async () => {
    show();
    send('Add a CSV import');
    await waitFor(() =>
      expect(getUi().missionPage).toEqual({
        kind: 'mission',
        id: 'new-mission',
      }),
    );
    expect(argsOf('createWorkspaces')).toMatchObject([
      ['web'],
      { text: 'Add a CSV import', agent: 'claude', model: 'opus' },
      { kind: 'new' },
    ]);
  });

  it('keeps the text when you switch to Ask, and asks without a repository', async () => {
    show();
    fireEvent.change(message(), { target: { value: 'What is a mutex?' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Ask' }));
    expect(message().value).toBe('What is a mutex?');

    fireEvent.click(screen.getByRole('button', { name: 'Repositories' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /acme-web/ }));
    expect(
      screen.getByRole('button', { name: 'Repositories' }).textContent,
    ).toBe('No repository');
    fireEvent.keyDown(message(), { key: 'Enter' });

    await waitFor(() =>
      expect(getUi().missionPage).toEqual({
        kind: 'mission',
        id: 'new-question',
      }),
    );
    expect(argsOf('createAskChat')).toEqual([[]]);
    expect(argsOf('createWorkspaces')).toBeUndefined();
  });

  it('keeps the text of a mission that has no repository yet', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Repositories' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /acme-web/ }));
    send('Add a note');
    await screen.findByText('Choose a repository first');
    expect(message().value).toBe('Add a note');
    expect(argsOf('createWorkspaces')).toBeUndefined();
  });

  it('works alone for one mission only', async () => {
    show({ worksAlone: true });
    send('Clean up');
    await waitFor(() =>
      expect(argsOf('queueUnattended')).toMatchObject([
        { repoId: 'web', prompt: 'Clean up' },
      ]),
    );
    await waitFor(() => expect(screen.queryByText('Works alone')).toBeNull());
    expect(getUi().missionPage).toEqual({ kind: 'home' });
  });

  it('starts from an issue, with your own words after it', async () => {
    show();
    addFromMenu('From an issue');
    fireEvent.click(await screen.findByRole('option', { name: /#415/ }));
    send('Only on the invoices page');
    await waitFor(() => expect(argsOf('createWorkspaces')).toBeDefined());
    const [, task, source] = argsOf('createWorkspaces') as [
      unknown,
      { text: string },
      unknown,
    ];
    expect(task.text).toMatch(/issue #415[\s\S]*Only on the invoices page/);
    expect(source).toEqual({
      kind: 'issue',
      number: 415,
      title: 'Export fails',
    });
  });

  it('starts from an issue without any words of yours', async () => {
    show();
    addFromMenu('From an issue');
    fireEvent.click(await screen.findByRole('option', { name: /#415/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() =>
      expect(argsOf('createWorkspaces')?.[1]).toMatchObject({
        text: expect.stringContaining('Work on this issue.'),
      }),
    );
  });

  it('starts a new branch from another branch', async () => {
    show();
    addFromMenu('From a branch or pull request');
    const picker = screen.getByRole('dialog', { name: 'Create from' });
    fireEvent.click(within(picker).getByRole('tab', { name: 'New branch' }));
    fireEvent.click(
      await within(picker).findByRole('option', { name: 'release' }),
    );
    send('Backport the fix');
    await waitFor(() =>
      expect(argsOf('createWorkspaces')?.[2]).toEqual({
        kind: 'new',
        baseBranch: 'release',
      }),
    );
  });

  it('refuses to work alone on an existing branch, and keeps the text', async () => {
    show({ worksAlone: true });
    addFromMenu('From a branch or pull request');
    fireEvent.click(await screen.findByRole('option', { name: 'release' }));
    send('Finish it');
    await screen.findByText(/cannot start from an existing branch/);
    expect(message().value).toBe('Finish it');
    expect(argsOf('queueUnattended')).toBeUndefined();
    expect(argsOf('createWorkspaces')).toBeUndefined();
  });
});
