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
import {
  CLAUDE_MODELS,
  EMPTY_SCRIPTS,
  type AppState,
  type ModelSetting,
  type Repo,
  type Settings,
} from '../../shared/model';
import { resolveRepoConfig } from '../../main/repo-config';
import { defaultSettings } from '../../shared/settings-registry';
import { openSettings } from '../actions';
import { getUi, resetUiForTests, setUi, useUi } from '../ui-store';
import { SettingsPage } from './SettingsPage';

const REPOS = [
  { id: 'web', name: 'acme-web', path: '/code/acme-web', folderId: 'work' },
  { id: 'notes', name: 'notes', path: '/code/notes', folderId: null },
];

const STATE = {
  repos: REPOS,
  folders: [{ id: 'work', name: 'Work' }],
  rootOrder: ['work', 'notes'],
  workspaces: [],
  agents: [
    {
      agent: 'claude',
      version: '2.1.0',
      account: { method: 'claude.ai', email: 'ada@example.com' },
      models: CLAUDE_MODELS,
    },
    { agent: 'codex', version: null, account: null, models: [] },
  ],
  editors: [],
  dictation: { status: 'missing' },
  settings: defaultSettings('/home'),
} as unknown as AppState;

function OpenSettings({ state }: { state: AppState }) {
  const page = useUi((ui) => ui.missionPage);
  return page.kind === 'settings' ? (
    <SettingsPage state={state} section={page.section} />
  ) : null;
}

function renderSettings(section: string, state = STATE) {
  openSettings(section);
  return render(<OpenSettings state={state} />);
}

const title = () => screen.getByRole('heading', { level: 1 }).textContent;

beforeEach(() => {
  setUi({ newUi: true });
  window.korev = {
    call: vi.fn(async () => null),
    on: () => () => {},
  } as unknown as Window['korev'];
});

afterEach(() => {
  cleanup();
  resetUiForTests();
});

function withSettings(settings: Partial<Settings>): AppState {
  return { ...STATE, settings: { ...STATE.settings, ...settings } };
}

const saved = (patch: Partial<Settings>) =>
  expect(window.korev.call).toHaveBeenCalledWith('updateSettings', [patch]);

const labels = (select: HTMLElement) =>
  within(select)
    .getAllByRole('option')
    .map((option) => option.textContent);

