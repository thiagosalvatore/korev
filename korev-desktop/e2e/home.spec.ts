import { expect, test, type Page } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { KorevBridge } from '../src/shared/api';
import {
  appState,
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
    await app.close();
    await rm(home, { recursive: true, force: true });
  }
});
