import { expect, test, type Locator, type Page } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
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
  stopUnattendedRuns,
  waitForAgentsToFinish,
} from './helpers';

const SIZES = [
  [960, 600],
  [1440, 900],
] as const;

test.setTimeout(120_000);

function callKorev(window: Page, method: string, ...args: unknown[]) {
  return window.evaluate(
    ([name, values]) =>
      (globalThis as unknown as { korev: KorevBridge }).korev.call(
        name as Parameters<KorevBridge['call']>[0],
        values as never,
      ),
    [method, args] as const,
  );
}

async function stopAgents(window: Page) {
  const { runningSessions } = await appState(window);
  for (const sessionId of runningSessions)
    await callKorev(window, 'stop', sessionId);
  await waitForAgentsToFinish(window);
}

async function snapEverySize(window: Page, name: string) {
  for (const theme of ['dark', 'light']) {
    await callKorev(window, 'updateSettings', { theme });
    await expect(window.locator('html')).toHaveAttribute('data-theme', theme);
    for (const [width, height] of SIZES) {
      await window.setViewportSize({ width, height });
      expect(
        await window.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await snap(window, `${name}-${theme}-${width}`);
    }
  }
}

test('starts, asks and queues work from Home', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'korev-e2e-'));
  const repo = await createRepo(home);
  const { app, window } = await launch(home, repo);
  try {
    await window.getByRole('button', { name: 'Open project' }).click();
    await openNewUi(window);
    const message = window.getByRole('textbox', { name: 'Message' });
    const missions = window.getByRole('navigation', { name: 'Missions' });
    const goHome = () =>
      window.getByRole('button', { name: 'Home', exact: true }).click();

    await expect(message).toHaveValue('');
    await snapEverySize(window, '50-home-empty');
    await message.fill('Add a note');
    await message.press('Enter');
    await expect(missions.getByRole('button')).toHaveCount(1);
    await expect
      .poll(async () => (await appState(window)).workspaces.length)
      .toBe(1);
    await waitForAgentsToFinish(window);

    await goHome();
    await message.fill('Where is the README?');
    await window.getByRole('tab', { name: 'Ask' }).click();
    await expect(message).toHaveValue('Where is the README?');
    await message.press('Enter');
    await expect(missions.getByRole('button')).toHaveCount(2);
    await waitForAgentsToFinish(window);

    await goHome();
    await window.getByRole('button', { name: 'More options' }).click();
    await snap(window, '51-home-menu');
    await window
      .getByRole('menuitem', { name: 'Work without asking me' })
      .click();
    await window.getByRole('button', { name: 'More options' }).click();
    await window.getByRole('menuitem', { name: /From a branch/ }).click();
    await snap(window, '52-home-sources');
    await window.keyboard.press('Escape');
    await message.fill('Tidy the docs');
    await snapEverySize(window, '53-home-alone');
    await message.press('Enter');
    await expect(window.getByText('Works alone')).toBeHidden();
    await expect
      .poll(async () =>
        (await appState(window)).workspaces.some((ws) => ws.unattended),
      )
      .toBe(true);
    await stopUnattendedRuns(window);
  } finally {
    await closeApp(app);
    await rm(home, { recursive: true, force: true });
  }
});

test('answers from Home, and shows what runs and what is new', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'korev-e2e-'));
  const repo = await createRepo(home);
  const { app, window } = await launch(home, repo);
  try {
    await window.getByRole('button', { name: 'Open project' }).click();
    await openNewUi(window);
    const message = window.getByRole('textbox', { name: 'Message' });
    const missions = window.getByRole('navigation', { name: 'Missions' });
    const needsYou = window.getByRole('region', { name: 'Needs you' });
    const requests = [
      ['Build', 'ask-two-questions'],
      ['Build', 'make-plan'],
      ['Ask', 'needs-approval'],
    ];
    for (const [index, [mode, prompt]] of requests.entries()) {
      await window.getByRole('tab', { name: mode }).click();
      await message.fill(prompt);
      await message.press('Enter');
      await expect(missions.getByRole('button')).toHaveCount(index + 1);
      await window.getByRole('button', { name: 'Home', exact: true }).click();
      await expect(needsYou.getByRole('article')).toHaveCount(index + 1);
    }
    await expect(message).toBeFocused();
    await snapEverySize(window, '54-home-needs-you');

    await needsYou.getByRole('button', { name: 'Postgres' }).click();
    await needsYou.getByRole('button', { name: 'Unit' }).click();
    await needsYou.getByRole('button', { name: 'Send answer' }).click();
    await needsYou.getByRole('button', { name: 'Approve plan' }).click();
    await needsYou.getByRole('button', { name: 'Allow' }).click();
    await waitForAgentsToFinish(window);
    await expect(needsYou.getByRole('article')).toHaveCount(2);
    await snapEverySize(window, '55-home-finished');

    await expect(missions.getByText('Your questions')).toBeVisible();
    await missions.getByRole('button', { name: /New answer/ }).click();
    await expect(
      missions.getByRole('button', { name: /Answered/ }),
    ).toBeVisible();
  } finally {
    await closeApp(app);
    await rm(home, { recursive: true, force: true });
  }
});

