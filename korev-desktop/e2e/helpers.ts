import {
  _electron as electron,
  expect,
  type ElectronApplication,
  type Locator,
  type Page,
} from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { KorevBridge } from '../src/shared/api';
import type { AppState } from '../src/shared/model';

const APP_ENTRY = '.vite/build/main.cjs';
const FAKE_AGENT_BIN = path.resolve('test-support/bin');
const KOREV_CLI = path.resolve('cli/korev');
const SCREENSHOT_DIR = process.env.KOREV_SCREENSHOT_DIR;

export function git(cwd: string, ...args: string[]) {
  execFileSync('git', args, { cwd });
}

export async function createRepo(
  home: string,
  name = 'acme-web',
): Promise<string> {
  const repo = path.join(home, name);
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  git(repo, 'config', 'user.email', 'dev@example.com');
  git(repo, 'config', 'user.name', 'Dev Person');
  git(repo, 'config', 'commit.gpgsign', 'false');
  await writeFile(path.join(repo, 'README.md'), '# acme\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'init');
  return repo;
}

export async function snap(window: Page, name: string) {
  if (!SCREENSHOT_DIR) return;
  await window.evaluate(() =>
    Promise.race([
      Promise.allSettled(
        document.getAnimations().map((animation) => animation.finished),
      ),
      new Promise((resolve) => setTimeout(resolve, 400)),
    ]).then(() => undefined),
  );
  await window.screenshot({ path: path.join(SCREENSHOT_DIR, `${name}.png`) });
}

export async function runningAgents(window: Page): Promise<number> {
  const state = (await window.evaluate(() =>
    (globalThis as unknown as { korev: KorevBridge }).korev.call(
      'getState',
      [],
    ),
  )) as AppState;
  return state.runningSessions.length;
}

export async function waitForAgentsToFinish(window: Page) {
  await expect.poll(() => runningAgents(window)).toBe(0);
}

export async function waitForReview(window: Page) {
  await expect
    .poll(async () => {
      const [workspace] = (await appState(window)).workspaces;
      return workspace.workflow?.reason?.code;
    })
    .toBe('clean');
  await waitForAgentsToFinish(window);
}

export async function stopUnattendedRuns(window: Page) {
  const { unattendedQueue } = await appState(window);
  for (const task of unattendedQueue) {
    await window.evaluate(
      (taskId) =>
        (globalThis as unknown as { korev: KorevBridge }).korev.call(
          'removeQueuedTask',
          [taskId],
        ),
      task.id,
    );
  }
  await expect
    .poll(async () =>
      (await appState(window)).workspaces.filter(
        ({ unattended, workflow }) =>
          unattended && (workflow?.stage !== 'idle' || !workflow.reason),
      ),
    )
    .toEqual([]);
  await waitForAgentsToFinish(window);
}

type SpeechRecorder = { spokenSentences: string[] };

export async function recordSpeech(window: Page) {
  await window.evaluate(() => {
    const recorder = globalThis as unknown as SpeechRecorder;
    recorder.spokenSentences = [];
    Object.defineProperty(globalThis, 'speechSynthesis', {
      configurable: true,
      value: {
        speak: (utterance: SpeechSynthesisUtterance) =>
          recorder.spokenSentences.push(utterance.text),
        cancel: () => undefined,
        getVoices: () => [],
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      },
    });
  });
}

export function spokenSentences(window: Page): Promise<string[]> {
  return window.evaluate(
    () => (globalThis as unknown as SpeechRecorder).spokenSentences,
  );
}

export async function pickRepositories(window: Page, names: string[]) {
  const first = window.getByRole('checkbox', { name: names[0] });
  if (!(await first.isVisible()))
    await window.getByRole('button', { name: 'Repositories' }).click();
  for (const name of names)
    await window.getByRole('checkbox', { name }).check();
}

async function shellRcWithPath(home: string, bins: string[]) {
  const rc = path.join(home, '.shrc');
  await writeFile(rc, `export PATH=${bins.join(':')}:$PATH\n`);
  return rc;
}

export async function launchApp(home: string, extraBins: string[] = []) {
  const rc = await shellRcWithPath(home, [...extraBins, FAKE_AGENT_BIN]);
  return electron.launch({
    args: [
      APP_ENTRY,
      '--use-mock-keychain',
      `--user-data-dir=${path.join(home, 'user-data')}`,
    ],
    env: {
      ...process.env,
      HOME: home,
      SHELL: '/bin/sh',
      PATH: `${FAKE_AGENT_BIN}:${process.env.PATH}`,
      ENV: rc,
    },
  });
}

export function runKorevCli(
  home: string,
  argv: string[],
  env: NodeJS.ProcessEnv = {},
) {
  const {
    KOREV_AGENT_URL: _url,
    KOREV_SESSION_ID: _id,
    ...shellEnv
  } = process.env;
  return spawnSync(KOREV_CLI, argv, {
    encoding: 'utf8',
    env: {
      ...shellEnv,
      KOREV_CLI_URL_FILE: path.join(home, 'user-data', 'cli-url'),
      ...env,
    },
  });
}

async function keepFocusAway(app: ElectronApplication) {
  await app.evaluate(({ BrowserWindow }) => {
    for (const shown of BrowserWindow.getAllWindows()) {
      shown.setFocusable(false);
      shown.setIgnoreMouseEvents(true);
      shown.blur();
    }
  });
}

export async function launch(
  home: string,
  repo: string,
  extraBins: string[] = [],
) {
  const app = await launchApp(home, extraBins);
  await app.evaluate(({ dialog }, repoPath) => {
    dialog.showOpenDialog = (async () => ({
      canceled: false,
      filePaths: [repoPath],
    })) as typeof dialog.showOpenDialog;
  }, repo);
  const window = await app.firstWindow();
  if (!process.env.CI) await keepFocusAway(app);
  await window.setViewportSize({ width: 1440, height: 900 });
  return { app, window };
}

export async function appState(window: Page): Promise<AppState> {
  return (await window.evaluate(() =>
    (globalThis as unknown as { korev: KorevBridge }).korev.call(
      'getState',
      [],
    ),
  )) as AppState;
}

export async function openNewUi(window: Page) {
  await window
    .getByRole('navigation', { name: 'Workspaces' })
    .getByRole('button', { name: 'Search' })
    .click();
  const search = window.getByRole('textbox', { name: 'Search', exact: true });
  await search.fill('Try the new Korev');
  await search.press('Enter');
}

export function missionRows(window: Page): Locator {
  return window
    .getByRole('navigation', { name: 'Missions' })
    .getByRole('button')
    .and(window.locator(':not([aria-label="Mission actions"])'));
}

// Quitting keeps Korev alive in the background while an agent works.
export async function closeApp(app: ElectronApplication) {
  const closed = app.waitForEvent('close');
  await app
    .evaluate(({ app: electronApp }) => electronApp.exit())
    .catch(() => undefined);
  await closed;
}
