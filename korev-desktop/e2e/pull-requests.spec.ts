import { expect, test } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fakeGithub, type FakePr } from './fake-gh';
import {
  closeApp,
  appState,
  createRepo,
  git,
  launch,
  openNewUi,
} from './helpers';
import {
  CALL_TIMEOUT_MS,
  snapEverySize,
  startMissionInTwoRepos,
} from './two-repo-mission';

test.setTimeout(120_000);

function pullRequest(repo: string, number: number, title: string): FakePr {
  return {
    number,
    url: `https://github.com/acme/${repo}/pull/${number}`,
    title,
    body: 'Every response says **how many calls are left**.',
    author: { login: 'jordan' },
    state: 'OPEN',
    isDraft: false,
    mergeable: 'MERGEABLE',
    additions: 3,
    deletions: 1,
    headRefName: `feature-${number}`,
    headRefOid: 'abc123',
    baseRefName: 'main',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    repository: { url: `https://github.com/acme/${repo}` },
    commits: {
      nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }],
    },
  };
}

const DIFF = `diff --git a/src/limits.ts b/src/limits.ts
--- a/src/limits.ts
+++ b/src/limits.ts
@@ -1,3 +1,5 @@
 export function headers(calls: number) {
-  return {};
+  const left = Math.max(LIMIT - calls, 0);
+  return { 'X-RateLimit-Remaining': String(left) };
 }
diff --git a/src/limits.test.ts b/src/limits.test.ts
new file mode 100644
--- /dev/null
+++ b/src/limits.test.ts
@@ -0,0 +1 @@
+it('counts down to zero', () => expect(headers(10)).toBeTruthy());
`;

// Korev finds a repository by its origin, and must not reach the real GitHub.
function setOrigin(repo: string) {
  git(repo, 'config', 'protocol.https.allow', 'never');
  git(
    repo,
    'remote',
    'add',
    'origin',
    `https://github.com/acme/${path.basename(repo)}`,
  );
}

test('lists pull requests, and reviews the change of a teammate without a workspace', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'korev-e2e-'));
  const api = await createRepo(home, 'acme-api');
  const web = await createRepo(home, 'acme-web');
  const theirs = pullRequest('acme-api', 231, 'Return rate limit headers');
  const github = await fakeGithub(home, [theirs]);
  await github.change((fake) => {
    fake.inbox = {
      review: [theirs],
      mine: [
        pullRequest('acme-api', 214, 'Export endpoint'),
        pullRequest('acme-web', 92, 'Export menu'),
      ],
    };
    fake.diffs[theirs.url] = DIFF;
  });
  const { app, window } = await launch(home, api, [github.bin]);
  try {
    await startMissionInTwoRepos(app, window, web);
    for (const repo of [api, web]) setOrigin(repo);
    await openNewUi(window);
    await window.getByRole('button', { name: 'Pull requests' }).click();

    const teammates = window.getByRole('region', {
      name: 'From your teammates',
    });
    const row = teammates.getByRole('button', {
      name: '#231 Return rate limit headers',
      exact: true,
    });
    await expect(row).toBeVisible({ timeout: CALL_TIMEOUT_MS });
    await expect(window.getByText('Export menu')).toBeHidden();
    await snapEverySize(window, '65-pull-requests');

    await teammates
      .getByRole('button', { name: 'Review', exact: true })
      .click();
    await expect(
      teammates.getByRole('button', { name: 'Open review' }),
    ).toBeVisible({ timeout: CALL_TIMEOUT_MS });
    await teammates
      .getByRole('button', { name: 'Explain', exact: true })
      .click();
    await expect(
      teammates.getByRole('button', {
        name: /^(Explaining|Open explanation)$/,
      }),
    ).toBeVisible({ timeout: CALL_TIMEOUT_MS });
    await window.getByRole('tab', { name: /^All/ }).click();
    await expect(window.getByText('Export menu')).toBeVisible();
    await snapEverySize(window, '65-pull-requests-all');

    const before = (await appState(window)).workspaces.length;
    await row.click();
    await expect(
      window.getByRole('region', { name: 'src/limits.ts' }),
    ).toContainText('X-RateLimit-Remaining');
    await snapEverySize(window, '66-pull-request');
    await window.getByRole('button', { name: 'src/limits.test.ts' }).click();
    await expect(
      window.getByRole('region', { name: 'src/limits.test.ts' }),
    ).toContainText('counts down to zero');
    await window.getByRole('button', { name: 'Description' }).click();
    await expect(window.getByText('how many calls are left')).toBeVisible();
    expect((await appState(window)).workspaces).toHaveLength(before);

    await window.getByRole('button', { name: 'src/limits.ts' }).click();
    const diff = window.getByRole('region', { name: 'src/limits.ts' });
    await diff.getByRole('button', { name: '2', exact: true }).click();
    await diff.getByRole('textbox').fill('LIMIT can change while this runs');
    await diff.getByRole('button', { name: 'Add comment' }).click();
    await snapEverySize(window, '67-review-of-teammate');

    await github.change(({ refuse }) => {
      refuse[theirs.url] = 'The commit is gone.';
    });
    await window.getByRole('button', { name: 'Ask for changes' }).click();
    await expect(window.getByText('The commit is gone.')).toBeVisible();
    await expect(diff).toContainText('LIMIT can change while this runs');

    await github.change((fake) => {
      fake.refuse = {};
    });
    await window.getByRole('button', { name: 'Ask for changes' }).click();
    await expect(window.getByText('You asked for changes.')).toBeVisible();
    await expect(diff).not.toContainText('LIMIT can change while this runs');
    const { reviews } = await github.read();
    expect(reviews).toEqual([
      expect.objectContaining({
        url: theirs.url,
        event: 'REQUEST_CHANGES',
        commit_id: 'abc123',
        comments: [
          {
            path: 'src/limits.ts',
            line: 2,
            side: 'RIGHT',
            body: 'LIMIT can change while this runs',
          },
        ],
      }),
    ]);
  } finally {
    await closeApp(app);
    await rm(home, { recursive: true, force: true });
  }
});
