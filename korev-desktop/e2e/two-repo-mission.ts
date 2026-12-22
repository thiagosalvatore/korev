import { expect, type ElectronApplication, type Page } from '@playwright/test';
import type { KorevBridge } from '../src/shared/api';
import { appState, snap } from './helpers';

export const CALL_TIMEOUT_MS = 20_000;

export function callKorev(window: Page, method: string, ...args: unknown[]) {
  return window.evaluate(
    ([name, values]) =>
      (globalThis as unknown as { korev: KorevBridge }).korev.call(
        name,
        values,
      ),
    [method, args] as const,
  );
}

export async function snapEverySize(window: Page, name: string) {
  for (const theme of ['dark', 'light']) {
    await callKorev(window, 'updateSettings', { theme });
    await expect(window.locator('html')).toHaveAttribute('data-theme', theme);
    for (const [width, height] of [
      [960, 600],
      [1440, 900],
    ]) {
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

export async function startMissionInTwoRepos(
  app: ElectronApplication,
  window: Page,
  secondRepo: string,
) {
  await window.getByRole('button', { name: 'Open project' }).click();
  await expect(
    window.getByRole('heading', { name: 'New workspace' }),
  ).toBeVisible();
  await app.evaluate(({ dialog }, repoPath) => {
    dialog.showOpenDialog = (async () => ({
      canceled: false,
      filePaths: [repoPath],
    })) as typeof dialog.showOpenDialog;
  }, secondRepo);
  await callKorev(window, 'addRepo');
  const { repos } = await appState(window);
  await callKorev(
    window,
    'createWorkspaces',
    repos.map(({ id }) => id),
    null,
  );
  const idle = async () =>
    Object.values((await appState(window)).runtime).filter(
      ({ status }) => status === 'idle',
    ).length;
  await expect.poll(idle, { timeout: CALL_TIMEOUT_MS }).toBe(2);
}
