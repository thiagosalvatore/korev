import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fakeGithub, type FakePr } from './fake-gh';
import {
  appState,
  closeApp,
  createRepo,
  git,
  launch,
  openNewUi,
  waitForAgentsToFinish,
} from './helpers';
import {
  CALL_TIMEOUT_MS,
  callKorev,
  snapEverySize,
  startMissionInTwoRepos,
} from './two-repo-mission';

test.setTimeout(120_000);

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
    await startMissionInTwoRepos(app, window, web);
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
    await closeApp(app);
    await rm(home, { recursive: true, force: true });
  }
});
