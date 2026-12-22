import { expect, test, type Page } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { KorevBridge } from '../src/shared/api';
import type { Settings } from '../src/shared/model';
import {
  closeApp,
  appState,
  createRepo,
  launch,
  openNewUi,
  snap,
} from './helpers';

const PAGES = [
  'General',
  'Appearance',
  'Agents',
  'Repositories',
  'Pull requests',
  'Phone',
  'Shortcuts',
];
const SIZES = [
  [960, 600],
  [1440, 900],
];

function updateSettings(window: Page, patch: Partial<Settings>) {
  return window.evaluate(
    (change) =>
      (globalThis as unknown as { korev: KorevBridge }).korev.call(
        'updateSettings',
        [change],
      ),
    patch,
  );
}

const fitsTheWindow = (window: Page) =>
  window.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test('changes settings in the new UI, small and large, light and dark', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'korev-e2e-'));
  const repo = await createRepo(home);
  const { app, window } = await launch(home, repo);
  try {
    await window.getByRole('button', { name: 'Open project' }).click();
    await expect(
      window.getByRole('textbox', { name: 'Message' }),
    ).toBeVisible();
    await openNewUi(window);
    await window.getByRole('button', { name: 'Settings', exact: true }).click();
    const nav = window.getByRole('navigation', { name: 'Settings' });
    const title = (name: string) =>
      window.getByRole('heading', { level: 1, name, exact: true });

    for (const theme of ['dark', 'light'] as const) {
      await updateSettings(window, { theme });
      await expect(window.locator('html')).toHaveAttribute('data-theme', theme);
      for (const [width, height] of SIZES) {
        await window.setViewportSize({ width, height });
        for (const page of PAGES) {
          await nav.getByRole('button', { name: page, exact: true }).click();
          await expect(title(page)).toBeVisible();
          expect(await fitsTheWindow(window)).toBe(true);
          await snap(window, `50-settings-${page}-${theme}-${width}`);
        }
        await nav.getByRole('button', { name: 'Repositories' }).click();
        await window.getByRole('button', { name: 'acme-web' }).click();
        await expect(title('acme-web')).toBeVisible();
        await expect(window.getByLabel('Setup command')).toBeVisible();
        expect(await fitsTheWindow(window)).toBe(true);
        await snap(window, `50-settings-repo-${theme}-${width}`);
        await window.getByLabel('Clean-up command').scrollIntoViewIfNeeded();
        await snap(window, `50-settings-repo-end-${theme}-${width}`);
      }
    }

    await nav.getByRole('button', { name: 'Agents' }).click();
    await window
      .getByLabel('What agents may do')
      .selectOption({ label: 'Ask before each edit and command' });
    await expect
      .poll(async () => (await appState(window)).settings.toolApprovals)
      .toBe(true);

    await nav.getByRole('button', { name: 'Appearance' }).click();
    await window
      .getByRole('radiogroup', { name: 'Light theme' })
      .getByRole('radio', { name: 'Warm' })
      .click();
    await expect(window.locator('html')).toHaveAttribute(
      'data-palette',
      'warm',
    );

    await nav.getByRole('button', { name: 'Repositories' }).click();
    await window.getByRole('button', { name: 'acme-web' }).click();
    await window.getByLabel('Setup command').fill('echo ready');
    await window.getByRole('button', { name: 'Save on this Mac' }).click();
    await expect
      .poll(async () => (await appState(window)).repos[0].scripts.setup)
      .toBe('echo ready');

    await window.keyboard.press('Escape');
    await expect(nav).toHaveCount(0);
  } finally {
    await closeApp(app);
    await rm(home, { recursive: true, force: true });
  }
});
