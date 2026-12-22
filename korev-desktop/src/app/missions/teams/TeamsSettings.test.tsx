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
import { CLAUDE_MODELS, type AppState } from '../../../shared/model';
import { defaultSettings } from '../../../shared/settings-registry';
import {
  autoTeam,
  soloTeam,
  type Team,
  type TeamEntry,
} from '../../../shared/teams';
import { openSettings } from '../../actions';
import { TEAMS_PAGE } from '../../settings/pages';
import { Toaster } from '../../ui/toast';
import { resetUiForTests, setUi, useUi } from '../../ui-store';
import { openTeam, resetTeamsForTests } from './team-store';
import { TeamsSettings } from './TeamsSettings';

const settings = defaultSettings('/home');
const PROMPT_FILE = '.korev/roles/builder.md';

type EntryPatch = Omit<Partial<TeamEntry>, 'team'> & {
  team?: Partial<Team> | null;
};

function entry(patch: EntryPatch) {
  const team =
    patch.team === null
      ? null
      : { ...autoTeam(settings), name: 'Squad', ...patch.team };
  return {
    id: 'personal:squad.toml',
    source: 'personal',
    repoId: null,
    file: '/home/.korev/teams/squad.toml',
    name: team?.name ?? 'broken',
    problem: null,
    text: 'name = "Squad"',
    prompts: {},
    ...patch,
    team,
  } as TeamEntry;
}

const AUTO = entry({
  id: 'auto',
  source: 'built-in',
  file: null,
  team: autoTeam(settings),
});
const SOLO = entry({
  id: 'one-agent',
  source: 'built-in',
  file: null,
  team: soloTeam(settings),
});
const MINE = entry({});
const NIGHT = entry({
  id: 'personal:night.toml',
  file: '/home/.korev/teams/night.toml',
  team: { name: 'Night shift', description: 'Small, safe changes.' },
});
const THEIRS = entry({
  id: 'repo:web:squad.toml',
  source: 'repo',
  repoId: 'web',
  file: '/code/acme-web/.korev/teams/squad.toml',
  team: {
    roles: [
      {
        id: 'builder',
        agent: 'claude',
        model: '',
        effort: '',
        prompt: PROMPT_FILE,
        joins: 'when-needed',
        canEdit: true,
      },
    ],
  },
  prompts: { [PROMPT_FILE]: 'Build it.' },
});
const BROKEN = entry({
  id: 'repo:web:broken.toml',
  source: 'repo',
  repoId: 'web',
  file: '/code/acme-web/.korev/teams/broken.toml',
  team: null,
  text: 'name = "A"\nreviewr = "codex"',
  problem: { message: 'reviewr is not a known key', line: 2 },
});

const state = {
  repos: [
    { id: 'web', name: 'acme-web' },
    { id: 'api', name: 'acme-api' },
  ],
  agents: [
    {
      agent: 'claude',
      version: '2.1.0',
      account: { method: 'claude.ai' },
      models: CLAUDE_MODELS,
    },
  ],
  settings,
} as unknown as AppState;

let teams: TeamEntry[];
const call = vi.fn(async (method: string, args: unknown[]) => {
  if (method === 'teams') return teams;
  if (method === 'teamSyncRepos') return { ok: true, value: ['me/dotfiles'] };
  if (method === 'saveTeam')
    return {
      ok: true,
      value: (args[0] as { id: string | null }).id ?? 'personal:new-team.toml',
    };
  return { ok: true, value: undefined };
});
const callsTo = (method: string) =>
  call.mock.calls.filter(([name]) => name === method).map(([, args]) => args);

function Page({ shown }: { shown: AppState }) {
  const page = useUi((ui) => ui.missionPage);
  const section = page.kind === 'settings' ? page.section : '';
  return (
    <Toaster>
      <TeamsSettings state={shown} section={section} />
    </Toaster>
  );
}

async function show(open: () => void, shown = state) {
  open();
  render(<Page shown={shown} />);
  await screen.findByRole('heading', { level: 1 }).catch(() => null);
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));
const attempts = (count: number) => ({
  steps: { ...autoTeam(settings).steps, attempts: count },
});
const saveBar = () => screen.queryByRole('region', { name: 'Unsaved changes' });

beforeEach(() => {
  teams = [AUTO, SOLO, MINE, NIGHT, THEIRS, BROKEN];
  setUi({ newUi: true });
  window.korev = { call, on: () => () => {} } as unknown as Window['korev'];
});

afterEach(() => {
  cleanup();
  resetUiForTests();
  resetTeamsForTests();
  localStorage.clear();
  call.mockClear();
});