test('shows every mission on a board and in a list', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'korev-e2e-'));
  const repo = await createRepo(home);
  const { app, window } = await launch(home, repo);
  try {
    await window.getByRole('button', { name: 'Open project' }).click();
    await openNewUi(window);
    const message = window.getByRole('textbox', { name: 'Message' });
    const missions = window.getByRole('navigation', { name: 'Missions' });
    const requests = [
      ['Build', 'Add a note'],
      ['Build', 'ask-two-questions'],
      ['Ask', 'Where is the README?'],
      ['Build', 'Add another note'],
    ];
    for (const [index, [mode, prompt]] of requests.entries()) {
      await window.getByRole('tab', { name: mode }).click();
      await message.fill(prompt);
      await message.press('Enter');
      await expect(missions.getByRole('button')).toHaveCount(index + 1);
      await window.getByRole('button', { name: 'Home', exact: true }).click();
    }
    await expect
      .poll(async () => (await appState(window)).runningSessions.length)
      .toBe(1);
    const [first] = (await appState(window)).workspaces;
    await callKorev(window, 'archiveWorkspace', first.id);

    await window.getByRole('button', { name: 'All missions' }).click();
    const cards = (column: string) =>
      window.getByRole('region', { name: column }).getByRole('article');
    await expect(cards('Needs you')).toHaveCount(2);
    await expect(cards('Done')).toHaveCount(2);
    await expect(
      cards('Needs you').filter({ hasText: 'Which database?' }),
    ).toHaveCount(1);
    await snapEverySize(window, '56-missions-board');

    await window.getByRole('tab', { name: 'List' }).click();
    await expect(
      window.getByRole('table', { name: 'History' }).getByRole('row'),
    ).toHaveCount(2);
    await snapEverySize(window, '57-missions-list');
    await window.getByRole('searchbox').fill('readme');
    await expect(
      window.getByRole('table', { name: 'Open missions' }).getByRole('row'),
    ).toHaveCount(2);
    await expect(window.getByText('1 open mission')).toBeVisible();

    await window.getByRole('tab', { name: 'Side by side' }).click();
    const panes = window.getByRole('main').getByRole('region');
    await expect(panes).toHaveCount(3);
    await expect(missions.getByText('Finished')).toBeHidden();
    await snapEverySize(window, '58-missions-side-by-side');
    const [left, right] = [panes.nth(0), panes.nth(1)];
    const pick = (pane: Locator) =>
      pane.getByRole('combobox', { name: 'Mission in this pane' });
    const [leftId, rightId] = await Promise.all(
      [left, right].map((pane) => pick(pane).inputValue()),
    );
    await right.getByRole('textbox', { name: 'Message' }).fill('Half a reply');
    await pick(left).selectOption(rightId);
    await expect(pick(right)).toHaveValue(leftId);
    await expect(left.getByRole('textbox', { name: 'Message' })).toHaveValue(
      'Half a reply',
    );
    await left.getByRole('textbox', { name: 'Message' }).fill('');

    await window.getByRole('tab', { name: 'List' }).click();
    await window.getByRole('searchbox').fill('');
    await window.getByRole('tab', { name: 'Board' }).click();
    const card = await cards('Done').first().boundingBox();
    await window.mouse.click(card!.x + 12, card!.y + card!.height - 6);
    await expect(window.getByRole('tab', { name: 'Board' })).toBeHidden();
  } finally {
    await stopAgents(window);
    await app.close();
    await rm(home, { recursive: true, force: true });
  }
});

test('moves a mission to a folder, and finds chats, pages and links in Home', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'korev-e2e-'));
  const repo = await createRepo(home);
  const { app, window } = await launch(home, repo);
  try {
    await window.getByRole('button', { name: 'Open project' }).click();
    await openNewUi(window);
    const message = window.getByRole('textbox', { name: 'Message' });
    const missions = window.getByRole('navigation', { name: 'Missions' });
    const [{ id: repoId }] = (await appState(window)).repos;
    for (let index = 0; index < 7; index += 1)
      await callKorev(window, 'createWorkspaces', [repoId], null);
    await window.getByRole('tab', { name: 'Ask' }).click();
    await message.fill('Where is the README?');
    await message.press('Enter');
    await waitForAgentsToFinish(window);
    await expect(missions.getByRole('button')).toHaveCount(7);
    await missions.getByRole('button', { name: 'Show 2 more' }).click();
    await expect(missions.getByRole('button')).toHaveCount(9);
    await missions.getByRole('button', { name: 'Show fewer' }).click();

    await window.getByRole('button', { name: 'Move to a folder' }).click();
    await window.getByRole('menuitem', { name: 'New folder…' }).click();
    await window.getByRole('textbox', { name: 'Name' }).fill('Launch');
    await window.getByRole('button', { name: 'Create' }).click();
    await window.getByRole('button', { name: 'Folder: Launch' }).click();
    await expect(
      window.getByRole('menuitem', { name: 'Delete this folder' }),
    ).toBeVisible();
    await snapEverySize(window, '59-mission-folder');
    await window.keyboard.press('Escape');
    await window.getByRole('button', { name: 'All missions' }).click();
    await window.getByRole('tab', { name: 'List' }).click();
    await window
      .getByRole('combobox', { name: 'Folder' })
      .selectOption('Launch');
    await expect(window.getByText('1 open mission')).toBeVisible();

    await window.getByRole('button', { name: 'Search' }).click();
    const search = window.getByRole('textbox', { name: 'Search' });
    await snapEverySize(window, '60-command-menu');
    await search.fill('readme');
    await window
      .getByRole('option', { name: /README/ })
      .last()
      .click();
    await expect(
      window.getByRole('heading', { name: 'Finding the README' }),
    ).toBeVisible();

    await window.getByRole('button', { name: 'Home', exact: true }).click();
    await message.fill('My own words');
    await app.evaluate(
      ({ app: electronApp }, link) =>
        electronApp.emit('open-url', { preventDefault: () => {} }, link),
      `korev://new-workspace?repo=acme-web&prompt=${encodeURIComponent('Fix the login bug')}`,
    );
    await expect(message).toHaveValue('My own words\n\nFix the login bug');
    await expect(message).toBeFocused();
  } finally {
    await closeApp(app);
    await rm(home, { recursive: true, force: true });
  }
});
