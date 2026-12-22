import { expect, test } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  appState,
  createRepo,
  launch,
  openNewUi,
  snap,
  waitForAgentsToFinish,
} from './helpers';

test.setTimeout(120_000);

test('opens a second chat in a mission, archives it and reopens it', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'korev-e2e-'));
  const repo = await createRepo(home);
  const { app, window } = await launch(home, repo);
  try {
    await window.getByRole('button', { name: 'Open project' }).click();
    await openNewUi(window);
    const message = window.getByRole('textbox', { name: 'Message' });
    const pick = async (item: string | RegExp) => {
      await window.getByRole('button', { name: 'More', exact: true }).click();
      await window.getByRole('menuitem', { name: item }).click();
    };
    await message.fill('Add a note');
    await message.press('Enter');
    await expect(window.getByText('I added agent-note.txt.')).toBeVisible();
    const chats = window.getByRole('tablist', { name: 'Chats' });
    await expect(
      chats.getByRole('tab', { name: 'Agent review' }),
    ).toBeVisible();
    await waitForAgentsToFinish(window);

    await pick('New chat in this mission');
    await expect(chats.getByRole('tab')).toHaveCount(3);
    await snap(window, '60-mission-chats');

    await pick(/^Archive/);
    await window
      .getByRole('dialog')
      .getByRole('button', { name: 'Archive', exact: true })
      .click();
    await window.getByRole('button', { name: 'Reopen' }).click();
    await expect
      .poll(async () => (await appState(window)).workspaces[0].archivedAt)
      .toBeNull();
    await expect(chats.getByRole('tab')).toHaveCount(3);
    await expect(message).toBeVisible();
  } finally {
    await app.close();
    await rm(home, { recursive: true, force: true });
  }
});