describe('the list of teams', () => {
  it('groups the teams by who sees them, and says what is wrong', async () => {
    await show(() => openSettings(TEAMS_PAGE));
    const group = (name: string) =>
      within(screen.getByRole('region', { name })).queryAllByRole('article');

    expect(group('Built into Korev').map((card) => card.textContent)).toEqual([
      expect.stringContaining('AutoDefault'),
      expect.stringContaining('One agent'),
    ]);
    expect(group('Shared in acme-web')[1].textContent).toContain(
      'Line 2: reviewr is not a known key',
    );
    expect(group('Shared in acme-api')).toEqual([]);
    const [mine] = group('Yours');
    expect(mine.textContent).toContain(
      'acme-web has a team with this name, so Korev uses that one in acme-web.',
    );

    fireEvent.click(within(mine).getByRole('button', { name: 'Rename mine' }));

    await waitFor(() => expect(callsTo('saveTeam')).toHaveLength(1));
    expect(callsTo('saveTeam')[0][0]).toMatchObject({
      id: MINE.id,
      team: { name: 'Squad (mine)' },
      seen: { text: MINE.text },
    });
  });

  it('starts a new team that must have a name and complete checks', async () => {
    await show(() => openSettings(TEAMS_PAGE));
    press('New team');
    press('Add a check only for this team');

    expect(saveBar()?.textContent).toContain(
      'Check 1 needs a name and a command',
    );
    expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty(
      'disabled',
      true,
    );
    type('Name of check 1', 'size');
    type('Command of check 1', 'npm run size');
    type('Team name', 'Docs crew');
    press('Save');

    await waitFor(() => expect(callsTo('saveTeam')).toHaveLength(1));
    expect(callsTo('saveTeam')[0][0]).toMatchObject({
      id: null,
      team: {
        name: 'Docs crew',
        checks: [{ name: 'size', run: 'npm run size', when: 'each-task' }],
      },
    });
  });
});

