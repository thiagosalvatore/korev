import { expect, test, type Page } from '@playwright/test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { KorevBridge } from '../src/shared/api';
import {
  appState,
  closeApp,
  createRepo,
  launch,
  openNewUi,
  snap,
  waitForAgentsToFinish,
} from './helpers';

test.setTimeout(120_000);

const SIZES = [
  [960, 600],
  [1440, 900],
];
const SQUAD = `name = "Feature squad"
description = "Up to 4 agents and a review of every task."
[lead]
agent = "claude"
[[roles]]
id = "builder"
agent = "claude"
prompt = ".korev/roles/builder.md"
[[roles]]
id = "reviewer"
agent = "claude"
joins = "each-task"
can_edit = false
[[checks]]
name = "bundle size"
run = "npm run size"
when = "before-pr"
[limits]
cost = 10
`;

const setTheme = (window: Page, theme: 'dark' | 'light') =>
  window.evaluate(
    (next) =>
      (globalThis as unknown as { korev: KorevBridge }).korev.call(
        'updateSettings',
        [{ theme: next }],
      ),
    theme,
  );

const fitsTheWindow = (window: Page) =>
  window.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

async function writeKorevFile(root: string, file: string, contents: string) {
  const target = path.join(root, '.korev', file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, contents);
}

test('makes a team, starts a mission with it, and shows a wrong file', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'korev-e2e-'));
  const repo = await createRepo(home);
  await writeKorevFile(repo, 'teams/feature.toml', SQUAD);
  await writeKorevFile(repo, 'roles/builder.md', 'Build the task.');
  await writeKorevFile(repo, 'teams/release.toml', 'name = "A"\nreviewr = 1\n');
  const { app, window } = await launch(home, repo);
  const press = (name: string) =>
    window.getByRole('button', { name, exact: true }).click();
  const heading = (name: string) =>
    window.getByRole('heading', { level: 1, name, exact: true });
  const openSettingsPage = async (name: string) => {
    await window
      .getByRole('navigation', { name: 'Settings' })
      .getByRole('button', { name })
      .click();
    await expect(heading(name)).toBeVisible();
  };
  const teamName = window.getByRole('textbox', { name: 'Team name' });
  try {
    await press('Open project');
    await expect(
      window.getByRole('textbox', { name: 'Message' }),
    ).toBeVisible();
    await openNewUi(window);
    await press('Settings');
    await openSettingsPage('Teams');

    for (const theme of ['dark', 'light'] as const) {
      await setTheme(window, theme);
      await expect(window.locator('html')).toHaveAttribute('data-theme', theme);
      for (const [width, height] of SIZES) {
        await window.setViewportSize({ width, height });
        const look = async (name: string) => {
          expect(await fitsTheWindow(window)).toBe(true);
          await snap(window, `70-teams-${name}-${theme}-${width}`);
        };
        await look('list');
        await press('Auto');
        await expect(heading('Auto')).toBeVisible();
        await look('auto');
        await press('All teams');
        await press('Feature squad');
        await expect(teamName).toHaveValue('Feature squad');
        await press('Prompt and effort of builder');
        await look('team');
        await window
          .getByText('Limits', { exact: true })
          .scrollIntoViewIfNeeded();
        await look('team-end');
        await press('All teams');
        await press('release');
        await expect(window.getByRole('alert')).toContainText('on line 2');
        await look('wrong');
        await press('All teams');
        await openSettingsPage('General');
        await press('Team: Auto');
        await expect(
          window.getByRole('menuitem', { name: 'Edit teams' }),
        ).toBeInViewport({ ratio: 1 });
        await look('default');
        await openSettingsPage('Teams');
      }
    }

    await press('New team');
    await teamName.fill('Docs crew');
    await window
      .getByRole('button', { name: 'Prompt and effort of the lead' })
      .click();
    await window
      .getByRole('textbox', { name: 'Prompt of lead' })
      .fill('Write short sentences.');
    await snap(window, '70-teams-new');
    await press('Save');
    await expect(
      window.getByText('~/.korev/teams/docs-crew.toml'),
    ).toBeVisible();
    expect(
      await readFile(path.join(home, '.korev/teams/docs-crew.toml'), 'utf8'),
    ).toContain('Write short sentences.');

    await press('Back');
    await press('Team: Auto');
    await snap(window, '70-teams-menu');
    await window.getByRole('menuitemradio', { name: 'Docs crew' }).click();
    const message = window.getByRole('textbox', { name: 'Message' });
    await message.fill('Add a note');
    await message.press('Enter');
    await expect(window.getByText('I added agent-note.txt.')).toBeVisible();
    await waitForAgentsToFinish(window);
    const [mission] = (await appState(window)).workspaces;
    expect(mission.teamCopy).toMatchObject({
      name: 'Docs crew',
      lead: { prompt: 'Write short sentences.' },
    });
  } finally {
    await closeApp(app);
    await rm(home, { recursive: true, force: true });
  }
});
