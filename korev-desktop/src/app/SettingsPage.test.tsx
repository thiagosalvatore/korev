import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLAUDE_MODELS, type AppState } from '../shared/model';
import { resolveRepoConfig } from '../main/repo-config';
import { defaultSettings } from '../shared/settings-registry';
import { SettingsPage } from './SettingsPage';
import { resetUiForTests } from './ui-store';
import { Toaster } from './ui/toast';

afterEach(() => {
  cleanup();
  resetUiForTests();
});

beforeEach(() => {
  window.korev = {
    call: vi.fn(async () => null),
    on: () => () => {},
  } as unknown as Window['korev'];
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => [{ lang: 'pt-BR' }, { lang: 'en-US' }, { lang: 'pt-BR' }],
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  });
});

const STATE = {
  repos: [],
  agents: [
    {
      agent: 'claude',
      version: '2.1.0',
      account: {
        method: 'claude.ai',
        email: 'ada@example.com',
        organization: null,
      },
      models: CLAUDE_MODELS,
    },
    { agent: 'codex', version: null, account: null, models: [] },
  ],
  editors: [],
  settings: defaultSettings('/home'),
} as unknown as AppState;

describe('Agents settings', () => {
  it('offers model choices for a signed-in agent', () => {
    render(<SettingsPage state={STATE} section="agents" />);

    expect(screen.getByText('Connected')).toBeTruthy();
    expect(screen.getByText('ada@example.com')).toBeTruthy();
    expect(screen.getByLabelText('Claude Code model')).toBeTruthy();
  });

  it('keeps the explain model apart from the review model', () => {
    render(<SettingsPage state={STATE} section="pull-requests" />);

    fireEvent.change(screen.getByLabelText('Explain model'), {
      target: { value: 'claude:claude-sonnet-5-5' },
    });

    expect(window.korev.call).toHaveBeenCalledWith('updateSettings', [
      {
        explainModel: {
          agent: 'claude',
          model: 'claude-sonnet-5-5',
          effort: 'high',
        },
      },
    ]);
  });

  it('runs reviews on a picked Claude account and offers its models', () => {
    const reviewModel = {
      agent: 'claude' as const,
      model: 'claude-opus-5-5',
      effort: 'high',
    };
    const withTeam = (claudeAccount?: string): AppState => ({
      ...STATE,
      claudeAccountModels: {
        team: [{ id: 'claude-mythos-1', label: 'Mythos 1' }],
      },
      settings: {
        ...STATE.settings,
        claudeAccounts: [{ id: 'team', name: 'Team' }],
        reviewModel: { ...reviewModel, claudeAccount },
      },
    });
    const { rerender } = render(
      <SettingsPage state={withTeam()} section="pull-requests" />,
    );

    fireEvent.change(screen.getByLabelText('Review model account'), {
      target: { value: 'team' },
    });
    fireEvent.change(screen.getByLabelText('Review model account'), {
      target: { value: 'login' },
    });
    rerender(<SettingsPage state={withTeam('team')} section="pull-requests" />);

    expect(window.korev.call).toHaveBeenCalledWith('updateSettings', [
      {
        reviewModel: {
          ...reviewModel,
          model: 'claude-mythos-1',
          claudeAccount: 'team',
        },
      },
    ]);
    expect(window.korev.call).toHaveBeenCalledWith('updateSettings', [
      { reviewModel: { ...reviewModel, claudeAccount: null } },
    ]);
    expect(
      within(screen.getByLabelText('Review model'))
        .getAllByRole('option')
        .map((option) => option.getAttribute('value')),
    ).toContain('claude:claude-mythos-1');
  });

  it('offers the languages of the voices on this Mac for the audio briefing', () => {
    render(<SettingsPage state={STATE} section="pull-requests" />);
    const select = screen.getByLabelText('Audio briefing language');

    fireEvent.change(select, { target: { value: 'pt-BR' } });

    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.getAttribute('value')),
    ).toEqual(['', 'en-US', 'pt-BR']);
    expect(window.korev.call).toHaveBeenCalledWith('updateSettings', [
      { briefingLanguage: 'pt-BR' },
    ]);
  });

  it('lets Ask chats follow tool approvals only while approvals are off', () => {
    const { rerender } = render(
      <SettingsPage state={STATE} section="agents" />,
    );
    const row = screen.getByText('Ask chats follow the same behavior')
      .parentElement!.parentElement!;

    fireEvent.click(within(row).getByRole('switch'));

    expect(window.korev.call).toHaveBeenCalledWith('updateSettings', [
      { askFollowsToolApprovals: true },
    ]);

    rerender(
      <SettingsPage
        state={{
          ...STATE,
          settings: { ...STATE.settings, toolApprovals: true },
        }}
        section="agents"
      />,
    );

    expect(screen.queryByText('Ask chats follow the same behavior')).toBeNull();
  });

  it('lets Codex review its own escalations only while approvals are off', () => {
    const { rerender } = render(
      <SettingsPage state={STATE} section="agents" />,
    );
    const row = screen.getByText('Codex reviews its own escalations')
      .parentElement!.parentElement!;

    fireEvent.click(within(row).getByRole('switch'));

    expect(window.korev.call).toHaveBeenCalledWith('updateSettings', [
      { codexAutoReview: false },
    ]);

    rerender(
      <SettingsPage
        state={{
          ...STATE,
          settings: { ...STATE.settings, toolApprovals: true },
        }}
        section="agents"
      />,
    );

    expect(screen.queryByText('Codex reviews its own escalations')).toBeNull();
  });

  it('offers no model choices for an agent that is not installed', () => {
    render(<SettingsPage state={STATE} section="agents" />);

    fireEvent.click(screen.getByRole('tab', { name: 'Codex' }));

    expect(screen.getByText('Not installed')).toBeTruthy();
    expect(screen.queryByLabelText('Codex model')).toBeNull();
  });
});

