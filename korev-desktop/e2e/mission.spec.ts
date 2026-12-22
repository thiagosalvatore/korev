import { expect, test } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  appState,
  closeApp,
  createRepo,
  launch,
  missionRows,
  openNewUi,
  snap,
  waitForAgentsToFinish,
  waitForReview,
} from './helpers';

const DRAG_BY = 200;

test.setTimeout(120_000);

test('sends a comment on a diff, opens a file and a terminal next to the chat', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'korev-e2e-'));
  const repo = await createRepo(home);
  const { app, window } = await launch(home, repo);
  try {
    await window.getByRole('button', { name: 'Open project' }).click();
    await openNewUi(window);
    const message = window.getByRole('textbox', { name: 'Message' });
    await message.fill('Add a note');
    await message.press('Enter');
    await expect(window.getByText('I added agent-note.txt.')).toBeVisible();
    await waitForAgentsToFinish(window);
    await window.setViewportSize({ width: 1440, height: 900 });

    await window.getByTitle('Comment on this line').first().click();
    await window.getByRole('textbox', { name: 'Comment' }).fill('Say why');
    await window.getByRole('button', { name: 'Add comment' }).click();
    await snap(window, '61-mission-changes');
    await window.getByRole('button', { name: '1 comment ready' }).click();
    const chat = window.getByRole('region', { name: 'Chat' });
    await expect(chat.getByText('Review comments on the diff')).toBeVisible();
    await expect(chat.getByText('I added agent-note.txt.')).toHaveCount(2);
    await waitForAgentsToFinish(window);

    const tabs = window.getByRole('tablist', { name: 'Work' });
    await window.getByRole('button', { name: 'All files' }).click();
    await window.getByRole('button', { name: 'README.md' }).click();
    await expect(tabs.getByRole('tab', { name: 'README.md' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await tabs.getByRole('tab', { name: 'Terminal' }).click();
    await expect(window.locator('.xterm')).toBeVisible();
    await expect(message).toBeVisible();

    const chatWidth = async () => (await chat.boundingBox())?.width ?? 0;
    const widthBefore = await chatWidth();
    const handle = window.getByRole('separator', { name: 'Resize the panes' });
    await handle.hover();
    await window.mouse.down();
    const box = await handle.boundingBox();
    await window.mouse.move((box?.x ?? 0) + DRAG_BY, 400, { steps: 5 });
    await window.mouse.up();
    const isWider = async () => (await chatWidth()) - widthBefore > DRAG_BY / 2;
    await expect.poll(isWider).toBe(true);
    await window.reload();
    await expect(chat).toBeVisible();
    await expect.poll(isWider).toBe(true);
  } finally {
    await closeApp(app);
    await rm(home, { recursive: true, force: true });
  }
});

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

    await window.getByRole('button', { name: 'Home', exact: true }).click();
    const row = missionRows(window).first();
    await row.focus();
    await window.keyboard.press('Tab');
    const actions = window.getByRole('button', { name: 'Mission actions' });
    await expect(actions).toBeFocused();
    await row.hover();
    await actions.click();
    await snap(window, '63-mission-row-menu');
    await window.getByRole('menuitem', { name: 'Archive' }).click();
    await window
      .getByRole('dialog')
      .getByRole('button', { name: 'Archive', exact: true })
      .click();
    await expect(row).toBeHidden();
    await expect(
      window.getByRole('heading', { name: 'What do you want to do?' }),
    ).toBeVisible();
  } finally {
    await closeApp(app);
    await rm(home, { recursive: true, force: true });
  }
});

test('opens the chat of an agent from the tasks of a mission', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'korev-e2e-'));
  const repo = await createRepo(home);
  const { app, window } = await launch(home, repo);
  try {
    await window.getByRole('button', { name: 'Open project' }).click();
    const message = window.getByRole('textbox', { name: 'Message' });
    await message.fill('orchestrate-demo');
    await message.press('Enter');
    await expect(
      window.getByRole('main').getByText(/notes written/),
    ).toBeVisible();
    await waitForAgentsToFinish(window);
    await openNewUi(window);
    await window
      .getByRole('navigation', { name: 'Missions' })
      .getByRole('button', { name: /add-agent-note/ })
      .click();

    const tasks = window.getByRole('list', { name: 'Tasks' });
    const written = tasks.getByRole('button', { name: /notes written/ });
    await expect(written).toBeVisible();
    await expect(tasks.getByRole('listitem')).toHaveCount(2);
    await snap(window, '62-mission-tasks');

    await written.click();
    await window.getByRole('tab', { name: 'Agent chat' }).click();
    await expect(
      window.getByText('Work only in this workspace and commit on its branch.'),
    ).toBeVisible();
    await window.getByRole('button', { name: 'All tasks' }).click();
    await expect(tasks).toBeVisible();
  } finally {
    await closeApp(app);
    await rm(home, { recursive: true, force: true });
  }
});

