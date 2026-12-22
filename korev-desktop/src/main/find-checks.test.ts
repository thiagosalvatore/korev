import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findChecks } from './find-checks';

let repo: string;

beforeEach(async () => {
  repo = await mkdtemp(path.join(tmpdir(), 'korev-find-checks-'));
});

afterEach(() => rm(repo, { recursive: true, force: true }));

async function write(file: string, text: string) {
  const target = path.join(repo, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, text);
}

function writeScripts(scripts: Record<string, string>, dir = '.') {
  return write(path.join(dir, 'package.json'), JSON.stringify({ scripts }));
}

const commands = (found: { checks: { run: string }[] }) =>
  found.checks.map(({ run }) => run);

describe('findChecks', () => {
  it('finds the check scripts and marks the ones that CI runs', async () => {
    await writeScripts({
      dev: 'vite',
      typecheck: 'tsc --noEmit',
      lint: 'oxlint',
      test: 'vitest run',
      'test:watch': 'vitest --watch',
      e2e: 'playwright test',
      'format:check': 'oxfmt --check',
    });
    await write(
      '.github/workflows/ci.yml',
      `jobs:
  test:
    steps:
      - uses: actions/checkout@v5
      - run: npm ci
      - run: npm run typecheck
      - run: |
          npm run lint -- --quiet
          npm test && npm run e2e
`,
    );

    const found = await findChecks(repo);

    expect(found.read).toEqual(['package.json', '.github/workflows/ci.yml']);
    expect(found.leftOut).toEqual([]);
    expect(found.checks).toEqual([
      {
        name: 'typecheck',
        run: 'npm run typecheck',
        when: 'each-task',
        file: 'package.json',
        inCi: true,
      },
      {
        name: 'lint',
        run: 'npm run lint',
        when: 'each-task',
        file: 'package.json',
        inCi: true,
      },
      {
        name: 'test',
        run: 'npm test',
        when: 'each-task',
        file: 'package.json',
        inCi: true,
      },
      {
        name: 'e2e',
        run: 'npm run e2e',
        when: 'before-pr',
        file: 'package.json',
        inCi: true,
      },
      {
        name: 'format:check',
        run: 'npm run format:check',
        when: 'each-task',
        file: 'package.json',
        inCi: false,
      },
    ]);
  });

  it('leaves out and names what publishes or changes something', async () => {
    await writeScripts({
      deploy: 'vercel --prod',
      'db:reset': 'prisma migrate reset',
      'lint:fix': 'oxlint --fix',
      ship: 'npm publish',
      verify: 'npm run ship',
      test: 'vitest run',
      posttest: 'npm run upload-report',
      'upload-report': 'node upload.js',
      build: 'vite build',
    });

    const found = await findChecks(repo);

    expect(commands(found)).toEqual([]);
    expect(found.leftOut).toEqual([
      'npm run deploy',
      'npm run db:reset',
      'npm run lint:fix',
      'npm run ship',
      'npm run verify',
      'npm test',
      'npm run upload-report',
    ]);
  });

  it('reads the targets of a Makefile', async () => {
    await write(
      'Makefile',
      `.PHONY: test lint
GO := go
test: build
\t$(GO) test ./...
lint:
\tgolangci-lint run
build:
\tgo build
release: test
\tgoreleaser
check-all: test release
`,
    );
    await write(
      '.github/workflows/ci.yaml',
      `jobs:
  go:
    steps:
      - run: make test
      - run: go vet ./...
      - run: go test ./slow || rc=$?
`,
    );

    const found = await findChecks(repo);

    expect(found.checks).toMatchObject([
      { name: 'test', run: 'make test', inCi: true, file: 'Makefile' },
      {
        name: 'go vet',
        run: 'go vet ./...',
        inCi: true,
        file: '.github/workflows/ci.yaml',
      },
      { name: 'lint', run: 'make lint', inCi: false },
    ]);
    expect(found.leftOut).toEqual(['make release', 'make check-all']);
  });

  it('follows CI into the folders it works in', async () => {
    await writeScripts({ test: 'vitest run' }, 'web app');
    await writeScripts({ test: 'jest' }, 'api');
    await write('web app/pnpm-lock.yaml', '');
    await write(
      '.github/workflows/ci.yml',
      `defaults: { run: { working-directory: web app } }
jobs:
  web:
    steps: [{ run: pnpm run test }]
  api:
    defaults: { run: { working-directory: api } }
    steps: [{ run: npm test }]
  outside:
    steps:
      - run: npm test
        working-directory: ../other
`,
    );

    const found = await findChecks(repo);

    expect(found.checks).toMatchObject([
      { name: 'web app test', run: "cd 'web app' && pnpm test", inCi: true },
      { name: 'api test', run: 'cd api && npm test', inCi: true },
    ]);
  });

  it('looks one folder down when the root has nothing to read', async () => {
    await writeScripts({ lint: 'oxlint' }, 'app');
    await writeScripts({ lint: 'oxlint' }, 'node_modules');
    expect(commands(await findChecks(repo))).toEqual([
      'cd app && npm run lint',
    ]);
  });

  it('skips files it cannot read and links that leave the repository', async () => {
    const outside = await mkdtemp(path.join(tmpdir(), 'korev-outside-'));
    await writeFile(path.join(outside, 'Makefile'), 'test:\n\ttrue\n');
    await symlink(path.join(outside, 'Makefile'), path.join(repo, 'Makefile'));
    await write('package.json', '{ broken');
    await write('.github/workflows/bad.yml', 'jobs: [');
    await write('.github/workflows/odd.yml', 'jobs: { a: { steps: 3 } }');

    expect(await findChecks(repo)).toEqual({
      read: ['.github/workflows/odd.yml'],
      checks: [],
      leftOut: [],
    });
    await rm(outside, { recursive: true });
  });

  it.each<[string, Record<string, string>, string]>([
    [
      'a name pattern',
      { verify: 'run-s verify:*', 'verify:db': 'prisma migrate reset' },
      '',
    ],
    ['a make target', { verify: 'make ship-it' }, 'ship-it:\n\tkubectl apply'],
    [
      'a continued line',
      {},
      'verify: lint \\\n    ship-it\nship-it:\n\tgit push',
    ],
    [
      'a second rule',
      {},
      'verify: export A = 1\nverify: ship-it\nship-it:\n\tgit push',
    ],
    ['a script', { go: 'vercel --prod' }, 'verify:\n\tnpm run go'],
    ['a formatter', { verify: 'prettier . && tsc' }, ''],
    ['a pattern it cannot read', { verify: 'pnpm run "/^db/"' }, ''],
  ])(
    'leaves out a check that changes something through %s',
    async (_, scripts, makefile) => {
      await writeScripts(scripts);
      await write('Makefile', makefile);
      const found = await findChecks(repo);
      expect(commands(found)).toEqual([]);
      expect(found.leftOut.join()).toContain('verify');
    },
  );

  it('offers scripts that end, and not the ones that keep running', async () => {
    await writeScripts({
      test: 'jest --watchAll',
      'test:types': 'tsc -w',
      'test:once': 'ng test --watch=false',
      'test:format': 'prettier --check .',
    });
    expect(commands(await findChecks(repo))).toEqual([
      'npm run test:once',
      'npm run test:format',
    ]);
  });

  it('knows which folder a CI command runs in', async () => {
    await writeScripts({ test: 'vitest run', lint: 'oxlint' });
    await writeScripts({ test: 'vitest run' }, 'web');
    await write(
      '.github/workflows/ci.yml',
      `jobs:
  here:
    defaults: { run: { working-directory: ./ } }
    steps:
      - run: npm run lint
      - run: (cd web && npm test)
      - run: npm test --workspace=web
      - run: cd "$GITHUB_WORKSPACE" && pytest
      - run: cd "web" && npx tsc --noEmit
      - run: go fmt ./...
  matrix:
    steps:
      - run: pytest
        working-directory: \${{ matrix.package }}
      - run: npm test
        working-directory: web/
`,
    );
    const { checks } = await findChecks(repo);
    expect(checks.map(({ run, inCi }) => [run, inCi])).toEqual([
      ['npm run lint', true],
      ['cd web && npm test', true],
      ['cd web && npx tsc --noEmit', true],
      ['npm test', false],
    ]);
  });

  it('follows a call into another folder, but not a script that has the same name', async () => {
    const goLive = { go: 'kubectl apply' };
    await writeScripts({ test: 'cd web && npm run go', lint: 'oxlint go' });
    await writeScripts(goLive, 'web');
    await write(
      '.github/workflows/ci.yml',
      'jobs: { a: { steps: [{ run: npm ci, working-directory: web }] } }',
    );
    const found = await findChecks(repo);
    expect(commands(found)).toEqual(['npm run lint']);
    expect(found.leftOut).toEqual(['npm test', 'cd web && npm run go']);
  });
});
