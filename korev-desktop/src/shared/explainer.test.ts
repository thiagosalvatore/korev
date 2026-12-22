import { describe, expect, it } from 'vitest';
import {
  briefingTrack,
  changedFiles,
  citedPatch,
  findFilePatch,
  stackPatch,
  hunksForChange,
  missionPatch,
  parseExplainer,
  parsePrUrl,
  uncoveredFiles,
  type ExplainerContent,
} from './explainer';

const CONTENT: ExplainerContent = {
  headline: 'Invoices now show the tax line.',
  summary: 'Customers see the tax they pay on each invoice.',
  before: 'The invoice showed one total.',
  after: 'The invoice shows the subtotal, the tax and the total.',
  flow: [{ label: 'Checkout', detail: 'Works out the tax.' }],
  tour: [
    {
      title: 'Work out the tax',
      explanation: 'The checkout adds the tax to the order.',
      why: 'Customers asked to see it.',
      changes: [{ file: 'src/tax.ts', startLine: 2, endLine: 2 }],
    },
  ],
  risks: [
    {
      level: 'high',
      title: 'Rounding',
      explanation: 'The tax rounds per line.',
      file: 'src/tax.ts',
    },
  ],
  questions: ['Which countries were tested?'],
  routine: [{ file: 'package-lock.json', reason: 'Lockfile update.' }],
  glossary: [{ term: 'subtotal', meaning: 'The price before tax.' }],
  briefing: {
    overview: 'Invoices used to show one number. Now they show the tax too.',
    howItWorks: 'When someone checks out, the tax is worked out per line.',
    toOwnIt: 'Rounding happens per line, not per invoice.',
    chapters: [
      {
        focus: 'Edge cases',
        script: 'A zero price still gets a tax line.',
        file: 'src/tax.ts',
      },
    ],
    outro: 'Nothing notable on scalability. Ask which countries were tested.',
  },
};

function reply(json: unknown) {
  return `Here is the explanation.\n\n\`\`\`korev-explainer\n${JSON.stringify(json)}\n\`\`\``;
}

const PATCH = `diff --git a/src/tax.ts b/src/tax.ts
index 1..2 100644
--- a/src/tax.ts
+++ b/src/tax.ts
@@ -1,2 +1,3 @@
 export const rate = 0.2;
+export const tax = (price: number) => price * rate;
 export const total = 1;
@@ -20,2 +21,2 @@
-const old = 1;
+const updated = 1;
 const end = 2;
diff --git a/src/legacy.ts b/src/legacy.ts
deleted file mode 100644
index 3..0
--- a/src/legacy.ts
+++ /dev/null
@@ -1,2 +0,0 @@
-export const legacy = 1;
-export const more = 2;
diff --git a/package-lock.json b/package-lock.json
index 4..5 100644
--- a/package-lock.json
+++ b/package-lock.json
@@ -1 +1 @@
-{}
+{"a":1}
`;

describe('parseExplainer', () => {
  it('reads the block at the end of the reply', () => {
    expect(parseExplainer(reply(CONTENT))).toEqual({
      ok: true,
      value: CONTENT,
    });
  });

  it('reports a reply without the block', () => {
    const parsed = parseExplainer('Done.');
    expect(parsed.ok).toBe(false);
  });

  it('names the field with the wrong shape', () => {
    const parsed = parseExplainer(
      reply({ ...CONTENT, tour: [{ ...CONTENT.tour[0], changes: [{}] }] }),
    );
    expect(parsed).toEqual({
      ok: false,
      message: 'tour[0].changes[0].file must be text',
    });
  });

  it('rejects an explanation without a walkthrough', () => {
    expect(parseExplainer(reply({ ...CONTENT, tour: [] })).ok).toBe(false);
  });

  it('rejects a briefing chapter without a script', () => {
    const briefing = { ...CONTENT.briefing, chapters: [{ focus: 'DRY' }] };
    expect(parseExplainer(reply({ ...CONTENT, briefing }))).toEqual({
      ok: false,
      message: 'briefing.chapters[0].script must be text',
    });
  });

  it('rejects a briefing with an empty overview', () => {
    const briefing = { ...CONTENT.briefing, overview: '  ' };
    expect(parseExplainer(reply({ ...CONTENT, briefing }))).toEqual({
      ok: false,
      message: 'briefing.overview must not be empty',
    });
  });
});

