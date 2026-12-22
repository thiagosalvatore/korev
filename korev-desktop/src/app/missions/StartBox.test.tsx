import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppState } from '../../shared/model';
import { defaultSettings } from '../../shared/settings-registry';
import { autoTeam } from '../../shared/teams';
import { Toaster } from '../ui/toast';
import {
  getUi,
  resetUiForTests,
  setUi,
  useUi,
  type MissionRoute,
} from '../ui-store';
import { HomePage } from './HomePage';
import { resetTeamsForTests } from './teams/team-store';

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
    ...defaultSettings('/home'),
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

function Home() {
  const page = useUi((ui) => ui.missionPage);
  return (
    <>
      {page.kind === 'home' ? (
        <HomePage state={state} missions={[]} start={page} />
      ) : null}
      <Toaster />
    </>
  );
}

function open(start: Partial<Extract<MissionRoute, { kind: 'home' }>>) {
  setUi({ missionPage: { kind: 'home', ...start } });
}

function show(start: Partial<Extract<MissionRoute, { kind: 'home' }>> = {}) {
  open(start);
  render(<Home />);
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
      'default',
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

  describe('with teams', () => {
    const auto = autoTeam(defaultSettings('/home'));
    const team = (
      id: string,
      name: string,
      model: string,
      repoId: string | null = null,
    ) => ({
      id,
      name,
      repoId,
      source: repoId ? 'repo' : id === 'auto' ? 'built-in' : 'personal',
      team: {
        ...auto,
        name,
        lead: { agent: 'claude', model, effort: '' },
      },
      problem: null,
    });

    beforeEach(() => {
      replies.teams = [
        team('auto', 'Auto', 'opus'),
        team('personal:night.toml', 'Night shift', 'haiku'),
        team('repo:web:squad.toml', 'Squad', 'sonnet', 'web'),
      ];
    });
    afterEach(() => {
      delete replies.teams;
      resetTeamsForTests();
    });

    const started = async () => {
      send('Add a CSV import');
      await waitFor(() => expect(argsOf('createWorkspaces')).toBeTruthy());
      return argsOf('createWorkspaces');
    };
    const pick = async (from: string, to: string) => {
      fireEvent.click(
        await screen.findByRole('button', { name: `Team: ${from}` }),
      );
      fireEvent.click(screen.getByRole('menuitemradio', { name: to }));
    };

    it('starts with the team you pick, and shows the model of its lead', async () => {
      show();
      await pick('Auto', 'Night shift');

      expect(await started()).toMatchObject([
        ['web'],
        { model: 'haiku', effort: 'high' },
        { kind: 'new' },
        'personal:night.toml',
      ]);
    });

    it('shows the new model when the file of the team changes', async () => {
      show();
      await pick('Auto', 'Night shift');
      replies.teams = [team('personal:night.toml', 'Night shift', 'sonnet')];
      fireEvent.focus(window);

      await waitFor(async () =>
        expect(
          call.mock.calls.filter(([name]) => name === 'teams').length,
        ).toBeGreaterThan(1),
      );
      expect(await started()).toMatchObject([
        ['web'],
        { model: 'sonnet' },
        {},
        'personal:night.toml',
      ]);
    });

    it('asks a question with the model of your chats', async () => {
      show();
      await pick('Auto', 'Night shift');
      fireEvent.click(screen.getByRole('tab', { name: 'Ask' }));
      send('Why?');

      await waitFor(() =>
        expect(argsOf('send')?.[1]).toMatchObject({ model: 'opus' }),
      );
    });

    it('offers the team of a repository only there', async () => {
      show();
      await pick('Auto', 'Squad');
      fireEvent.click(screen.getByRole('button', { name: 'Repositories' }));
      fireEvent.click(screen.getByRole('checkbox', { name: /acme-web/ }));
      fireEvent.click(screen.getByRole('checkbox', { name: /acme-api/ }));

      expect(screen.getByRole('button', { name: 'Team: Auto' })).toBeTruthy();
      expect(await started()).toMatchObject([
        ['api'],
        { model: 'opus' },
        { kind: 'new' },
        'default',
      ]);
    });
  });

  it('works alone for one mission only', async () => {
    show({ worksAlone: true });
    send('Clean up');
    await waitFor(() =>
      expect(argsOf('queueUnattended')).toMatchObject([
        { repoId: 'web', prompt: 'Clean up', team: 'default' },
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

  it('keeps your choices when Home opens again, and takes new ones it is given', () => {
    show();
    addFromMenu('Work without asking me');
    act(() => open({}));
    expect(screen.getByText('Works alone')).toBeTruthy();

    act(() => open({ repoIds: ['api'] }));
    expect(screen.queryByText('Works alone')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Repositories' }).textContent,
    ).toBe('acme-api');
    expect(getUi().missionPage).toEqual({ kind: 'home' });
  });

  it('ignores a repository that is gone', async () => {
    show({ repoIds: ['removed'] });
    send('Add a note');
    await waitFor(() => expect(message().value).toBe('Add a note'));
    expect(argsOf('createWorkspaces')).toBeUndefined();
  });

  it('keeps "No repository" when you confirm it with Enter', () => {
    show({ mode: 'ask' });
    fireEvent.click(screen.getByRole('button', { name: 'Repositories' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /acme-web/ }));
    fireEvent.keyDown(
      screen.getByRole('textbox', { name: 'Search repositories' }),
      { key: 'Enter' },
    );
    expect(
      screen.getByRole('button', { name: 'Repositories' }).textContent,
    ).toBe('No repository');
  });

  it('gives the text back when Korev cannot start the work', async () => {
    show();
    call.mockImplementationOnce(async () => {
      throw new Error('The disk is full');
    });
    send('Add a note');
    await screen.findByText('Could not send: The disk is full');
    await waitFor(() => expect(message().value).toBe('Add a note'));
  });
});
