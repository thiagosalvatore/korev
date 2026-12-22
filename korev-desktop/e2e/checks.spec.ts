import { expect, test } from '@playwright/test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { KorevBridge } from '../src/shared/api';
import { appState, createRepo, launch, openNewUi, snap } from './helpers';

const SIZES = [
  [960, 600],
  [1440, 900],
];
const PACKAGE = {
  scripts: {
    typecheck: 'tsc --noEmit',
    test: 'vitest run',
    e2e: 'playwright test',
    'format:check': 'oxfmt --check',
    deploy: 'vercel --prod',
  },
};
const WORKFLOW = `jobs:
  test:
    steps:
      - run: npm ci
      - run: npm run typecheck
      - run: npm test && npm run e2e
`;

test('finds the checks of a repository, small and large, light and dark', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'korev-e2e-'));
  const repo = await createRepo(home);
  await writeFile(path.join(repo, 'package.json'), JSON.stringify(PACKAGE));
  await mkdir(path.join(repo, '.github/workflows'), { recursive: true });
  await writeFile(path.join(repo, '.github/workflows/ci.yml'), WORKFLOW);
  const { app, window } = await launch(home, repo);
  const savedChecks = async () => (await appState(window)).repos[0].checks;
  try {
    await window.getByRole('button', { name: 'Open project' }).click();
    await expect(
      window.getByRole('textbox', { name: 'Message' }),
    ).toBeVisible();
    await openNewUi(window);
    await window.getByRole('button', { name: 'Settings', exact: true }).click();
    await window
      .getByRole('navigation', { name: 'Settings' })
      .getByRole('button', { name: 'Repositories' })
      .click();
    await window.getByRole('button', { name: 'acme-web' }).click();

    const checks = window.getByRole('region', { name: 'Checks' });
    const dialog = window.getByRole('dialog');
    await expect(checks.getByText('No checks.')).toBeVisible();
    await checks.getByRole('button', { name: 'Find checks' }).click();
    await expect(dialog.getByText('It ran nothing.')).toBeVisible();
    await expect(dialog.getByText('npm run deploy')).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    expect(await savedChecks()).toBeUndefined();

    await checks.getByRole('button', { name: 'Find checks' }).click();
    await dialog.getByRole('button', { name: 'Add 3 checks' }).click();
    await expect.poll(savedChecks).toEqual([
      { name: 'typecheck', run: 'npm run typecheck', when: 'each-task' },
      { name: 'test', run: 'npm test', when: 'each-task' },
      { name: 'e2e', run: 'npm run e2e', when: 'before-pr' },
    ]);

    for (const theme of ['dark', 'light'] as const) {
      await window.evaluate(
        (picked) =>
          (globalThis as unknown as { korev: KorevBridge }).korev.call(
            'updateSettings',
            [{ theme: picked }],
          ),
        theme,
      );
      await expect(window.locator('html')).toHaveAttribute('data-theme', theme);
      for (const [width, height] of SIZES) {
        await window.setViewportSize({ width, height });
        await expect(checks.getByLabel('Command')).toHaveCount(3);
        await snap(window, `60-checks-repo-${theme}-${width}`);
        await checks.getByRole('button', { name: 'Find checks' }).click();
        const add = dialog.getByRole('button', { name: 'Nothing picked' });
        await expect(add).toBeInViewport();
        await snap(window, `60-checks-find-${theme}-${width}`);
        await dialog.getByRole('button', { name: 'Cancel' }).click();
        expect(
          await window.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
      }
    }
  } finally {
    await app.close();
    await rm(home, { recursive: true, force: true });
  }
});
