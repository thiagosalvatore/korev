import type { TeamCheck } from './teams';

export const FAILS_WITHOUT_FIX = 'The new test fails without the fix';
export const PASSES_WITHOUT_FIX = 'The new test also passes without the fix';
export const ASK_FOR_BETTER_TEST = 'Write a test that fails without the fix.';

const START_OF_REQUEST_CHARS = 400;
const BUG_WORDS =
  /\b(bugs?|fix(es|ed|ing)?|broken|crash(es|ed|ing)?|regression|wrong(ly)?|stopped working|(does|do|did|is|are)(n['’]t| not) work(ing)?)\b/i;
const PASTED_ERROR = /\b\w*(Error|Exception): |^Traceback |^panic: /m;

const TEST_PATHS = [
  /(^|\/)(tests?|specs?|e2e|cypress|testdata|fixtures|__(tests|mocks|fixtures|snapshots)__)\//i,
  /[._-](test|tests|spec|cy)\.\w+(\.snap)?$/i,
  /(^|\/)(test_[^/]+|conftest)\.py$/,
  /[a-z0-9](Test|Tests|Spec)\.\w+$/,
];

const TEST_COMMAND =
  /(?<!@la|\bla)test|\b(rspec|jest|mocha|phpunit|tox|nox|playwright|cypress)\b/i;

const OTHER_CHECK =
  /\b(tsc|typecheck|mypy|pyright|\w*lint|clippy|rubocop|flake8|ruff|biome|prettier|oxfmt|black)\b/i;

function runsTests(command: string): boolean {
  return command
    .split(/&&|\|\||;/)
    .some((part) => TEST_COMMAND.test(part) && !OTHER_CHECK.test(part));
}

export function describesBug(request: string): boolean {
  const start = request.slice(0, START_OF_REQUEST_CHARS);
  return BUG_WORDS.test(start) || PASTED_ERROR.test(start);
}

export function isTestFile(file: string): boolean {
  return TEST_PATHS.some((pattern) => pattern.test(file));
}

export function testChecks(checks: TeamCheck[]): TeamCheck[] {
  return checks.filter(
    ({ name, run, when }) =>
      when === 'each-task' &&
      (runsTests(run) || (/\btests?\b/i.test(name) && !OTHER_CHECK.test(run))),
  );
}
