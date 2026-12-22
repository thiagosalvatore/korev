import { expect, test } from '@playwright/test';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fakeGithub } from './fake-gh';
import {
  createRepo,
  launch,
  openNewUi,
  snap,
  closeApp,
  waitForAgentsToFinish,
} from './helpers';

const AGENT_TIMEOUT_MS = 30_000;
const PR_OF_THE_FAKE_AGENT = 'https://github.com/acme/web/pull/9';
const DRAFT_PR_REQUEST = '*"gh pr create --draft"*)';
const ANY_PR_REQUEST = '*"open a PR against"*)';

const OPEN_PR = `#!${process.execPath}
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const [file, message] = process.argv.slice(2);
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const lock = file + '.lock';
for (;;) {
  try { fs.mkdirSync(lock); break; } catch { execFileSync('sleep', ['0.05']); }
}
const github = JSON.parse(fs.readFileSync(file, 'utf8'));
const branch = git('branch', '--show-current');
const number = 100 + Object.keys(github.prs).length;
const url = 'https://github.com/acme/acme-web/pull/' + number;
github.prs[url] = {
  number, url, title: 'Work of ' + branch, state: 'OPEN', mergeable: 'MERGEABLE',
  headRefName: branch, headRefOid: git('rev-parse', 'HEAD'),
  baseRefName: /open a PR against \`([^\`]+)\`/.exec(message)[1],
  createdAt: new Date().toISOString(),
};
fs.writeFileSync(file, JSON.stringify(github));
fs.rmdirSync(lock);
console.log(url);
`;

test.setTimeout(120_000);

async function agentThatOpensPrs(home: string, githubFile: string) {
  const support = path.join(home, 'support');
  await cp(path.resolve('test-support'), support, { recursive: true });
  const bin = path.join(support, 'bin');
  const openPr = path.join(bin, 'open-pr');
  await writeFile(openPr, OPEN_PR, { mode: 0o755 });
  const agent = path.join(bin, 'claude');
  const script = (await readFile(agent, 'utf8'))
    .replace(PR_OF_THE_FAKE_AGENT, `'"$(${openPr} ${githubFile} "$message")"'`)
    .replace(DRAFT_PR_REQUEST, ANY_PR_REQUEST);
  await writeFile(agent, script);
  return bin;
}

test('takes a question, a bug and a feature from start to merge', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'korev-e2e-'));
  const repo = await createRepo(home);
  const github = await fakeGithub(home, []);
  const githubFile = path.join(github.bin, 'github.json');
  const agent = await agentThatOpensPrs(home, githubFile);
  const { app, window } = await launch(home, repo, [agent, github.bin]);
  const message = window.getByRole('textbox', { name: 'Message' });
  const inHeader = (name: string) =>
    window.locator('header').getByRole('button', { name, exact: true });
  const goHome = () =>
    window.getByRole('button', { name: 'Home', exact: true }).click();
  const merge = async (name: string) => {
    await inHeader(name).click({ timeout: AGENT_TIMEOUT_MS });
    await snap(window, `70-together-${name}`);
    const confirm = window.getByRole('dialog').getByRole('button', { name });
    await confirm.click();
    await expect(inHeader('Archive')).toBeVisible({
      timeout: AGENT_TIMEOUT_MS,
    });
  };
  try {
    await window.getByRole('button', { name: 'Open project' }).click();
    await openNewUi(window);

    await window.getByRole('tab', { name: 'Ask' }).click();
    await message.fill('name-the-readme');
    await message.press('Enter');
    await expect(
      window.getByRole('article', { name: 'README.md' }),
    ).toBeVisible();
    await waitForAgentsToFinish(window);

    await goHome();
    await window.getByRole('tab', { name: 'Build' }).click();
    await message.fill('Fix the crash when the note is empty');
    await message.press('Enter');
    await inHeader('Create pull request').click({ timeout: AGENT_TIMEOUT_MS });
    await merge('Merge');

    await goHome();
    await message.fill('Add exports, lead-a-chain');
    await message.press('Enter');
    await window
      .getByRole('button', { name: 'Start 2 agents' })
      .click({ timeout: AGENT_TIMEOUT_MS });
    await inHeader('Create 2 pull requests').click({
      timeout: AGENT_TIMEOUT_MS,
    });
    await merge('Merge 2');

    await goHome();
    const finished = window.getByRole('complementary', {
      name: 'Running and finished work',
    });
    await expect(
      finished.getByRole('button', { name: /Merged · just now/ }),
    ).toHaveCount(2);
    await snap(window, '71-together-home');
    const { prs, calls } = await github.read();
    const branchOf = (number: string) =>
      Object.values(prs).find((pr) => pr.number === Number(number))
        ?.headRefName;
    expect(calls.map(([, , number]) => branchOf(number))).toEqual([
      expect.stringContaining('add-agent-note'),
      expect.stringContaining('first'),
      expect.stringContaining('second'),
    ]);
  } finally {
    await closeApp(app);
    await rm(home, { recursive: true, force: true });
  }
});
