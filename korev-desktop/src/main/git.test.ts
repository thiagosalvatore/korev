import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runProcess } from './command-runner';
import { createGit, githubOwner, githubRepoUrl, whyOtherCode } from './git';

describe('GitHub owner of a remote url', () => {
  it.each([
    ['git@github.com:posthog/korev.git', 'posthog'],
    ['ssh://git@github.com/posthog/korev', 'posthog'],
    ['https://github.com/posthog/korev.git', 'posthog'],
    ['https://someone@github.com/posthog/korev', 'posthog'],
  ])('reads the owner from %s', (url, owner) => {
    expect(githubOwner(url)).toBe(owner);
  });

  it('ignores remotes that are not on GitHub', () => {
    expect(githubOwner('git@gitlab.com:posthog/korev.git')).toBeNull();
    expect(githubOwner('https://notgithub.com/posthog/korev')).toBeNull();
  });
});

describe('GitHub repo url of a remote url', () => {
  it.each([
    'git@github.com:posthog/korev.git',
    'ssh://git@github.com/posthog/korev',
    'https://github.com/posthog/korev.git',
    'https://someone@github.com/posthog/korev/',
  ])('reads the repo from %s', (url) => {
    expect(githubRepoUrl(url)).toBe('https://github.com/posthog/korev');
  });

  it('ignores remotes that are not on GitHub', () => {
    expect(githubRepoUrl('git@gitlab.com:posthog/korev.git')).toBeNull();
  });
});

describe('the code of a workspace and of its pull request', () => {
  it('is the same only when everything is committed, pushed and pulled', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'korev-git-'));
    const git = createGit(runProcess, process.env);
    const commit = async (message: string) => {
      const author = ['-c', 'user.name=a', '-c', 'user.email=a@b.c'];
      const unsigned = ['-c', 'commit.gpgsign=false'];
      const args = ['commit', '-q', '--allow-empty', '-m', message];
      await git.run(dir, [...author, ...unsigned, ...args]);
      return (await git.run(dir, ['rev-parse', 'HEAD'])).trim();
    };
    try {
      await git.run(dir, ['init', '-q', '-b', 'yen']);
      const first = await commit('first');
      const pr = { number: 7, headRefName: 'yen', headRefOid: first };
      expect(await whyOtherCode(git, dir, pr)).toBeNull();

      const second = await commit('second');
      expect(await whyOtherCode(git, dir, pr)).toContain('Push them');
      const below = { ...pr, headRefName: 'layer-1' };
      expect(await whyOtherCode(git, dir, below)).toBeNull();

      await git.run(dir, ['reset', '-q', '--hard', first]);
      const ahead = { ...pr, headRefOid: second };
      expect(await whyOtherCode(git, dir, ahead)).toContain('Pull them');

      await writeFile(path.join(dir, 'new.txt'), 'new');
      expect(await whyOtherCode(git, dir, pr)).toContain('not committed');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
