import type { DiffComment } from './comments';
import { parseUnifiedDiff } from './diff';
import { findFilePatch, type FilePatch } from './explainer';
import type { PullRequestDetails } from './model';

export type ReviewVerdict = 'COMMENT' | 'REQUEST_CHANGES' | 'APPROVE';

export interface PrReview {
  verdict: ReviewVerdict;
  headRefOid: string;
  previousReviewId: string | null;
  body: string;
  comments: DiffComment[];
}

export interface PlacedDrafts {
  onLines: DiffComment[];
  lost: DiffComment[];
}

const DISTINCT_CODE_CHARS = 15;

const DEFAULT_BODY: Record<ReviewVerdict, string> = {
  COMMENT: '',
  REQUEST_CHANGES: 'Please look at my comments.',
  APPROVE: '',
};

function lineOf(draft: DiffComment, files: FilePatch[]): number | null {
  const file = findFilePatch(files, draft.file);
  const sameCode = parseUnifiedDiff(file?.patch ?? '').filter(
    ({ newLine, code, type }) =>
      newLine !== null && type !== 'hunk' && code === draft.code,
  );
  if (sameCode.some(({ newLine }) => newLine === draft.line)) return draft.line;
  const isDistinct = draft.code.trim().length >= DISTINCT_CODE_CHARS;
  return isDistinct && sameCode.length === 1 ? sameCode[0].newLine : null;
}

export function placeDrafts(
  drafts: DiffComment[],
  files: FilePatch[],
): PlacedDrafts {
  const placed: PlacedDrafts = { onLines: [], lost: [] };
  for (const draft of drafts) {
    const line = lineOf(draft, files);
    if (line === null) placed.lost.push(draft);
    else placed.onLines.push({ ...draft, line });
  }
  return placed;
}

export function prReview(
  verdict: ReviewVerdict,
  {
    headRefOid,
    yourReview,
  }: Pick<PullRequestDetails, 'headRefOid' | 'yourReview'>,
  { onLines, lost }: PlacedDrafts,
): PrReview {
  const lostText = lost.map(
    ({ file, code, body }) => `**${file}** \`${code.trim()}\`\n\n${body}`,
  );
  return {
    verdict,
    headRefOid,
    previousReviewId: yourReview?.id ?? null,
    body: lostText.join('\n\n') || DEFAULT_BODY[verdict],
    comments: onLines,
  };
}
