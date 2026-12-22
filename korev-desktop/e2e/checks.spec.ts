import { expect, test, type Page } from '@playwright/test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  appState,
  closeApp,
  createRepo,
  git,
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

function callKorev(window: Page, method: string, args: unknown[]) {
  return window.evaluate(
    ([name, values]) =>
      (
        globalThis as unknown as {
          korev: { call(method: string, args: unknown[]): Promise<unknown> };
        }
      ).korev.call(name, values),
    [method, args] as const,
  );
}

async function inEachLook(window: Page, look: (name: string) => Promise<void>) {
  for (const theme of ['dark', 'light']) {
    await callKorev(window, 'updateSettings', [{ theme }]);
    await expect(window.locator('html')).toHaveAttribute('data-theme', theme);
    for (const [width, height] of SIZES) {
      await window.setViewportSize({ width, height });
      await look(`${theme}-${width}`);
      const fits = () => document.documentElement.scrollWidth <= innerWidth;
      expect(await window.evaluate(fits)).toBe(true);
    }
  }
}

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

    const tryTest = { name: 'Try test on the main branch' };
    await checks.getByRole('button', tryTest).click();
    await expect(
      checks.getByText('This command fails on the main branch.'),
    ).toBeVisible();
    await inEachLook(window, async (look) => {
      await expect(checks.getByLabel('Command')).toHaveCount(3);
      await snap(window, `60-checks-repo-${look}`);
      await checks.getByRole('button', { name: 'Find checks' }).click();
      const add = dialog.getByRole('button', { name: 'Nothing picked' });
      await expect(add).toBeInViewport();
      await snap(window, `60-checks-find-${look}`);
      await dialog.getByRole('button', { name: 'Cancel' }).click();
    });
  } finally {
    await closeApp(app);
    await rm(home, { recursive: true, force: true });
  }
});

test('warns about a test that passes without the fix, and asks for a better one', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'korev-e2e-'));
  const repo = await createRepo(home);
  await mkdir(path.join(repo, 'tests'));
  await writeFile(path.join(repo, 'tests/readme.sh'), 'test -f README.md\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'test');
  const { app, window } = await launch(home, repo);
  try {
    await window.getByRole('button', { name: 'Open project' }).click();
    await openNewUi(window);
    const [{ id }] = (await appState(window)).repos;
    const run = 'for t in tests/*.sh; do sh "$t" || exit 1; done';
    const checks = [{ name: 'tests', run, when: 'each-task' }];
    await callKorev(window, 'saveRepoSettings', [id, { checks }, 'app']);

    const message = window.getByRole('textbox', { name: 'Message' });
    await message.fill('Fix the yen amounts, weak-test');
    await message.press('Enter');
    await window
      .getByRole('tablist', { name: 'Work' })
      .getByRole('tab', { name: 'Checks' })
      .click();
    const tab = window.getByRole('region', { name: '1. Checks' });
    await expect(
      tab.getByText('The new test also passes without the fix'),
    ).toBeVisible();
    await waitForAgentsToFinish(window);
    await inEachLook(window, async (look) => {
      const work = window.getByRole('button', { name: 'Work', exact: true });
      if (await work.isVisible()) await work.click();
      await expect(tab.getByText(/you can still merge/)).toBeVisible();
      await snap(window, `62-checks-weak-test-${look}`);
    });

    await tab.getByRole('button', { name: 'Ask for a better test' }).click();
    await expect(tab.getByText('confirmed')).toBeVisible();
    await waitForAgentsToFinish(window);
    await snap(window, '62-checks-better-test');
  } finally {
    await closeApp(app);
    await rm(home, { recursive: true, force: true });
  }
});

test('completes a task only after its agent fixed the check that failed', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'korev-e2e-'));
  const repo = await createRepo(home);
  const { app, window } = await launch(home, repo);
  try {
    await window.getByRole('button', { name: 'Open project' }).click();
    await openNewUi(window);
    const [{ id }] = (await appState(window)).repos;
    const run = 'grep fixed agent-note.txt || { cat agent-note.txt; exit 1; }';
    const checks = [{ name: 'note', run, when: 'each-task' }];
    await callKorev(window, 'saveRepoSettings', [id, { checks }, 'app']);

    const message = window.getByRole('textbox', { name: 'Message' });
    await message.fill('orchestrate-checked');
    await message.press('Enter');
    await window.getByRole('checkbox', { name: 'Include publish' }).uncheck();
    await waitForAgentsToFinish(window);
    await window.getByRole('button', { name: 'Start 1 agent' }).click();

    const tasks = window.getByRole('list', { name: 'Tasks' });
    await tasks.getByRole('button', { name: /notes/ }).click();
    await window.getByRole('tab', { name: 'Checks' }).click();
    const done = window.getByRole('region', { name: '3. Done when' });
    await expect(done.getByText(/the task is completed/)).toBeVisible();
    const ran = window.getByRole('region', { name: '1. Checks' });
    await expect(ran.getByText('passed')).toBeVisible();
    await waitForAgentsToFinish(window);
    await inEachLook(window, async (look) => {
      const work = window.getByRole('button', { name: 'Work', exact: true });
      if (await work.isVisible()) await work.click();
      await expect(done.getByText('The note is written')).toBeVisible();
      await snap(window, `65-checks-done-when-${look}`);
    });

    await window.getByRole('tab', { name: 'Agent chat' }).click();
    await expect(
      window.getByText(/Korev ran the repository check/).first(),
    ).toBeVisible();
  } finally {
    await closeApp(app);
    await rm(home, { recursive: true, force: true });
  }
});
