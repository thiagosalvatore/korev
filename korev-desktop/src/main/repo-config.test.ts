import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EMPTY_SCRIPTS } from '../shared/model';
import type { AppRepoSettings } from '../shared/repo-settings';
import {
  convertKorevJson,
  expandPort,
  loadRepoConfig,
  resolveRepoConfig,
  saveRepoFile,
  type RepoConfigFiles,
} from './repo-config';

const APP: AppRepoSettings = {
  scripts: {
    ...EMPTY_SCRIPTS,
    setup: 'app-setup',
    archive: 'app-archive',
    run: [{ name: 'run', command: 'app-run' }],
  },
  prompts: {},
};
const GLOBALS = {
  archiveOnMerge: true,
  deleteBranchOnArchive: false,
  branchPrefix: '',
};
const NO_FILES: RepoConfigFiles = {
  sharedToml: null,
  localToml: null,
  conductorSharedToml: null,
  conductorLocalToml: null,
};

function resolve(
  files: Partial<RepoConfigFiles>,
  app: AppRepoSettings = APP,
  globals = GLOBALS,
) {
  return resolveRepoConfig(app, { ...NO_FILES, ...files }, globals);
}

const SHARED = `
file_include_globs = ".env*\\nconfig/*.local.json"

[scripts]
setup = "pnpm install"
archive = "./archive.sh"
run_mode = "nonconcurrent"

[scripts.run.web]
command = "pnpm dev"
args = ["--port", "$KOREV_PORT"]
options = { cwd = "apps/web" }

[scripts.run.api]
command = "pnpm api"
default = true

[scripts.run.cloud-only]
command = "deploy"
available_in = "cloud"

[[preview_urls]]
name = "Web"
url = "http://localhost:$KOREV_PORT"

[environment_variables]
API_URL = "http://localhost:3000"
[environment_variables.local]
DEBUG = "1"

[prompts]
create_pr = "Use the PR template."

[git]
archive_on_merge = true
branch_prefix_type = "custom"
branch_prefix = "agent"
`;