test('shows the code behind an answer, and starts to build from it', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'korev-e2e-'));
  const repo = await createRepo(home);
  const { app, window } = await launch(home, repo);
  try {
    await window.getByRole('button', { name: 'Open project' }).click();
    await openNewUi(window);
    await window.getByRole('tab', { name: 'Ask' }).click();
    const message = window.getByRole('textbox', { name: 'Message' });
    await message.fill('name-the-readme');
    await message.press('Enter');

    await expect(
      window.getByRole('article', { name: 'README.md' }),
    ).toBeVisible();
    await waitForAgentsToFinish(window);
    await snap(window, '64-question');

    await window
      .getByRole('button', { name: 'Start building from this' })
      .click();
    await expect(
      window.getByRole('tablist', { name: 'Work' }).getByRole('tab'),
    ).not.toHaveCount(0);
    await expect
      .poll(async () => (await appState(window)).askChats.length)
      .toBe(0);
    await expect(
      window.getByRole('region', { name: 'Chat' }).getByText(/Completed in/),
    ).toHaveCount(2);
    await waitForAgentsToFinish(window);
  } finally {
    await closeApp(app);
    await rm(home, { recursive: true, force: true });
  }
});

test('starts the agents of a mission on the plan as you changed it', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'korev-e2e-'));
  const repo = await createRepo(home);
  const { app, window } = await launch(home, repo);
  try {
    await window.getByRole('button', { name: 'Open project' }).click();
    await openNewUi(window);
    const message = window.getByRole('textbox', { name: 'Message' });
    await message.fill('orchestrate-background');
    await message.press('Enter');

    const names = window.getByRole('textbox', { name: 'Task name' });
    await expect(names).toHaveCount(2);
    await names.first().fill('Write the notes');
    await window.getByRole('checkbox', { name: 'Include publish' }).uncheck();
    await expect(window.getByText(/^Completed in/)).toBeVisible();
    expect((await appState(window)).runningSessions).toHaveLength(1);
    await snap(window, '63-mission-plan');
    await window.getByRole('button', { name: 'Start 1 agent' }).click();

    const tasks = window.getByRole('list', { name: 'Tasks' });
    await expect(tasks.getByRole('listitem')).toHaveCount(1);
    await expect(tasks.getByText('Write the notes')).toBeVisible();
    await expect(window.getByText(/The user approved the plan/)).toBeVisible();
    await waitForAgentsToFinish(window);
  } finally {
    await closeApp(app);
    await rm(home, { recursive: true, force: true });
  }
});

test('pauses the agents of a mission, holds your messages, and continues', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'korev-e2e-'));
  const repo = await createRepo(home);
  const { app, window } = await launch(home, repo);
  try {
    await window.getByRole('button', { name: 'Open project' }).click();
    await openNewUi(window);
    const message = window.getByRole('textbox', { name: 'Message' });
    await message.fill('long-command');
    await message.press('Enter');
    const chat = window.getByRole('region', { name: 'Chat' });
    await expect(chat.getByText('git status --short')).toBeVisible();

    await window.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(chat.getByText('This mission is paused.')).toBeVisible();
    await waitForAgentsToFinish(window);
    await message.fill('Add a note');
    await message.press('Enter');
    await expect(
      chat.getByRole('region', { name: 'Queued messages' }),
    ).toContainText('Add a note');
    await snap(window, '65-mission-paused');

    await chat.getByRole('button', { name: 'Resume' }).click();
    await expect(chat.getByText('I added agent-note.txt.')).toBeVisible();
    await expect(chat.getByText('This mission is paused.')).toHaveCount(0);
    await waitForReview(window);
  } finally {
    await closeApp(app);
    await rm(home, { recursive: true, force: true });
  }
});
