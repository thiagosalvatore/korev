import { useMemo, useState } from 'react';
import { Button, IconButton } from '../../../design-system';
import type { DiffComment } from '../../../shared/comments';
import type { FilePatch } from '../../../shared/explainer';
import type { PullRequestDetails } from '../../../shared/model';
import {
  placeDrafts,
  prReview,
  type PlacedDrafts,
  type ReviewVerdict,
} from '../../../shared/pr-review';
import { api } from '../../bridge';
import { reportFailure, reportSendError, toast } from '../../ui/toast';
import { setUi, useUi } from '../../ui-store';

const NO_DRAFTS: DiffComment[] = [];

const POSTED: Record<ReviewVerdict, string> = {
  COMMENT: 'Posted your comments',
  REQUEST_CHANGES: 'Asked for changes',
  APPROVE: 'Approved',
};

export function usePlacedDrafts(
  pr: PullRequestDetails | null,
  files: FilePatch[],
): PlacedDrafts {
  const drafts = useUi((ui) => ui.prDrafts[pr?.url ?? ''] ?? NO_DRAFTS);
  const unread = Boolean(pr?.patchError);
  return useMemo(
    () => (unread ? { onLines: drafts, lost: [] } : placeDrafts(drafts, files)),
    [drafts, files, unread],
  );
}

export function addDraft(url: string, draft: DiffComment) {
  setUi(({ prDrafts }) => ({
    prDrafts: { ...prDrafts, [url]: [...(prDrafts[url] ?? []), draft] },
  }));
}

export function deleteDrafts(url: string, ids: string[]) {
  setUi(({ prDrafts: { [url]: drafts = [], ...others } }) => {
    const rest = drafts.filter(({ id }) => !ids.includes(id));
    return { prDrafts: rest.length ? { ...others, [url]: rest } : others };
  });
}

export function draftCount(count: number): string {
  return `${count} ${count === 1 ? 'comment' : 'comments'}`;
}

export function LostDrafts({
  url,
  lost,
}: {
  url: string;
  lost: DiffComment[];
}) {
  if (!lost.length) return null;
  return (
    <section aria-label="Comments on changed lines" className="p-2.5">
      <p className="m-0 pb-1.5 text-xs text-fg-3">
        The code of these comments changed. Korev posts them in the text of your
        review.
      </p>
      {lost.map((draft) => (
        <div
          key={draft.id}
          className="flex items-start gap-1 text-sm text-fg-1"
        >
          <span className="min-w-0 flex-1 break-words">
            <span className="font-mono text-xs text-fg-3">{draft.file}</span>
            <br />
            {draft.body}
          </span>
          <IconButton
            icon="x"
            label="Delete comment"
            size="sm"
            onClick={() => deleteDrafts(url, [draft.id])}
          />
        </div>
      ))}
    </section>
  );
}

export function ReviewButtons({
  pr,
  drafts,
  writing,
  onRefresh,
}: {
  pr: PullRequestDetails;
  drafts: PlacedDrafts;
  writing: boolean;
  onRefresh: () => Promise<void>;
}) {
  const [posting, setPosting] = useState(false);
  const sent = [...drafts.onLines, ...drafts.lost];
  const post = async (verdict: ReviewVerdict) => {
    setPosting(true);
    const posted = await api
      .postPrReview(pr.repoId, pr.number, prReview(verdict, pr, drafts))
      .then(reportFailure, reportSendError);
    if (posted) {
      deleteDrafts(
        pr.url,
        sent.map(({ id }) => id),
      );
      toast(POSTED[verdict], 'success');
    }
    await onRefresh();
    setPosting(false);
  };
  const canJudge = pr.state === 'OPEN' && !pr.isYours;
  const approved =
    pr.yourReview?.state === 'APPROVED' &&
    pr.yourReview.commitOid === pr.headRefOid;
  const blocked = posting || writing || Boolean(pr.patchError && sent.length);
  return (
    <>
      {sent.length ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={blocked}
          onClick={() => post('COMMENT')}
        >
          Post {draftCount(sent.length)}
        </Button>
      ) : null}
      {canJudge ? (
        <>
          <Button
            size="sm"
            disabled={blocked || !sent.length}
            title={sent.length ? undefined : 'Add a comment first'}
            onClick={() => post('REQUEST_CHANGES')}
          >
            Ask for changes
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={blocked || (approved && !sent.length)}
            onClick={() => post('APPROVE')}
          >
            Approve
            {sent.length ? ` with ${draftCount(sent.length)}` : ''}
          </Button>
        </>
      ) : null}
    </>
  );
}