describe('Settings in the new UI', () => {
  it('has one menu for the sound', () => {
    renderSettings(
      'general',
      withSettings({ notificationSoundFile: '/Music/ding.mp3' }),
    );
    const sound = screen.getByLabelText('Sound') as HTMLSelectElement;

    expect(labels(sound)).toEqual([
      'Glass',
      'ding.mp3',
      'Off',
      'Choose a file…',
    ]);
    expect(sound.selectedOptions[0].textContent).toBe('ding.mp3');
    fireEvent.change(sound, { target: { value: 'off' } });
    saved({ notificationSound: false });
    fireEvent.change(sound, { target: { value: 'glass' } });
    saved({ notificationSound: true, notificationSoundFile: '' });
  });

  it('turns the sound on when you choose a file, not when you cancel', async () => {
    renderSettings('general', withSettings({ notificationSound: false }));
    const chooseFile = async (chosen: boolean) => {
      vi.mocked(window.korev.call).mockResolvedValue(chosen);
      await act(async () =>
        fireEvent.change(screen.getByLabelText('Sound'), {
          target: { value: 'choose' },
        }),
      );
    };

    await chooseFile(false);
    expect(window.korev.call).not.toHaveBeenCalledWith(
      'updateSettings',
      expect.anything(),
    );

    await chooseFile(true);
    saved({ notificationSound: true });
  });

  it('has one model for reviews and explanations', () => {
    const explainModel: ModelSetting = {
      agent: 'claude',
      model: CLAUDE_MODELS[0].id,
      effort: 'high',
    };
    renderSettings('pull-requests', withSettings({ explainModel }));
    const model = screen.getByLabelText(
      'Model for reviews and explanations',
    ) as HTMLSelectElement;

    expect(model.value).toBe(`claude:${explainModel.model}`);
    fireEvent.change(model, { target: { value: '' } });

    saved({ reviewModel: null, explainModel: null });
  });

  it('imports from Conductor where you add a repository', () => {
    vi.mocked(window.korev.call).mockResolvedValue({ repos: 1, settings: 0 });
    renderSettings('repositories');

    fireEvent.click(screen.getByRole('button', { name: 'Add repository' }));
    fireEvent.click(
      screen.getByRole('menuitem', {
        name: 'Import repositories and settings from Conductor',
      }),
    );

    expect(window.korev.call).toHaveBeenCalledWith('importFromConductor', []);
  });

  it('goes from page to page, and back to where you came from', () => {
    setUi({ missionPage: { kind: 'mission', id: 'm1' } });
    renderSettings('general');
    const sections = screen.getByRole('navigation', { name: 'Settings' });

    fireEvent.click(
      within(sections).getByRole('button', { name: 'Pull requests' }),
    );
    expect(title()).toBe('Pull requests');
    fireEvent.click(within(sections).getByRole('button', { name: 'Back' }));

    expect(getUi().missionPage).toEqual({ kind: 'mission', id: 'm1' });
  });

  it('asks what agents may do in words, and saves the same setting', () => {
    renderSettings('agents');

    fireEvent.change(screen.getByLabelText('What agents may do'), {
      target: { value: 'true' },
    });

    expect(window.korev.call).toHaveBeenCalledWith('updateSettings', [
      { toolApprovals: true },
    ]);
  });

  it('says how to get an agent that is not ready', () => {
    renderSettings('agents');
    const installed = screen.getByRole('region', { name: 'Installed' });

    expect(within(installed).getByText(/ada@example\.com/)).toBeTruthy();
    expect(within(installed).getByText(/Install the Codex CLI/)).toBeTruthy();
  });

  it('edits snippets in a dialog', () => {
    renderSettings('general');

    fireEvent.click(screen.getByRole('button', { name: 'Edit snippets' }));
    const dialog = screen.getByRole('dialog', { name: 'Snippets' });
    fireEvent.change(within(dialog).getByLabelText('Name'), {
      target: { value: 'Tests' },
    });
    fireEvent.change(within(dialog).getByLabelText('Snippet text'), {
      target: { value: 'Run the tests' },
    });
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Add snippet' }),
    );

    expect(window.korev.call).toHaveBeenCalledWith('updateSettings', [
      { snippets: [{ name: 'Tests', text: 'Run the tests' }] },
    ]);
  });

  it('lists repositories in their folders and opens one', () => {
    renderSettings('repositories');
    const folder = screen.getByRole('region', { name: 'Work' });

    fireEvent.click(within(folder).getByRole('button', { name: 'acme-web' }));

    expect(title()).toBe('acme-web');
    fireEvent.click(screen.getByRole('button', { name: 'All repositories' }));
    expect(title()).toBe('Repositories');
  });

  it.each([
    [null, 0],
    [true, 1],
  ])(
    'shows the agent review of a repository only when it has its own (%s)',
    async (agentReview, rows) => {
      const repo = {
        ...REPOS[0],
        scripts: EMPTY_SCRIPTS,
        ...(agentReview === null ? {} : { agentReview }),
      } as Repo;
      vi.mocked(window.korev.call).mockResolvedValue(
        resolveRepoConfig(
          repo,
          {
            sharedToml: null,
            localToml: null,
            conductorSharedToml: null,
            conductorLocalToml: null,
          },
          STATE.settings,
        ),
      );
      renderSettings('repo:web', { ...STATE, repos: [repo] });

      await screen.findByLabelText('Setup command');

      expect(screen.queryAllByText('Review every change')).toHaveLength(rows);
    },
  );

  it('shows the list when the repository is gone', () => {
    renderSettings('repo:removed');

    expect(title()).toBe('Repositories');
  });

  it('searches every page at once', () => {
    renderSettings('general');

    fireEvent.change(
      screen.getByRole('searchbox', { name: 'Search settings' }),
      { target: { value: 'branch prefix' } },
    );

    expect(title()).toBe('Search results');
    expect(screen.getByText('Branch prefix')).toBeTruthy();
    expect(
      screen.queryByText('Keep this Mac awake while agents work'),
    ).toBeNull();

    act(() => openSettings('repo:notes'));
    expect(title()).toBe('notes');
  });

  it('closes with Escape, but not while you type or a dialog is open', () => {
    renderSettings('general');
    const escape = (target: Element) =>
      fireEvent.keyDown(target, { key: 'Escape' });

    escape(screen.getByRole('searchbox', { name: 'Search settings' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit snippets' }));
    escape(document.body);
    expect(title()).toBe('General');
    expect(screen.queryByRole('dialog')).toBeNull();

    escape(screen.getAllByRole('switch')[0]);
    expect(getUi().missionPage.kind).toBe('home');
  });
});