describe('briefingTrack', () => {
  it('plays what the change is and how to own it before the focus areas', () => {
    expect(
      briefingTrack(CONTENT.briefing!).map((track) => track.title),
    ).toEqual([
      'What this PR does',
      'How it works',
      'What you need to know to own it',
      'Edge cases',
      'Wrap-up',
    ]);
  });
});

describe('changedFiles', () => {
  it('lists every file in the diff, deleted ones included', () => {
    expect(
      changedFiles(PATCH).map((file) => [file.path, file.deleted]),
    ).toEqual([
      ['src/tax.ts', false],
      ['src/legacy.ts', true],
      ['package-lock.json', false],
    ]);
  });
});

describe('quoted paths', () => {
  it('drops the tab that git writes after a name with a space', () => {
    const patch =
      'diff --git a/my file.md b/my file.md\n--- a/my file.md\t\n+++ b/my file.md\t\n@@ -1 +1 @@\n-a\n+b';
    expect(changedFiles(patch)[0].path).toBe('my file.md');
  });

  it('reads the names that git writes with escapes', () => {
    const [file] = changedFiles(
      String.raw`diff --git "a/docs/a\303\247\303\243o 100%.md" "b/docs/a\303\247\303\243o 100%.md"
--- "a/docs/a\303\247\303\243o 100%.md"
+++ "b/docs/a\303\247\303\243o 100%.md"
@@ -1 +1 @@
-a
+b "b/x"`,
    );
    expect(file.path).toBe('docs/ação 100%.md');
    expect(file.patch).toContain('+b "b/x"');
  });
});

describe('uncoveredFiles', () => {
  it('lists the changed files that no step or routine entry names', () => {
    expect(uncoveredFiles(CONTENT, PATCH)).toEqual(['src/legacy.ts']);
  });
});

describe('hunksForChange', () => {
  const [tax, legacy] = changedFiles(PATCH);

  it('keeps only the hunks that touch the cited lines', () => {
    const rows = hunksForChange(tax, { file: tax.path, startLine: 2 });
    expect(rows.map((row) => row.code)).toEqual([
      '@@ -1,2 +1,3 @@',
      'export const rate = 0.2;',
      'export const tax = (price: number) => price * rate;',
      'export const total = 1;',
    ]);
  });

  it('keeps every hunk when no lines are cited', () => {
    const rows = hunksForChange(tax, { file: tax.path });
    expect(rows.filter((row) => row.type === 'hunk')).toHaveLength(2);
  });

  it('cites a deleted file by its old line numbers', () => {
    const rows = hunksForChange(legacy, {
      file: legacy.path,
      startLine: 1,
      endLine: 2,
    });
    expect(rows.filter((row) => row.type === 'del')).toHaveLength(2);
  });
});

describe('citedPatch', () => {
  const [tax] = changedFiles(PATCH);

  it('keeps the file header and the hunks that a step talks about', () => {
    const patch = citedPatch(tax, [{ file: tax.path, startLine: 2 }]);
    expect(patch).toContain('+++ b/src/tax.ts');
    expect(patch.match(/^@@ /gm)).toHaveLength(1);
  });

  it('keeps the whole file when the cited lines are not in the diff', () => {
    const patch = citedPatch(tax, [{ file: tax.path, startLine: 900 }]);
    expect(patch).toBe(tax.patch);
  });
});

