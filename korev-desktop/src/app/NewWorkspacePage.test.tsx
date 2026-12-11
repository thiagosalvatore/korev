import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppState, Repo } from '../shared/model';
import { NEW_WORKSPACE_DRAFT_KEY } from './actions';
import { saveDraft } from './chat/Composer';
import { NewWorkspacePage } from './NewWorkspacePage';
import { resetUiForTests } from './ui-store';

afterEach(() => {
  cleanup();
  resetUiForTests();
  localStorage.clear();
});

beforeEach(() => {
  window.korev = {
    call: vi.fn(async () => null),
    on: () => () => {},
  } as unknown as Window['korev'];
});

function repo(name: string): Repo {
  return {
    id: name,
    name,
    path: `/code/${name}`,
    defaultBranch: 'main',
    scripts: {} as Repo['scripts'],
  };
}

function stateWith(repos: Repo[]): AppState {
  return {
    repos,
    workspaces: [],
    askChats: [],
    agents: [],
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
}

function repoPicker() {
  return screen.getByRole('button', { name: 'Repositories' });
}

describe('NewWorkspacePage', () => {
  it('starts with no repository chosen and the repository search focused when several exist', () => {
    render(
      <NewWorkspacePage
        state={stateWith([repo('korev'), repo('posthog')])}
        repoId={null}
      />,
    );
    expect(repoPicker().textContent).toBe('Choose repositories');
    expect(document.activeElement).toBe(
      screen.getByRole('textbox', { name: 'Search repositories' }),
    );
  });

  it('preselects the only repository and focuses the message', () => {
    render(
      <NewWorkspacePage state={stateWith([repo('korev')])} repoId={null} />,
    );
    expect(repoPicker().textContent).toBe('korev');
    expect(
      screen.queryByRole('textbox', { name: 'Search repositories' }),
    ).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole('textbox', { name: 'Message' }),
    );
  });

  it('keeps the typed task when a repository is picked afterwards', async () => {
    render(
      <NewWorkspacePage
        state={stateWith([repo('korev'), repo('posthog')])}
        repoId={null}
      />,
    );
    const message = screen.getByRole('textbox', { name: 'Message' });
    fireEvent.change(message, { target: { value: 'Add a note' } });
    fireEvent.keyDown(message, { key: 'Enter' });
    fireEvent.click(screen.getByRole('checkbox', { name: 'posthog' }));
    expect(await screen.findByDisplayValue('Add a note')).toBe(
      screen.getByRole('textbox', { name: 'Message' }),
    );
  });

  it('focuses the filled message instead of the repository search when opened from a link', () => {
    saveDraft(NEW_WORKSPACE_DRAFT_KEY, 'Fix the login bug');
    render(
      <NewWorkspacePage
        state={stateWith([repo('korev'), repo('posthog')])}
        repoId={null}
        filled
      />,
    );
    expect(
      screen.queryByRole('textbox', { name: 'Search repositories' }),
    ).toBeNull();
    const message = screen.getByRole('textbox', { name: 'Message' });
    expect(message).toHaveProperty('value', 'Fix the login bug');
    expect(document.activeElement).toBe(message);
  });

  it('starts the workspace on the picked Claude account with its model', async () => {
    const base = stateWith([repo('korev')]);
    const state = {
      ...base,
      agents: [
        {
          agent: 'claude',
          version: '2.1.400',
          account: 'me@example.com',
          models: [{ id: 'opus', label: 'Opus' }],
        },
      ],
      claudeAccountModels: { team: [{ id: 'mythos', label: 'Mythos' }] },
      settings: {
        ...base.settings,
        claudeAccounts: [{ id: 'team', name: 'Team' }],
      },
    } as unknown as AppState;
    vi.mocked(window.korev.call).mockResolvedValue({ ok: false, message: '' });
    render(<NewWorkspacePage state={state} repoId={null} />);

    fireEvent.click(screen.getByRole('button', { name: 'Claude account' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Team' }));
    const message = screen.getByRole('textbox', { name: 'Message' });
    fireEvent.change(message, { target: { value: 'Add a note' } });
    fireEvent.keyDown(message, { key: 'Enter' });

    expect(screen.getByRole('button', { name: 'Model' }).textContent).toContain(
      'Mythos',
    );
    await vi.waitFor(() =>
      expect(window.korev.call).toHaveBeenCalledWith('createWorkspaces', [
        ['korev'],
        expect.objectContaining({ model: 'mythos', claudeAccount: 'team' }),
        expect.anything(),
      ]),
    );
  });

  it('starts in plan mode while several repositories are picked', () => {
    render(
      <NewWorkspacePage
        state={stateWith([repo('korev'), repo('posthog')])}
        repoId={null}
      />,
    );
    const planChip = () => screen.queryByRole('button', { name: 'Plan mode' });
    fireEvent.click(screen.getByRole('checkbox', { name: 'korev' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'posthog' }));
    expect(planChip()).not.toBeNull();

    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Message' }), {
      key: 'Tab',
      shiftKey: true,
    });
    expect(planChip()).not.toBeNull();

    fireEvent.click(screen.getByRole('checkbox', { name: 'posthog' }));
    expect(planChip()).toBeNull();
  });
});