describe('syncing with GitHub', () => {
  const teamSync = {
    repo: 'me/korev-teams',
    versions: {},
    conflicts: [{ file: 'night.toml', mine: 'a', github: 'b' }],
    syncedAt: new Date().toISOString(),
    problem: null,
  };

  it('starts with the private repository you pick', async () => {
    await show(() => openSettings(TEAMS_PAGE));
    press('Sync with GitHub');
    fireEvent.click(await screen.findByRole('radio', { name: 'me/dotfiles' }));
    press('Start syncing');

    await waitFor(() =>
      expect(callsTo('startTeamSync')).toEqual([['me/dotfiles']]),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('asks which version to keep when both sides changed', async () => {
    await show(() => openSettings(TEAMS_PAGE), { ...state, teamSync });
    expect(screen.getByRole('alert').textContent).toContain(
      'night.toml changed on this Mac and on GitHub.',
    );
    press('Use the one from GitHub');
    expect(callsTo('chooseSyncedTeam')).toEqual([['night.toml', 'github']]);
  });
});

describe('one team', () => {
  it('renames only the saved team, and keeps your other changes', async () => {
    await show(() => openTeam(MINE.id));
    type('Attempts before it asks you', '5');
    press('All teams');
    press('Rename mine');

    await waitFor(() => expect(callsTo('saveTeam')).toHaveLength(1));
    expect(callsTo('saveTeam')[0][0]).toMatchObject({
      team: { name: 'Squad (mine)', ...attempts(MINE.team!.steps.attempts) },
    });
    expect(screen.getByText('not saved')).toBeTruthy();
  });

  it('keeps your changes when you look at another team, until you save them', async () => {
    await show(() => openTeam(NIGHT.id));
    fireEvent.click(screen.getByRole('switch', { name: 'Review' }));
    type('Attempts before it asks you', '5');
    expect(saveBar()?.textContent).toContain('2 unsaved changes');

    press('All teams');
    expect(screen.getByText('not saved')).toBeTruthy();
    press('Night shift');
    press('Save');

    await waitFor(() => expect(saveBar()).toBeNull());
    expect(callsTo('saveTeam')[0][0]).toMatchObject({
      id: NIGHT.id,
      team: { steps: { review: false, attempts: 5 } },
    });
  });

  it('forgets the changes when you discard them or put them back', async () => {
    await show(() => openTeam(NIGHT.id));
    const review = screen.getByRole('switch', { name: 'Review' });

    fireEvent.click(review);
    fireEvent.click(review);
    expect(saveBar()).toBeNull();

    fireEvent.click(review);
    press('Discard');
    expect(saveBar()).toBeNull();
    expect(review).toHaveProperty('checked', true);
  });

  it('keeps what you type while it saves', async () => {
    await show(() => openTeam(NIGHT.id));
    type('Attempts before it asks you', '5');
    call.mockImplementationOnce(async () => {
      type('What this team is for', 'Typed during the save');
      teams = [
        entry({
          ...NIGHT,
          text: 'saved',
          team: { ...NIGHT.team, ...attempts(5) },
        }),
      ];
      return { ok: true, value: NIGHT.id };
    });
    press('Save');

    await waitFor(() =>
      expect(saveBar()?.textContent).toContain('1 unsaved change'),
    );
    press('Save');
    await waitFor(() => expect(callsTo('saveTeam')).toHaveLength(2));
    expect(callsTo('saveTeam')[1][0]).toMatchObject({
      team: { description: 'Typed during the save', ...attempts(5) },
      seen: { text: 'saved' },
    });
  });

  it('saves your changes as a new team when the file is gone', async () => {
    await show(() => openTeam(THEIRS.id));
    type('Attempts before it asks you', '5');
    teams = [AUTO, SOLO];
    fireEvent.focus(window);
    await screen.findByText('Not saved yet');
    press('All teams');
    press('Squad');
    press('Save');

    await waitFor(() => expect(callsTo('saveTeam')).toHaveLength(1));
    expect(callsTo('saveTeam')[0][0]).toMatchObject({
      id: null,
      seen: null,
      copiedFrom: THEIRS.id,
      team: { roles: [{ prompt: 'Build it.' }] },
    });
  });

  it('stops adding agents when the last role goes, and asks again with a new one', async () => {
    await show(() => openTeam(THEIRS.id));
    press('Remove builder');
    press('Save');
    await waitFor(() => expect(callsTo('saveTeam')).toHaveLength(1));
    expect(callsTo('saveTeam')[0][0]).toMatchObject({
      team: { roles: [], addAgents: 'never' },
    });

    press('Prompt and effort of builder');
    press('Remove builder');
    expect(screen.queryByRole('textbox', { name: /^Prompt of/ })).toBeNull();
    press('Add a role');
    expect(screen.getByLabelText('Before the lead adds agents')).toHaveProperty(
      'value',
      'ask',
    );
  });

  it.each([
    ['name = "A" # the night team', true],
    ['name = "Fix #12"\nprompt = """\n# Rules\n"""', false],
  ])('warns only about real comments in %j', async (text, warns) => {
    teams = [entry({ ...NIGHT, text })];
    await show(() => openTeam(NIGHT.id));
    type('Attempts before it asks you', '5');
    expect(saveBar()?.textContent?.includes('removes the comments')).toBe(
      warns,
    );
  });

  it('edits the file of a prompt, and puts its text in a copy', async () => {
    await show(() => openTeam(THEIRS.id));
    press('Prompt and effort of builder');
    expect(screen.getByLabelText('Prompt of builder')).toHaveProperty(
      'value',
      'Build it.',
    );
    type('Prompt of builder', 'Build it with tests.');
    press('Copy to personal');
    press('Save');

    await waitFor(() => expect(callsTo('saveTeam')).toHaveLength(1));
    expect(callsTo('saveTeam')[0][0]).toMatchObject({
      id: null,
      prompts: {},
      copiedFrom: THEIRS.id,
      team: {
        name: 'Squad (copy)',
        roles: [{ prompt: 'Build it with tests.' }],
      },
    });
  });

  it('shows the line of the error in a wrong file', async () => {
    await show(() => openTeam(BROKEN.id));
    expect(screen.getByRole('alert').textContent).toContain('on line 2');
    expect(screen.getByRole('region', { name: 'File' }).textContent).toContain(
      'reviewr = "codex"',
    );
    expect(screen.queryByRole('button', { name: 'Make default' })).toBeNull();
  });
});

describe('Auto', () => {
  it('saves each choice at once', async () => {
    await show(() => openTeam('auto'));
    fireEvent.click(screen.getByRole('switch', { name: 'Cost limit' }));
    type('Before it adds agents', 'freely');
    type('Reviewer', 'claude:claude-opus-5-5');

    expect(callsTo('updateSettings').map(([patch]) => patch)).toEqual([
      { autoTeam: { ...settings.autoTeam, cost: 10 } },
      { autoTeam: { ...settings.autoTeam, addAgents: 'freely' } },
      {
        reviewModel: expect.objectContaining({ model: 'claude-opus-5-5' }),
        explainModel: expect.objectContaining({ model: 'claude-opus-5-5' }),
      },
    ]);
    act(() => openSettings(TEAMS_PAGE));
  });
});
