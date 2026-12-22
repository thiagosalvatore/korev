import { readdir, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { FoundCheck, FoundChecks, RepoCheckTime } from '../shared/model';
import { table } from '../shared/repo-settings';

const WORKFLOWS_DIR = '.github/workflows';
const WORKFLOW_FILE = /\.ya?ml$/;
const PACKAGE_FILE = 'package.json';
const MAKEFILES = ['Makefile', 'makefile', 'GNUmakefile'];
const ROOT = '.';
const IGNORED_DIR = /^(\.|node_modules$|vendor$)/;
const NO_TESTS = 'no test specified';
const PACKAGE_RUNNERS: [lockfile: string, runner: string][] = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
  ['package-lock.json', 'npm'],
];
const RUNNER = /^(npm|pnpm|yarn|bun)\b/;
const OTHER_FOLDER = /\s(?:-C|-w|-F|--(?:workspaces?|prefix|filter|cwd|dir))\b/;
const LEAVES_FOLDER =
  /\b(?:cd|turbo|nx|lerna)\b|\s-(?:C|w|F|r)\b|\s--(?:recursive|workspaces?|prefix|filter|cwd|dir)\b/;
const SIMPLE_CD = /^cd (?:"([^"$`\\]+)"|'([^']+)'|([\w./@%+-]+))$/;
const ANY_CD = /^\(?\s*(?:cd|pushd|popd)\b/;
const NAME_PATTERN = /^(?:npm:)?([^*]*[*].*)$/;
const UNREADABLE_PATTERN = /\brun\s+\\?["']?\//;
const KEEPS_RUNNING =
  /--(?:watch(?:All)?|ui)(?![\w-]|=false)|\b(?:tsc|jest|vitest|mocha)\b[^&|;]*\s-w\b/;
const FORMATTER =
  /\b(?:gofmt|(?:go|cargo|deno|dprint|dart) fmt|(?:ruff|biome|dotnet|dart) format|prettier|oxfmt|black|isort|swiftformat|rustfmt)\b/;
const ONLY_COMPARES =
  /--(?:check(?:-only)?|diff|list-different|lint|verify[\w-]*|set-exit-if-changed)\b|\s-[cdl]\b/;
const RUN_SCRIPT = /^(?:npm|pnpm|yarn|bun) (?:run )?([\w:./-]+)/;
const MAKE_TARGETS = /^([\w][\w./-]*(?: +[\w][\w./-]*)*) *::?(?!=)(.*)$/;
const CONTINUED_LINE = /\\\n\s*/g;
const SHELL_SYNTAX = /[|;<>$`&]/;
const RELEASE_BUILD = /--release\b/g;
const SHELL_SAFE = /^[\w./@%+-]+$/;

const PUBLISHES = words(
  'deploy publish release ship promote rollback submit push upload migrate migration reset seed drop destroy apply vercel netlify kubectl terraform goreleaser',
);
const WRITES = words('fix write update');
const CHECKS =
  words(`test tests spec specs unit integration e2e smoke lint types typecheck
  tsc check checks verify validate`);
const RUNS_ON = words('watch ui debug dev open headed serve start');
const SLOW = words('e2e integration smoke acceptance playwright cypress');
const QUICK = words('lint types typecheck tsc');
const CHECK_TOOL =
  /^(?:(?:npx|bunx|pnpm exec|uv run|poetry run|bundle exec|python3? -m) )?((?:tsc|eslint|biome|oxlint|prettier|vitest|jest|playwright|cypress|pytest|mypy|ruff|pyright|tox|rspec|rubocop|phpunit|phpstan|golangci-lint|shellcheck|swiftlint)|(?:cargo|go|dotnet|swift|mix|mvn|(?:\.\/)?gradlew|xcodebuild) (?:test|check|clippy|fmt|vet|verify|lint))(?= |$)/;

interface Task {
  dir: string;
  name: string;
  body: string;
}

interface TaskFile {
  file: string;
  dir: string;
  tasks: Task[];
  command: (name: string) => string;
}

interface CiCommand {
  file: string;
  dir: string;
  run: string;
}