describe('repo config', () => {
  it('reads every key of .korev/settings.toml', () => {
    const config = resolve({ sharedToml: SHARED });
    expect(config).toMatchObject({
      setup: 'pnpm install',
      archive: './archive.sh',
      runMode: 'nonconcurrent',
      fileIncludeGlobs: '.env*\nconfig/*.local.json',
      previewUrls: [{ name: 'Web', url: 'http://localhost:$KOREV_PORT' }],
      environment: { API_URL: 'http://localhost:3000', DEBUG: '1' },
      prompts: { create_pr: 'Use the PR template.' },
      archiveOnMerge: true,
      branchPrefix: { type: 'custom', value: 'agent' },
    });
    expect(config.runScripts).toEqual([
      {
        id: 'web',
        command: 'pnpm dev --port $KOREV_PORT',
        cwd: 'apps/web',
        isDefault: false,
      },
      { id: 'api', command: 'pnpm api', cwd: null, isDefault: true },
    ]);
  });

  it.each([
    {
      name: 'a file that sets only setup leaves archive to the app',
      files: { sharedToml: '[scripts]\nsetup = "echo hi"\n' },
      app: APP,
      expected: {
        setup: ['echo hi', 'settings.toml'],
        archive: ['app-archive', 'app'],
        runScripts: [
          [{ id: 'run', command: 'app-run', cwd: null, isDefault: true }],
          'app',
        ],
      },
    },
    {
      name: 'settings.local.toml beats settings.toml',
      files: {
        sharedToml: '[scripts]\nsetup = "pnpm install"\narchive = "a.sh"\n',
        localToml: '[scripts]\nsetup = "npm ci"\n',
      },
      app: APP,
      expected: {
        setup: ['npm ci', 'settings.local.toml'],
        archive: ['a.sh', 'settings.toml'],
      },
    },
    {
      name: 'the [git] keys fall back to the global settings',
      files: { sharedToml: '[git]\ndelete_branch_on_archive = true\n' },
      app: { ...APP, git: { archiveOnMerge: false } },
      expected: {
        deleteBranchOnArchive: [true, 'settings.toml'],
        archiveOnMerge: [false, 'app'],
        branchPrefix: [{ type: 'github', value: '' }, 'global'],
      },
    },
    {
      name: 'run_mode = "concurrent" overrides the app',
      files: { sharedToml: '[scripts]\nrun_mode = "concurrent"\n' },
      app: {
        ...APP,
        scripts: { ...APP.scripts, runMode: 'nonconcurrent' as const },
      },
      expected: { runMode: ['concurrent', 'settings.toml'] },
    },
    {
      name: 'branch_prefix_type = "github_username" uses the GitHub login',
      files: { sharedToml: '[git]\nbranch_prefix_type = "github_username"\n' },
      app: APP,
      expected: {
        branchPrefix: [{ type: 'github', value: '' }, 'settings.toml'],
      },
    },
    {
      name: 'a value the file does not set falls back to the default',
      files: {},
      app: { scripts: EMPTY_SCRIPTS },
      expected: { worktreePoolSize: [0, 'default'], setup: ['', 'default'] },
    },
  ])('$name', ({ files, app, expected }) => {
    const config = resolve(files, app);
    for (const [key, [value, layer]] of Object.entries(expected)) {
      expect(config[key as keyof typeof config]).toEqual(value);
      expect(config.sources[key as keyof typeof config.sources]).toBe(layer);
    }
  });

  it('lets settings.local.toml hide a shared run script', () => {
    const config = resolve({
      sharedToml: SHARED,
      localToml: '[scripts.run.web]\nhide = true\n',
    });
    expect(config.runScripts.map((script) => script.id)).toEqual(['api']);
    expect(config.sources.runScripts).toBe('settings.local.toml');
  });

  it('skips an invalid worktree pool size in the file', () => {
    const app = { ...APP, worktreePoolSize: 3 };
    expect(
      resolve({ sharedToml: 'worktree_pool_size = -1\n' }, app)
        .worktreePoolSize,
    ).toBe(3);
  });

  it('resolves every named app run script, with the first as the default', () => {
    const app = {
      ...APP,
      scripts: {
        ...EMPTY_SCRIPTS,
        run: [
          { name: 'backend', command: 'make api' },
          { name: 'blank', command: '  ' },
          { name: 'frontend', command: 'pnpm dev' },
        ],
      },
    };
    expect(resolve({}, app).runScripts).toEqual([
      { id: 'backend', command: 'make api', cwd: null, isDefault: true },
      { id: 'frontend', command: 'pnpm dev', cwd: null, isDefault: false },
    ]);
  });

  it('reads named checks, and an old check command as the first one', () => {
    const named = resolve({
      sharedToml: `
[workflow]
check = "make old"

[[workflow.checks]]
name = "types"
run = "npm run typecheck"

[[workflow.checks]]
name = "e2e"
run = "npm run e2e"
when = "before-pr"
`,
    });
    expect(named.checks).toEqual([
      { name: 'types', run: 'npm run typecheck', when: 'each-task' },
      { name: 'e2e', run: 'npm run e2e', when: 'before-pr' },
    ]);
    expect(named.sources.checks).toBe('settings.toml');

    const old = [{ name: 'check', run: 'npm test', when: 'each-task' }];
    expect(
      resolve({ sharedToml: '[workflow]\ncheck = "npm test"' }).checks,
    ).toEqual(old);
    expect(resolve({}, { ...APP, check: 'npm test' }).checks).toEqual(old);
    expect(
      resolve({ sharedToml: '[workflow]\nagent_review = true' }).checks,
    ).toEqual([]);
  });

  it('lets a local check command replace the shared checks, also with nothing', () => {
    const sharedToml = '[[workflow.checks]]\nname = "e2e"\nrun = "npm run e2e"';
    const withLocal = (check: string) =>
      resolve({ sharedToml, localToml: `[workflow]\ncheck = "${check}"` });
    expect(withLocal('npm run fast').checks).toMatchObject([
      { run: 'npm run fast' },
    ]);
    expect(withLocal('').checks).toEqual([]);
  });

  it('saves named checks in place of the old check command', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'korev-checks-'));
    await mkdir(path.join(dir, '.korev'));
    const file = path.join(dir, '.korev/settings.toml');
    await writeFile(file, '[workflow]\nagent_review = true\ncheck = "old"\n');
    const checks = [
      { name: 'types', run: 'npm run typecheck', when: 'each-task' as const },
    ];
    await saveRepoFile(dir, { checks });
    const config = await loadRepoConfig({ ...APP, path: dir }, GLOBALS);
    expect(config).toMatchObject({ checks, check: '', agentReview: true });
  });

  it('merges the prompts saved in the app with the ones the file sets', () => {
    const app = {
      ...APP,
      prompts: { code_review: 'Use the pr-review skill.', create_pr: 'Short.' },
    };
    expect(resolve({}, app).prompts).toEqual(app.prompts);
    expect(resolve({ sharedToml: SHARED }, app).prompts).toEqual({
      code_review: 'Use the pr-review skill.',
      create_pr: 'Use the PR template.',
    });
  });

  it('falls back to .conductor/settings.toml when .korev has no settings', () => {
    const conductorLocalToml = '[scripts]\nsetup = "direnv allow"\n';
    const conductor = resolve({
      conductorSharedToml: SHARED,
      conductorLocalToml,
    });
    expect(conductor).toMatchObject({
      setup: 'direnv allow',
      archive: './archive.sh',
    });
    expect(conductor.sources.setup).toBe('conductor');
    expect(resolve({ sharedToml: SHARED, conductorLocalToml }).setup).toBe(
      'pnpm install',
    );
  });

  async function repoWithSettings(toml: string) {
    const dir = await mkdtemp(path.join(tmpdir(), 'korev-repo-config-'));
    await mkdir(path.join(dir, '.korev'));
    await writeFile(path.join(dir, '.korev', 'settings.toml'), toml);
    return dir;
  }

  it('reads the repo folder and ignores korev.json', async () => {
    const dir = await repoWithSettings('[scripts]\narchive = "./archive.sh"\n');
    await writeFile(
      path.join(dir, 'korev.json'),
      JSON.stringify({ scripts: { setup: 'from-json' } }),
    );
    const config = await loadRepoConfig({ ...APP, path: dir }, GLOBALS);
    expect(config.archive).toBe('./archive.sh');
    expect(config.setup).toBe('app-setup');
  });

  it('saves to settings.toml, keeping the keys it does not change', async () => {
    const dir = await repoWithSettings(
      '[scripts]\nsetup = "pnpm install"\n[git]\narchive_on_merge = true\n',
    );

    const saved = await saveRepoFile(dir, {
      archive: './archive.sh',
      branchPrefix: { type: 'custom', value: 'agent' },
    });

    expect(saved.ok).toBe(true);
    const config = await loadRepoConfig({ ...APP, path: dir }, GLOBALS);
    expect(config).toMatchObject({
      setup: 'pnpm install',
      archive: './archive.sh',
      archiveOnMerge: true,
      branchPrefix: { type: 'custom', value: 'agent' },
    });
    expect(config.sources.archive).toBe('settings.toml');
  });

  it('refuses to overwrite a settings.toml it cannot parse', async () => {
    const dir = await repoWithSettings('[scripts\n');

    expect((await saveRepoFile(dir, { archive: 'x' })).ok).toBe(false);
    expect(
      await readFile(path.join(dir, '.korev', 'settings.toml'), 'utf8'),
    ).toBe('[scripts\n');
  });

  it('converts korev.json to settings.toml, keeping the keys it does not set', async () => {
    const dir = await repoWithSettings('[scripts]\narchive = "./archive.sh"\n');
    await writeFile(
      path.join(dir, 'korev.json'),
      JSON.stringify({
        scripts: { setup: 'npm ci', run: { web: { command: 'npm start' } } },
        runScriptMode: 'nonconcurrent',
        worktreePoolSize: 2,
      }),
    );

    expect((await convertKorevJson(dir)).ok).toBe(true);
    expect(
      await loadRepoConfig({ scripts: EMPTY_SCRIPTS, path: dir }, GLOBALS),
    ).toMatchObject({
      setup: 'npm ci',
      archive: './archive.sh',
      runScripts: [{ id: 'web', command: 'npm start' }],
      runMode: 'nonconcurrent',
      worktreePoolSize: 2,
    });
  });

  it('expands port placeholders in preview URLs', () => {
    expect(expandPort('http://localhost:$KOREV_PORT/a', 55010)).toBe(
      'http://localhost:55010/a',
    );
    expect(expandPort('http://localhost:$((KOREV_PORT + 1))', 55010)).toBe(
      'http://localhost:55011',
    );
  });
});
