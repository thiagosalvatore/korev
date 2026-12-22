import { expect, it } from 'vitest';
import { changedFiles } from './explainer';
import { placeDrafts, prReview } from './pr-review';

const draft = (line: number, code: string, body = 'Why?') => ({
  id: code,
  file: 'a.ts',
  line,
  code,
  body,
});

const files = (...lines: string[]) =>
  changedFiles(
    `diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1,${lines.length} @@\n${lines.map((line) => `+${line}`).join('\n')}`,
  );

it('moves a draft with its line, but not a draft on code that says little', () => {
  const drafts = [draft(1, 'const limit = 1;'), draft(2, '}')];
  const placed = placeDrafts(
    drafts,
    files('import x;', 'const limit = 1;', '{', '}'),
  );
  expect(placed.onLines).toEqual([{ ...drafts[0], line: 2 }]);
  expect(placed.lost).toEqual([drafts[1]]);
});

it('puts a comment whose line is gone in the text of the review', () => {
  const placed = placeDrafts([draft(1, 'gone();')], files('kept();'));
  const review = prReview(
    'REQUEST_CHANGES',
    { headRefOid: 'abc', yourReview: null },
    placed,
  );
  expect(review.comments).toEqual([]);
  expect(review.body).toBe('**a.ts** `gone();`\n\nWhy?');
});