interface Files {
  read: string[];
  text(file: string): Promise<string | null>;
}

function words(text: string): ReadonlySet<string> {
  return new Set(text.split(/\s+/));
}

function tokens(text: string): string[] {
  return text
    .replace(RELEASE_BUILD, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/);
}

function mentions(text: string, listed: ReadonlySet<string>): boolean {
  return tokens(text).some((token) => listed.has(token));
}

function repoFiles(root: string): Files {
  const read: string[] = [];
  return {
    read,
    async text(file) {
      try {
        const target = await realpath(path.join(root, file));
        const realRoot = await realpath(root);
        if (!target.startsWith(realRoot + path.sep)) return null;
        return await readFile(target, 'utf8');
      } catch {
        return null;
      }
    },
  };
}

function parseSafely(parse: (text: string) => unknown, text: string): unknown {
  try {
    return parse(text);
  } catch {
    return null;
  }
}

function scriptTasks(dir: string, value: unknown): Task[] {
  return Object.entries(table(value)).flatMap(([name, body]) =>
    typeof body === 'string' ? [{ dir, name, body }] : [],
  );
}

async function runnerOf(
  files: Files,
  dir: string,
  manifest: unknown,
): Promise<string> {
  const pinned = RUNNER.exec(String(table(manifest).packageManager ?? ''));
  if (pinned) return pinned[1];
  for (const place of [dir, ROOT])
    for (const [lockfile, runner] of PACKAGE_RUNNERS)
      if ((await files.text(path.join(place, lockfile))) !== null)
        return runner;
  return 'npm';
}

async function packageScripts(
  files: Files,
  dir: string,
): Promise<TaskFile | null> {
  const file = path.join(dir, PACKAGE_FILE);
  const text = await files.text(file);
  if (text === null) return null;
  const manifest = parseSafely(JSON.parse, text);
  if (!manifest) return null;
  const runner = await runnerOf(files, dir, manifest);
  const testCommand = runner === 'bun' ? 'bun run test' : `${runner} test`;
  return {
    file,
    dir,
    tasks: scriptTasks(dir, table(manifest).scripts).filter(
      ({ body }) => !body.includes(NO_TESTS),
    ),
    command: (name) =>
      name === 'test' ? testCommand : `${runner} run ${name}`,
  };
}

function makeTasks(dir: string, text: string): Task[] {
  const bodies = new Map<string, string>();
  const add = (names: string[], body: string) => {
    for (const name of names)
      bodies.set(name, `${bodies.get(name) ?? ''}${body.trim()}\n`);
  };
  let current: string[] = [];
  for (const line of text.replace(CONTINUED_LINE, ' ').split('\n')) {
    if (line.startsWith('\t')) {
      add(current, line);
      continue;
    }
    const target = MAKE_TARGETS.exec(line);
    if (!target) continue;
    current = target[1].split(/ +/);
    add(current, target[2]);
  }
  return [...bodies].map(([name, body]) => ({ dir, name, body }));
}

async function makeTargets(
  files: Files,
  dir: string,
): Promise<TaskFile | null> {
  for (const name of MAKEFILES) {
    const file = path.join(dir, name);
    const text = await files.text(file);
    if (text === null) continue;
    return {
      file,
      dir,
      tasks: makeTasks(dir, text),
      command: (target) => `make ${target}`,
    };
  }
  return null;
}

function workingDir(owner: unknown): string | undefined {
  const dir = table(table(table(owner).defaults).run)['working-directory'];
  return typeof dir === 'string' ? dir : undefined;
}

function cleanDir(dir: string): string | null {
  if (dir.includes('$') || path.isAbsolute(dir)) return null;
  const relative = path.relative(ROOT, dir) || ROOT;
  return relative.split(path.sep)[0] === '..' ? null : relative;
}

function changedDir(from: string | null, command: string): string | null {
  const [, ...names] = SIMPLE_CD.exec(command) ?? [];
  const target = names.find(Boolean);
  if (from === null || !target || path.isAbsolute(target)) return null;
  return cleanDir(path.join(from, target));
}

