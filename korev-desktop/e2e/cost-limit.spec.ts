import { expect, test } from '@playwright/test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  closeApp,
  createRepo,
  launch,
  openNewUi,
  snap,
  waitForAgentsToFinish,
} from './helpers';

test.setTimeout(120_000);

const SMALL_BUDGET = `name = "Small budget"
[lead]
agent = "claude"
[steps]
review = false
[limits]
cost = 2
`;

test('asks at the cost limit, stops, and continues with more money', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'korev-e2e-'));
  const repo = await createRepo(home);
  const teams = path.join(home, '.korev/teams');
  await mkdir(teams, { recursive: true });
  await writeFile(path.join(teams, 'small.toml'), SMALL_BUDGET);
  const { app, window } = await launch(home, repo);
  const button = (name: string) =>
    window.getByRole('button', { name, exact: true });
  const message = window.getByRole('textbox', { name: 'Message' });
  const say = async (text: string) => {
    await message.fill(text);
    await message.press('Enter');
  };
  const addMoney = button('Add $5 and continue');
  const stop = button('Stop here');
  try {
    await button('Open project').click();
    await expect(message).toBeVisible();
    await openNewUi(window);
    await window.setViewportSize({ width: 960, height: 600 });
    await button('Team: Auto').click();
    await window.getByRole('menuitemradio', { name: 'Small budget' }).click();
    await say('total-cost-2.5');
    await expect(window.getByText('I added agent-note.txt.')).toBeVisible();
    await waitForAgentsToFinish(window);
    await expect(addMoney).toBeHidden();

    await say('total-cost-3');
    await expect(addMoney).toBeVisible();
    await expect(window.getByText('Cost until now: $2.50.')).toBeVisible();
    await expect(button('Resume')).toBeHidden();
    await snap(window, '72-cost-limit-mission');
    await button('Home').click();
    await expect(stop).toBeVisible();
    await snap(window, '72-cost-limit-home');

    await stop.click();
    await expect(stop).toBeHidden();
    await window
      .getByRole('button', { name: 'add-agent-note' })
      .first()
      .click();
    await expect(
      window
        .getByRole('region', { name: 'Chat' })
        .getByText('Stopped at your cost limit'),
    ).toBeVisible();
    await snap(window, '72-cost-limit-stopped');
    await addMoney.click();
    await expect(addMoney).toBeHidden();
    await expect(window.getByText('$3.00')).toBeVisible();
    await waitForAgentsToFinish(window);
  } finally {
    await closeApp(app);
    await rm(home, { recursive: true, force: true });
  }
});