describe('Remote settings', () => {
  const ADDRESS = '100.101.102.103:7420';

  function remoteState(devices: string[]): AppState {
    return {
      ...STATE,
      settings: { ...STATE.settings, remoteAccess: true, remotePort: 7420 },
      remote: { address: ADDRESS, devices, loginUrl: null, error: null },
    };
  }

  function renderRemote(devices: string[]) {
    return (
      <>
        <SettingsPage state={remoteState(devices)} section="remote" />
        <Toaster />
      </>
    );
  }

  it('closes the pairing code and says which device connected', async () => {
    window.korev.call = vi.fn(async () => ({
      url: `http://${ADDRESS}`,
      token: 'secret',
    })) as Window['korev']['call'];
    const { rerender } = render(renderRemote([]));

    fireEvent.click(screen.getByRole('button', { name: 'Show code' }));
    await screen.findByRole('dialog', { name: 'Pair a device' });

    rerender(renderRemote(['iPhone']));

    expect(screen.queryByRole('dialog', { name: 'Pair a device' })).toBeNull();
    expect(screen.getByText('iPhone connected')).toBeTruthy();
  });
});

describe('Sound file setting', () => {
  function soundState(notificationSoundFile: string): AppState {
    return {
      ...STATE,
      settings: { ...STATE.settings, notificationSoundFile },
    };
  }

  it('names the chosen file and goes back to the default sound', () => {
    render(
      <SettingsPage
        state={soundState('/Users/dev/Music/ding.mp3')}
        section="general"
      />,
    );

    expect(screen.getByText(/Plays ding\.mp3\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Use default' }));

    expect(window.korev.call).toHaveBeenCalledWith('updateSettings', [
      { notificationSoundFile: '' },
    ]);
  });

  it('opens the file picker', () => {
    render(<SettingsPage state={soundState('')} section="general" />);

    expect(screen.queryByRole('button', { name: 'Use default' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Choose…' }));

    expect(window.korev.call).toHaveBeenCalledWith(
      'chooseNotificationSound',
      [],
    );
  });
});

describe('Appearance settings', () => {
  const appearanceState = (accentColor: string) =>
    ({
      ...STATE,
      settings: {
        ...STATE.settings,
        theme: 'dark',
        darkTheme: 'korev',
        lightTheme: 'korev',
        accentColor,
      },
    }) as AppState;

  afterEach(() => {
    vi.useRealTimers();
    document.documentElement.removeAttribute('style');
  });

  it('picks a dark theme preset', () => {
    render(<SettingsPage state={appearanceState('')} section="appearance" />);
    const darkThemes = screen.getByRole('radiogroup', { name: 'Dark theme' });

    expect(
      within(darkThemes)
        .getByRole('radio', { name: 'Korev' })
        .getAttribute('aria-checked'),
    ).toBe('true');
    fireEvent.click(
      within(darkThemes).getByRole('radio', { name: 'Graphite' }),
    );

    expect(window.korev.call).toHaveBeenCalledWith('updateSettings', [
      { darkTheme: 'graphite' },
    ]);
  });

  it('goes back to the theme accent', () => {
    render(
      <SettingsPage state={appearanceState('#d97757')} section="appearance" />,
    );

    fireEvent.click(screen.getByRole('radio', { name: 'Theme default' }));

    expect(window.korev.call).toHaveBeenCalledWith('updateSettings', [
      { accentColor: '' },
    ]);
  });

  it('previews a custom accent at once and saves it when the drag settles', () => {
    vi.useFakeTimers();
    render(<SettingsPage state={appearanceState('')} section="appearance" />);

    fireEvent.input(screen.getByLabelText('Custom color'), {
      target: { value: '#123456' },
    });

    expect(document.documentElement.style.getPropertyValue('--accent')).toBe(
      '#123456',
    );
    expect(window.korev.call).not.toHaveBeenCalledWith('updateSettings', [
      { accentColor: '#123456' },
    ]);
    vi.runAllTimers();
    expect(window.korev.call).toHaveBeenCalledWith('updateSettings', [
      { accentColor: '#123456' },
    ]);
  });
});

describe('Repository settings', () => {
  const REPO = {
    id: 'repo-1',
    name: 'korev',
    path: '/Users/dev/korev',
    defaultBranch: 'main',
    scripts: {
      setup: 'npm ci',
      run: [],
      archive: '',
      runMode: 'concurrent',
    },
    prompts: { general: 'Be brief.' },
  } as const;
  const repoState = () =>
    ({ ...STATE, workspaces: [], repos: [REPO] }) as unknown as AppState;

  function serveRepoConfig(sharedToml: string | null = null) {
    const view = {
      ...resolveRepoConfig(
        { ...REPO, scripts: { ...REPO.scripts, run: [] } },
        {
          sharedToml,
          localToml: null,
          conductorSharedToml: null,
          conductorLocalToml: null,
        },
        {
          archiveOnMerge: false,
          deleteBranchOnArchive: false,
          branchPrefix: '',
        },
      ),
      korevJson: false,
      commentsInSettingsFile: false,
    };
    vi.mocked(window.korev.call).mockImplementation(async (method) =>
      method === 'repoConfig' ? view : { ok: true, value: undefined },
    );
  }

  it.each([
    ['General prompt', 'Be brief. Use tabs.'],
    ['Setup script', 'npm ci && make'],
  ])(
    'keeps the unsaved %s when unchanged state arrives',
    async (label, draft) => {
      serveRepoConfig();
      const { rerender } = render(
        <SettingsPage state={repoState()} section="repo:repo-1" />,
      );
      const field = (await screen.findByLabelText(
        label,
      )) as HTMLTextAreaElement;

      fireEvent.change(field, { target: { value: draft } });
      rerender(<SettingsPage state={repoState()} section="repo:repo-1" />);

      expect(field.value).toBe(draft);
    },
  );

  it('does not let the old check command replace a list of checks', async () => {
    serveRepoConfig(
      '[[workflow.checks]]\nname = "types"\nrun = "tsc"\n[[workflow.checks]]\nname = "tests"\nrun = "npm test"\n',
    );
    render(<SettingsPage state={repoState()} section="repo:repo-1" />);
    const check = (await screen.findByLabelText(
      'Check command',
    )) as HTMLTextAreaElement;
    expect(check.value).toBe('tsc\nnpm test');
    expect(check.readOnly).toBe(true);
  });

  it('keeps a value from settings.toml read-only and saves edits to the file', async () => {
    serveRepoConfig('[scripts]\nsetup = "pnpm install"\n');
    render(
      <>
        <SettingsPage state={repoState()} section="repo:repo-1" />
        <Toaster />
      </>,
    );

    const setup = (await screen.findByLabelText(
      'Setup script',
    )) as HTMLTextAreaElement;
    expect(setup.readOnly).toBe(true);
    expect(setup.value).toBe('pnpm install');

    fireEvent.change(screen.getByLabelText('Archive script'), {
      target: { value: './archive.sh' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'More save options' }));
    fireEvent.click(await screen.findByText('Save to .korev/settings.toml'));

    expect(window.korev.call).toHaveBeenCalledWith('saveRepoSettings', [
      'repo-1',
      { archive: './archive.sh' },
      'file',
    ]);
    expect(
      await screen.findByText('Saved. Commit it to share with your team.'),
    ).toBeTruthy();
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });
});

describe('Settings search', () => {
  it('shows matching settings from every section', () => {
    render(<SettingsPage state={STATE} section="general" />);

    fireEvent.change(screen.getByLabelText('Search settings'), {
      target: { value: 'archive' },
    });

    expect(screen.getByText('Archive on merge')).toBeTruthy();
    expect(screen.getByText('Archive reviews when done')).toBeTruthy();
    expect(screen.queryByText('Keep Mac awake')).toBeNull();
  });
});