function scriptCommands(script: string, startDir: string) {
  let dir = cleanDir(startDir);
  const commands: { dir: string; run: string }[] = [];
  const parts = script
    .replace(CONTINUED_LINE, ' ')
    .split(/\n|&&|;/)
    .map((part) => part.trim())
    .filter((part) => part && !part.startsWith('#'));
  for (const run of parts) {
    if (ANY_CD.test(run)) dir = changedDir(dir, run);
    else if (dir !== null && !run.includes('${{')) commands.push({ dir, run });
  }
  return commands;
}

function workflowCommands(file: string, text: string): CiCommand[] {
  const workflow = table(parseSafely(parseYaml, text));
  return Object.values(table(workflow.jobs)).flatMap((job) => {
    const { steps } = table(job);
    const jobDir = workingDir(job) ?? workingDir(workflow) ?? ROOT;
    return (Array.isArray(steps) ? steps : []).flatMap((entry) => {
      const { run, 'working-directory': stepDir } = table(entry);
      if (typeof run !== 'string') return [];
      const dir = typeof stepDir === 'string' ? stepDir : jobDir;
      return scriptCommands(run, dir).map((command) => ({
        ...command,
        file,
      }));
    });
  });
}

async function ciCommands(root: string, files: Files): Promise<CiCommand[]> {
  const names = await readdir(path.join(root, WORKFLOWS_DIR)).catch(() => []);
  const commands: CiCommand[] = [];
  for (const name of names.filter((entry) => WORKFLOW_FILE.test(entry))) {
    const file = path.join(WORKFLOWS_DIR, name);
    const text = await files.text(file);
    if (text === null || parseSafely(parseYaml, text) === null) continue;
    files.read.push(file);
    commands.push(...workflowCommands(file, text));
  }
  return commands;
}

async function taskFilesIn(files: Files, dirs: string[]): Promise<TaskFile[]> {
  const found = await Promise.all(
    dirs.flatMap((dir) => [
      packageScripts(files, dir),
      makeTargets(files, dir),
    ]),
  );
  return found.filter((entry) => entry !== null);
}

async function foldersOf(root: string): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory() && !IGNORED_DIR.test(entry.name))
    .map(({ name }) => name);
}

function isHook(name: string, tasks: Task[]): boolean {
  const hooked = /^(?:pre|post)(.+)$/.exec(name)?.[1];
  return tasks.some((task) => task.name === hooked);
}

function matchesPattern(name: string, pattern: string): boolean {
  const [start, ...parts] = pattern.split('*');
  if (!name.startsWith(start)) return false;
  let from = start.length;
  for (const part of parts) {
    const at = name.indexOf(part, from);
    if (at < 0) return false;
    from = at + part.length;
  }
  return true;
}

