import { expect, test } from '@playwright/test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  appState,
  closeApp,
  createRepo,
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

test('reviews a mission by file and by step, and sends comments to the right agent', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'korev-e2e-'));
  const api = await createRepo(home, 'acme-api');
  const web = await createRepo(home, 'acme-web');
  const { app, window } = await launch(home, api);
  try {
    await startMissionInTwoRepos(app, window, web);
    const [lead, member] = (await appState(window)).workspaces;
    await writeFile(
      path.join(lead.path, 'README.md'),
      '# acme\n\n## Install\n\nRun `npm install`.\n',
    );
    await writeFile(path.join(member.path, 'menu.md'), 'The export menu.\n');
    for (const { id } of [lead, member]) await callKorev(window, 'changes', id);

    await openNewUi(window);
    await window
      .getByRole('navigation', { name: 'Missions' })
      .getByRole('button')
      .first()
      .click();
    await window
      .locator('header')
      .getByRole('button', { name: 'Review', exact: true })
      .click();

    const files = window.getByRole('complementary', { name: 'Changed files' });
    await expect(files.getByRole('button', { name: 'README.md' })).toBeVisible({
      timeout: CALL_TIMEOUT_MS,
    });
    await files.getByRole('button', { name: 'menu.md' }).click();
    const diff = window.getByRole('region', { name: 'menu.md' });
    await expect(diff).toContainText('The export menu.');
    await diff.getByRole('button', { name: '1', exact: true }).click();
    await diff.getByRole('textbox').fill('Say where the menu is');
    await diff.getByRole('button', { name: 'Add comment' }).click();
    await snapEverySize(window, '62-review-by-file');
    await files.getByRole('button', { name: 'Send 1 comment to' }).click();
    await expect
      .poll(async () =>
        JSON.stringify(
          await callKorev(window, 'transcript', member.sessions[0].id),
        ),
      )
      .toContain('Say where the menu is');
    await expect
      .poll(async () =>
        JSON.stringify(await callKorev(window, 'changes', member.id)),
      )
      .toContain('agent-note.txt');
    await waitForAgentsToFinish(window);

    await window.getByRole('tab', { name: 'By step' }).click();
    await window.getByRole('button', { name: 'Explain this change' }).click();
    const steps = window.getByRole('complementary', { name: 'Steps' });
    await expect(steps).toBeVisible({ timeout: CALL_TIMEOUT_MS });
    await expect(window.getByText('2 files are in no step')).toBeVisible();
    await expect(window.getByText('This change moved on')).toHaveCount(0);
    await snapEverySize(window, '63-review-overview');

    await steps.getByRole('button', { name: /Add the install steps/ }).click();
    await expect(
      window.getByRole('region', { name: 'README.md' }),
    ).toContainText('npm install');
    await snapEverySize(window, '64-review-step');
    await window.getByRole('button', { name: /^I understand/ }).click();
    await expect(steps).toContainText('1 of');
  } finally {
    await closeApp(app);
    await rm(home, { recursive: true, force: true });
  }
});
