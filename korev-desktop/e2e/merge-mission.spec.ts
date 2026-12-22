import { execFileSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { KorevBridge } from '../src/shared/api';
import { fakeGithub, type FakePr } from './fake-gh';
import {
  appState,
  createRepo,
  git,
  launch,
  openNewUi,
  snap,
  waitForAgentsToFinish,
} from './helpers';

test.setTimeout(120_000);

const CALL_TIMEOUT_MS = 20_000;

function callKorev(window: Page, method: string, ...args: unknown[]) {
  return window.evaluate(
    ([name, values]) =>
      (globalThis as unknown as { korev: KorevBridge }).korev.call(
        name,
        values,
      ),
    [method, args] as const,
  );
}

function openPr(repoPath: string, number: number, title: string): FakePr {
  const repo = path.basename(repoPath);
  const branch = `add-${repo}`;
  git(repoPath, 'branch', branch);
  return {
    number,
    url: `https://github.com/acme/${repo}/pull/${number}`,
    title,
    state: 'OPEN',
    mergeable: 'MERGEABLE',
    headRefName: branch,
    headRefOid: execFileSync('git', ['rev-parse', branch], {
      cwd: repoPath,
      encoding: 'utf8',
    }).trim(),
    baseRefName: 'main',
    createdAt: new Date(Date.now() + CALL_TIMEOUT_MS).toISOString(),
  };
}

async function snapEverySize(window: Page, name: string) {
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

test('stops when the second repository fails, survives a restart, and goes on', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'korev-e2e-'));
  const api = await createRepo(home, 'acme-api');
  const web = await createRepo(home, 'acme-web');
  const first = openPr(api, 214, 'Export endpoint');
  const second = openPr(web, 92, 'Export menu');
  const github = await fakeGithub(home, [first, second]);
  await github.change(({ refuse }) => {
    refuse[second.url] = 'Required status check "tests" is failing.';
  });

  let { app, window } = await launch(home, api, [github.bin]);
  try {
    await window.getByRole('button', { name: 'Open project' }).click();
    await expect(
      window.getByRole('heading', { name: 'New workspace' }),
    ).toBeVisible();
    await app.evaluate(({ dialog }, repoPath) => {
      dialog.showOpenDialog = (async () => ({
        canceled: false,
        filePaths: [repoPath],
      })) as typeof dialog.showOpenDialog;
    }, web);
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
    for (const { sessions } of (await appState(window)).workspaces)
      await callKorev(window, 'send', sessions[0].id, {
        text: `open-pr ${first.url} ${second.url}`,
        agent: 'claude',
        model: 'claude-sonnet-5-5',
        effort: 'high',
        planMode: false,
        fast: false,
      });
    await expect
      .poll(
        async () =>
          Object.values((await appState(window)).runtime).flatMap(
            ({ prs }) => prs,
          ).length,
        { timeout: CALL_TIMEOUT_MS },
      )
      .toBe(2);
    await waitForAgentsToFinish(window);

    await openNewUi(window);
    const mission = () =>
      window
        .getByRole('navigation', { name: 'Missions' })
        .getByRole('button')
        .first();
    await mission().click();
    await window.getByRole('button', { name: 'Merge 2' }).click();
    const dialog = window.getByRole('dialog');
    const order = dialog.getByRole('list', { name: 'Merge order' });
    await expect(order).toContainText(/#214.*#92/);
    await snapEverySize(window, '60-merge-confirm');
    await dialog.getByRole('button', { name: 'Merge 2' }).click();

    const stopped = () =>
      window.getByRole('button', { name: 'Merge stopped at 1 of 2' });
    await expect(stopped()).toBeVisible({ timeout: CALL_TIMEOUT_MS });
    await app.close();

    ({ app, window } = await launch(home, api, [github.bin]));
    await stopped().or(mission()).first().waitFor();
    if (!(await stopped().isVisible())) await mission().click();
    await stopped().click();
    const after = window.getByRole('dialog');
    await expect(after).toContainText('Required status check "tests"');
    await expect(after).toContainText(/#214.*Merged/);
    await snapEverySize(window, '61-merge-stopped');
    expect((await github.read()).calls).toHaveLength(2);

    await github.change((data) => {
      data.refuse = {};
    });
    await after.getByRole('button', { name: 'Merge the rest' }).click();
    await expect
      .poll(async () => (await github.read()).prs[second.url].state)
      .toBe('MERGED');
    await expect(
      window.getByRole('button', { name: 'Archive', exact: true }),
    ).toBeVisible();
    expect((await github.read()).calls.map((call) => call[2])).toEqual([
      '214',
      '92',
      '92',
    ]);
  } finally {
    await app.close();
    await rm(home, { recursive: true, force: true });
  }
});
