import { expect, test } from '@playwright/test';
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { closeApp, createRepo, launch, openNewUi, snap } from './helpers';

test.setTimeout(120_000);

const team = (name: string) => `name = "${name}"\n[lead]\nagent = "claude"\n`;

const FAKE_GH = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const folder = path.join(__dirname, 'teams');
const args = process.argv.slice(2);
const target = args.find((arg) => arg.startsWith('repos/')) || '';
const read = (name) => fs.readFileSync(path.join(folder, name));
const version = (text) => createHash('sha1').update('blob ' + text.length + '\\0').update(text).digest('hex');
const reply = (value) => console.log(JSON.stringify(value));
const names = fs.readdirSync(folder);
if (args[0] === 'repo') reply([{ nameWithOwner: 'me/dotfiles' }, { nameWithOwner: 'me/korev-teams' }]);
else if (target.endsWith('/contents/teams')) reply(names.map((name) => ({ name, type: 'file', sha: version(read(name)) })));
else if (target.includes('/git/blobs/')) reply({ content: names.map(read).find((text) => target.endsWith(version(text))).toString('base64') });
else if (args.includes('PUT')) {
  const { content } = JSON.parse(fs.readFileSync(0, 'utf8'));
  fs.writeFileSync(path.join(folder, path.basename(target)), Buffer.from(content, 'base64'));
  reply({});
} else if (/^repos\\/[^/]+\\/[^/]+$/.test(target)) reply({ private: true });
else process.exit(1);
`;

test('syncs personal teams with GitHub, and asks when both sides changed', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'korev-e2e-'));
  const repo = await createRepo(home);
  const bin = path.join(home, 'fake-gh');
  const mine = path.join(home, '.korev/teams');
  await mkdir(path.join(bin, 'teams'), { recursive: true });
  await mkdir(mine, { recursive: true });
  await writeFile(path.join(bin, 'gh'), FAKE_GH);
  await chmod(path.join(bin, 'gh'), 0o755);
  await writeFile(path.join(bin, 'teams/docs.toml'), team('Docs crew'));
  await writeFile(path.join(bin, 'teams/night.toml'), team('Night on GitHub'));
  await writeFile(path.join(mine, 'night.toml'), team('Night shift'));
  const { app, window } = await launch(home, repo, [bin]);
  const press = (name: string) =>
    window.getByRole('button', { name, exact: true }).click();
  try {
    await press('Open project');
    await expect(
      window.getByRole('textbox', { name: 'Message' }),
    ).toBeVisible();
    await openNewUi(window);
    await window.setViewportSize({ width: 960, height: 600 });
    await press('Settings');
    await press('Teams');
    await press('Sync with GitHub');
    await window.getByRole('radio', { name: 'me/korev-teams' }).click();
    await snap(window, '71-team-sync-dialog');
    await press('Start syncing');

    await press('Docs crew');
    await expect(window.getByText('synced with me/korev-teams')).toBeVisible();
    await press('All teams');
    await expect(window.getByRole('alert')).toContainText(
      'night.toml changed on this Mac and on GitHub.',
    );
    await snap(window, '71-team-sync-conflict');
    await press('Keep mine');

    await expect(window.getByRole('alert')).toBeHidden();
    expect(await readFile(path.join(bin, 'teams/night.toml'), 'utf8')).toBe(
      team('Night shift'),
    );
  } finally {
    await closeApp(app);
    await rm(home, { recursive: true, force: true });
  }
});
