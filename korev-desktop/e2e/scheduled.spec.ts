import { expect, test } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  appState,
  closeApp,
  createRepo,
  launch,
  openNewUi,
  stopUnattendedRuns,
} from './helpers';
import { CALL_TIMEOUT_MS, snapEverySize } from './two-repo-mission';

test.setTimeout(120_000);

test('schedules a mission, runs it now, and changes and deletes the schedule', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'korev-e2e-'));
  const repo = await createRepo(home, 'acme');
  const { app, window } = await launch(home, repo);
  try {
    await window.getByRole('button', { name: 'Open project' }).click();
    await openNewUi(window);
    await window.getByRole('button', { name: 'Scheduled' }).click();
    await snapEverySize(window, '70-scheduled-empty');

    await window.getByRole('button', { name: 'New scheduled mission' }).click();
    const dialog = window.getByRole('dialog', {
      name: /New scheduled mission|Open tickets/,
    });
    await dialog.getByRole('textbox', { name: 'Name' }).fill('Open tickets');
    await dialog
      .getByRole('textbox', { name: 'What should it do?' })
      .fill('sweep-tickets');
    await dialog.getByRole('button', { name: 'Repositories' }).click();
    await snapEverySize(window, '71-schedule-repositories');
    await dialog.getByRole('checkbox', { name: 'acme' }).check();
    await dialog.getByText('What should it do?').click();
    await dialog.getByRole('button', { name: /^Team: / }).click();
    await snapEverySize(window, '74-schedule-team');
    await dialog.getByRole('menuitemradio', { name: 'One agent' }).click();
    await dialog.getByRole('tab', { name: 'At set times' }).click();
    await snapEverySize(window, '72-schedule');
    await dialog.getByRole('button', { name: 'Schedule it' }).click();
    await expect(dialog).toBeHidden();

    const row = window.getByRole('listitem', { name: 'Open tickets' });
    await expect(row.getByText(/Every day at 09:00/)).toBeVisible();
    await row.getByRole('button', { name: 'Run now' }).click();
    await expect(row.getByText(/Started 1 mission/)).toBeVisible({
      timeout: CALL_TIMEOUT_MS,
    });
    await snapEverySize(window, '73-scheduled');
    await expect
      .poll(async () =>
        (await appState(window)).workspaces.some((ws) => ws.unattended),
      )
      .toBe(true);

    await row.getByRole('button', { name: 'Edit Open tickets' }).click();
    await dialog.getByLabel('Time 1').fill('07:30');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(row.getByText(/Every day at 07:30/)).toBeVisible();

    await stopUnattendedRuns(window);
    await row.getByRole('button', { name: 'Edit Open tickets' }).click();
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await dialog.getByRole('button', { name: 'Delete it' }).click();
    await expect(row).toBeHidden();
  } finally {
    await closeApp(app);
    await rm(home, { recursive: true, force: true });
  }
});
