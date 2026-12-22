import { describe, expect, it } from 'vitest';
import { describesBug, isTestFile, testChecks } from './bug-fix';

describe('bug fixes', () => {
  it.each([
    ['Yen amounts are wrong on the invoices page', true],
    ['The export button does not work', true],
    ["TypeError: Cannot read properties of null (reading 'taxId')", true],
    ['GitHub issue #412: Fix yen amounts', true],
    ['Add an export menu with CSV and PDF', false],
    ['Add a prefix to every invoice number', false],
    [`Add a CSV import. ${'More detail. '.repeat(40)} Fix the typo.`, false],
  ])('reads "%s"', (request, isBug) => {
    expect(describesBug(request)).toBe(isBug);
  });

  it('knows a test file by its path', () => {
    const tests = [
      'src/money/format.test.ts',
      'src/__tests__/money.js',
      'src/__snapshots__/menu.test.tsx.snap',
      'e2e/checkout.spec.ts',
      'tests/test_money.py',
      'app/test_money.py',
      'pkg/money_test.go',
      'src/MoneyTest.java',
    ];
    expect(tests.filter((file) => !isTestFile(file))).toEqual([]);
    const code = ['src/latest.ts', 'src/contest/index.ts', 'src/testimony.ts'];
    expect(code.filter(isTestFile)).toEqual([]);
  });

  it('picks the checks of a task that run tests', () => {
    const check = (name: string, run: string) =>
      ({ name, run, when: 'each-task' }) as const;
    const checks = [
      check('types', 'tsc'),
      check('lint', 'npx eslint@latest .'),
      check('unit', 'npm test'),
      check('go', 'go test ./...'),
      check('Tests', 'make verify'),
      { name: 'e2e', run: 'npm run test:e2e', when: 'before-pr' } as const,
    ];
    expect(testChecks(checks).map(({ name }) => name)).toEqual([
      'unit',
      'go',
      'Tests',
    ]);
  });
});