describe('the parts of a mission', () => {
  it('keeps files with the same path in two repositories apart', () => {
    const files = changedFiles(
      missionPatch([
        { title: 'acme-api: Endpoint', patch: PATCH },
        { title: 'acme-web: Menu', patch: PATCH },
      ]),
    );
    expect(
      files
        .filter((file) => file.path === 'src/tax.ts')
        .map((file) => [file.part, file.patch.trim()]),
    ).toEqual([
      [1, changedFiles(PATCH)[0].patch.trim()],
      [2, changedFiles(PATCH)[0].patch.trim()],
    ]);
  });

  it('finds and counts a file only in the part that names it', () => {
    const patch = missionPatch([
      { title: 'acme-api: Endpoint', patch: PATCH },
      { title: 'acme-web: Menu', patch: PATCH },
    ]);
    expect(
      findFilePatch(changedFiles(patch), 'src/tax.ts', { part: 1 })?.part,
    ).toBe(1);
    const inPartOne = {
      ...CONTENT,
      tour: CONTENT.tour.map((step) => ({ ...step, part: 1 })),
      routine: CONTENT.routine.map((entry) => ({ ...entry, part: 1 })),
    };
    expect(uncoveredFiles(inPartOne, patch)).toEqual([
      'src/legacy.ts (part 1)',
      'src/tax.ts (part 2)',
      'src/legacy.ts (part 2)',
      'package-lock.json (part 2)',
    ]);
  });

  it('reads the part of a step, of a risk and of a routine file', () => {
    const parsed = parseExplainer(
      reply({
        ...CONTENT,
        tour: [{ ...CONTENT.tour[0], part: 2 }],
        risks: [{ level: 'low', title: 'Tax', explanation: 'Check', part: 1 }],
        routine: [{ ...CONTENT.routine[0], part: 2 }],
      }),
    );
    if (!parsed.ok) throw new Error(parsed.message);
    expect(parsed.value.tour[0].part).toBe(2);
    expect(parsed.value.risks[0].part).toBe(1);
    expect(parsed.value.routine[0].part).toBe(2);
  });
});

describe('parsePrUrl', () => {
  it('reads the repository and number of a pull request URL', () => {
    expect(parsePrUrl('https://github.com/acme/web/pull/42/files?w=1')).toEqual(
      { owner: 'acme', repo: 'web', number: 42 },
    );
  });

  it('ignores other URLs', () => {
    expect(parsePrUrl('https://github.com/acme/web/issues/42')).toBeNull();
  });
});

const STACK = stackPatch([
  {
    number: 1,
    title: 'Add the rate',
    patch: PATCH.split('diff --git a/src/legacy.ts')[0],
  },
  {
    number: 2,
    title: 'Use the rate',
    patch: `diff --git a/src/tax.ts b/src/tax.ts
--- a/src/tax.ts
+++ b/src/tax.ts
@@ -2,1 +2,1 @@
-export const tax = (price: number) => price * rate;
+export const tax = (price: number) => Math.round(price * rate);
`,
  },
]);

describe('stacks', () => {
  it('keeps the pull request each file section comes from', () => {
    expect(changedFiles(STACK).map((file) => [file.path, file.pr])).toEqual([
      ['src/tax.ts', 1],
      ['src/tax.ts', 2],
    ]);
  });

  it('finds a file in the pull request a step names, else the top one', () => {
    const files = changedFiles(STACK);
    expect(findFilePatch(files, 'src/tax.ts', { pr: 1 })?.patch).toContain(
      '+export const tax',
    );
    expect(findFilePatch(files, 'src/tax.ts')?.patch).toContain('Math.round');
  });

  it('reads the pull request of each step and what each layer adds', () => {
    const parsed = parseExplainer(
      reply({
        ...CONTENT,
        tour: [{ ...CONTENT.tour[0], pr: 2 }],
        layers: [{ pr: 2, summary: 'Rounds the tax.' }],
      }),
    );
    expect(parsed.ok && parsed.value.tour[0].pr).toBe(2);
    expect(parsed.ok && parsed.value.layers).toEqual([
      { pr: 2, summary: 'Rounds the tax.' },
    ]);
  });
});
