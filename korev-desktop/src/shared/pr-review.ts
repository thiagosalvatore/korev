import type { DiffComment } from './comments';
import { parseUnifiedDiff } from './diff';
import { findFilePatch, type FilePatch } from './explainer';

export type ReviewVerdict = 'COMMENT' | 'REQUEST_CHANGES' | 'APPROVE';

export interface PrReview {
  verdict: ReviewVerdict;
  headRefOid: string;
  body: string;
  comments: DiffComment[];
}

export interface PlacedDrafts {
  onLines: DiffComment[];
  lost: DiffComment[];
}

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
  return sameCode.length === 1 ? sameCode[0].newLine : null;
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
  headRefOid: string,
  { onLines, lost }: PlacedDrafts,
): PrReview {
  const lostText = lost.map(
    ({ file, code, body }) => `**${file}** \`${code.trim()}\`\n\n${body}`,
  );
  return {
    verdict,
    headRefOid,
    body: lostText.join('\n\n') || DEFAULT_BODY[verdict],
    comments: onLines,
  };
}