function namesCalled(body: string): (name: string) => boolean {
  const called = new Set(body.split(/[\s'"`;()]+/));
  const patterns = [...called].flatMap(
    (word) => NAME_PATTERN.exec(word)?.[1] ?? [],
  );
  return (name) =>
    called.has(name) ||
    patterns.some((pattern) => matchesPattern(name, pattern));
}

function everythingItRuns(task: Task, tasks: Task[]): string {
  const seen = new Set<Task>();
  const queue = [task];
  for (const next of queue) {
    if (seen.has(next)) continue;
    seen.add(next);
    const isCalled = namesCalled(next.body);
    const hooks = [`pre${next.name}`, `post${next.name}`];
    const leavesFolder = LEAVES_FOLDER.test(next.body);
    queue.push(
      ...tasks.filter(
        ({ name, dir }) =>
          (dir === next.dir && (isCalled(name) || hooks.includes(name))) ||
          (leavesFolder && isCalled(name)),
      ),
    );
  }
  return [...seen].map(({ name, body }) => `${name}\n${body}`).join('\n');
}

function changesFiles(commands: string): boolean {
  const rewrites = (command: string) =>
    FORMATTER.test(command) && !ONLY_COMPARES.test(command);
  return (
    mentions(commands, WRITES) || commands.split(/\n|&&|\||;/).some(rewrites)
  );
}

function timeFor(name: string, body: string): RepoCheckTime {
  if (mentions(name, SLOW)) return 'before-pr';
  return mentions(body, SLOW) && !mentions(name, QUICK)
    ? 'before-pr'
    : 'each-task';
}

function inDir(dir: string, command: string): string {
  if (dir === ROOT) return command;
  const quoted = SHELL_SAFE.test(dir) ? dir : `'${dir.replace(/'/g, "'\\''")}'`;
  return `cd ${quoted} && ${command}`;
}

function named(dir: string, name: string): string {
  return dir === ROOT ? name : `${dir} ${name}`;
}

function runsTask(file: TaskFile, name: string, ci: CiCommand): boolean {
  const [command] = ci.run.split(' -- ');
  if (ci.dir !== file.dir || OTHER_FOLDER.test(command)) return false;
  if (path.basename(file.file) === PACKAGE_FILE)
    return RUN_SCRIPT.exec(command)?.[1] === name;
  return command.startsWith('make ') && command.split(/\s+/).includes(name);
}

function isLeftOut(task: Task, everyTask: Task[]): boolean {
  const all = everythingItRuns(task, everyTask);
  if (mentions(all, PUBLISHES) || UNREADABLE_PATTERN.test(all)) return true;
  return mentions(task.name, CHECKS) && changesFiles(all);
}

function checksIn(
  file: TaskFile,
  everyTask: Task[],
  ci: CiCommand[],
): FoundCheck[] {
  return file.tasks
    .filter(
      (task) =>
        mentions(task.name, CHECKS) &&
        !mentions(task.name, RUNS_ON) &&
        !KEEPS_RUNNING.test(task.body) &&
        !isHook(task.name, file.tasks) &&
        !isLeftOut(task, everyTask),
    )
    .map(({ name, body }) => ({
      name: named(file.dir, name),
      run: inDir(file.dir, file.command(name)),
      when: timeFor(name, body),
      file: file.file,
      inCi: ci.some((command) => runsTask(file, name, command)),
    }));
}

function leftOutOf(file: TaskFile, everyTask: Task[]): string[] {
  return file.tasks
    .filter(
      (task) => !isHook(task.name, file.tasks) && isLeftOut(task, everyTask),
    )
    .map(({ name }) => inDir(file.dir, file.command(name)));
}

function toolChecks(ci: CiCommand[]): FoundCheck[] {
  return ci.flatMap(({ file, dir, run }) => {
    const tool = CHECK_TOOL.exec(run)?.[1];
    const isUnsafe =
      SHELL_SYNTAX.test(run) ||
      / install\b/.test(run) ||
      KEEPS_RUNNING.test(run) ||
      mentions(run, PUBLISHES) ||
      changesFiles(run);
    if (!tool || isUnsafe) return [];
    return [
      {
        name: named(dir, tool),
        run: inDir(dir, run),
        when: timeFor(tool, run),
        file,
        inCi: true,
      },
    ];
  });
}

function listedOnce(checks: FoundCheck[]): FoundCheck[] {
  const byCommand = new Map(checks.map((check) => [check.run, check]));
  return [...byCommand.values()].sort(
    (one, other) => Number(other.inCi) - Number(one.inCi),
  );
}

export async function findChecks(root: string): Promise<FoundChecks> {
  const files = repoFiles(root);
  const ci = await ciCommands(root, files);
  const dirs = new Set([ROOT, ...ci.map(({ dir }) => dir)]);
  let taskFiles = await taskFilesIn(files, [...dirs]);
  if (!taskFiles.length)
    taskFiles = await taskFilesIn(files, await foldersOf(root));
  const everyTask = taskFiles.flatMap(({ tasks }) => tasks);
  const checks = taskFiles.flatMap((file) => checksIn(file, everyTask, ci));
  return {
    read: [...taskFiles.map(({ file }) => file), ...files.read],
    checks: listedOnce([...checks, ...toolChecks(ci)]),
    leftOut: [
      ...new Set(taskFiles.flatMap((file) => leftOutOf(file, everyTask))),
    ],
  };
}
