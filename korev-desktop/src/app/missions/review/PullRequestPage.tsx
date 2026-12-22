import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  cn,
  ErrorState,
  Icon,
  LoadingRing,
  Spinner,
} from '../../../design-system';
import type { DiffComment } from '../../../shared/comments';
import {
  changedFiles,
  fileChangeOf,
  type FilePatch,
} from '../../../shared/explainer';
import type {
  AppState,
  FileChange,
  PullRequestDetails,
  Result,
} from '../../../shared/model';
import type { PlacedDrafts } from '../../../shared/pr-review';
import { reviewChatOf, workspaceOfPr } from '../../../shared/workspaces';
import {
  checkOutPullRequest,
  explainPullRequest,
  keepPullRequestReady,
  openAsk,
  reviewInboxPullRequest,
} from '../../actions';
import { api } from '../../bridge';
import { Markdown } from '../../chat/Markdown';
import { readableBody } from '../../comments/PrComments';
import { PatchDiff } from '../../diff/FileDiff';
import { REFRESH_FAILED, RefreshButton } from '../../PullRequestsPage';
import { useUi } from '../../ui-store';
import { openMission } from '../navigation';
import { Page } from '../Page';
import {
  addDraft,
  deleteDrafts,
  draftCount,
  LostDrafts,
  ReviewButtons,
  usePlacedDrafts,
} from './pr-drafts';
import { FileButton, ReviewLayout } from './ReviewLayout';

export interface PullRequestPageProps {
  state: AppState;
  repoId: string;
  number: number;
}

function usePullRequest(repoId: string, number: number) {
  const [loaded, setLoaded] = useState<Result<PullRequestDetails> | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    const latest = await api.pullRequest(repoId, number);
    setRefreshing(false);
    setRefreshError(latest.ok ? null : latest.message);
    setLoaded((shown) => (!latest.ok && shown?.ok ? shown : latest));
  }, [repoId, number]);
  useEffect(() => void refresh(), [refresh]);
  return { loaded, refreshing, refreshError, refresh };
}

function AgentReview({
  state,
  pr,
}: {
  state: AppState;
  pr: PullRequestDetails;
}) {
  const review = reviewChatOf(state, pr.url);
  if (!review)
    return (
      <Button size="sm" icon="bot" onClick={() => reviewInboxPullRequest(pr)}>
        Review with an agent
      </Button>
    );
  const reading = state.runningSessions.includes(review.session.id);
  return (
    <Button size="sm" onClick={() => openAsk(review.id)}>
      {reading ? <LoadingRing size={13} /> : <Icon name="bot" size={13} />}
      {reading ? 'An agent is reading the change' : null}
      {!reading && review.error ? 'The agent failed. Open its chat' : null}
      {!reading && !review.error ? 'Open the agent’s review' : null}
    </Button>
  );
}

function CheckOut({ state, pr }: { state: AppState; pr: PullRequestDetails }) {
  const workspace = workspaceOfPr(state, pr.url);
  if (workspace && !workspace.archivedAt)
    return (
      <Button
        size="sm"
        variant="ghost"
        icon="folder-open"
        onClick={() => openMission(workspace.id)}
      >
        Open its mission
      </Button>
    );
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        icon="git-branch"
        title="Start a mission on the branch of this pull request"
        onClick={() => checkOutPullRequest(pr)}
      >
        Check out
      </Button>
      <Button
        size="sm"
        variant="ghost"
        icon="shield-check"
        title="Check it out, and let an agent fix its conflicts, failing checks and review comments"
        onClick={() => keepPullRequestReady(pr)}
      >
        Keep it ready
      </Button>
    </>
  );
}

function OtherActions({
  state,
  pr,
}: {
  state: AppState;
  pr: PullRequestDetails;
}) {
  return (
    <div className="flex flex-none flex-col items-start gap-1 border-t border-border-1 p-2.5">
      <AgentReview state={state} pr={pr} />
      <Button
        size="sm"
        variant="ghost"
        icon="book-open"
        onClick={() => explainPullRequest(state, pr.repoId, pr.number)}
      >
        Explain this change
      </Button>
      <CheckOut state={state} pr={pr} />
      <Button
        size="sm"
        variant="ghost"
        icon="external-link"
        onClick={() => void api.openExternal(pr.url)}
      >
        Open on GitHub
      </Button>
    </div>
  );
}

function Description({ pr }: { pr: PullRequestDetails }) {
  const body = readableBody(pr.body).trim();
  return (
    <article className="max-w-[760px] px-5 py-4 text-sm select-text">
      {body ? (
        <Markdown text={body} />
      ) : (
        <p className="m-0 text-fg-3">This pull request has no description.</p>
      )}
    </article>
  );
}

const REVIEWED: Partial<Record<string, string>> = {
  APPROVED: 'You approved',
  CHANGES_REQUESTED: 'You asked for changes',
  COMMENTED: 'You commented',
};

function YourReview({
  pr,
  drafts,
}: {
  pr: PullRequestDetails;
  drafts: PlacedDrafts;
}) {
  const count = drafts.onLines.length + drafts.lost.length;
  const review = pr.yourReview;
  const said = review && REVIEWED[review.state];
  const reviewed =
    said && review.commitOid !== pr.headRefOid
      ? `${said}, but the code changed after that`
      : said;
  if (!count && !reviewed) return null;
  return (
    <p className="m-0 px-2.5 pt-3 text-xs text-fg-3">
      {reviewed ? `${reviewed}. ` : ''}
      {count
        ? `You have ${draftCount(count)} not posted. Nobody sees them until you post.`
        : ''}
    </p>
  );
}

function FileOfPullRequest({
  pr,
  file,
  change,
  comments,
  onWriting,
}: {
  pr: PullRequestDetails;
  file: FilePatch;
  change: FileChange;
  comments: DiffComment[];
  onWriting: (writing: boolean) => void;
}) {
  const layout = useUi((ui) => ui.diffLayout);
  return (
    <PatchDiff
      change={change}
      patch={file.patch}
      layout={layout}
      comments={comments}
      reviewThreads={pr.threads.filter(
        ({ path, line }) => path === file.path && line !== null,
      )}
      viewed={false}
      onComment={(draft) => addDraft(pr.url, draft)}
      onDeleteComment={(id) => deleteDrafts(pr.url, [id])}
      onWriting={onWriting}
    />
  );
}

function Changes({
  state,
  pr,
  patches,
  drafts,
  onWriting,
}: {
  state: AppState;
  pr: PullRequestDetails;
  patches: FilePatch[];
  drafts: PlacedDrafts;
  onWriting: (writing: boolean) => void;
}) {
  const files = useMemo(
    () => patches.map((file) => ({ file, change: fileChangeOf(file) })),
    [patches],
  );
  const [onDescription, setOnDescription] = useState(false);
  const [path, setPath] = useState<string | null>(null);
  const shown = onDescription
    ? undefined
    : (files.find(({ file }) => file.path === path) ?? files[0]);
  return (
    <ReviewLayout
      label="Changed files"
      shown={shown ? `file:${shown.file.path}` : 'description'}
      list={
        <>
          <button
            type="button"
            aria-current={shown ? undefined : 'true'}
            className={cn(
              'flex h-control-md w-full cursor-pointer items-center gap-2 rounded-sm border-0 bg-transparent px-2.5 text-left text-sm text-fg-1 hover:bg-hover',
              !shown && 'bg-active',
            )}
            onClick={() => setOnDescription(true)}
          >
            <Icon name="file-text" size={13} className="text-fg-3" />
            Description
          </button>
          {files.map((entry) => (
            <FileButton
              key={entry.file.path}
              change={entry.change}
              active={entry === shown}
              onClick={() => {
                setPath(entry.file.path);
                setOnDescription(false);
              }}
            />
          ))}
          <YourReview pr={pr} drafts={drafts} />
          <LostDrafts url={pr.url} lost={drafts.lost} />
          {pr.patchError ? (
            <p
              role="alert"
              className="m-0 px-2.5 py-1.5 text-sm text-danger-text"
            >
              Korev cannot show the changes: {pr.patchError}
            </p>
          ) : null}
        </>
      }
      footer={<OtherActions state={state} pr={pr} />}
    >
      {shown ? (
        <FileOfPullRequest
          pr={pr}
          comments={drafts.onLines}
          onWriting={onWriting}
          {...shown}
        />
      ) : (
        <Description pr={pr} />
      )}
    </ReviewLayout>
  );
}

export function PullRequestPage({
  state,
  repoId,
  number,
}: PullRequestPageProps) {
  const { loaded, refreshing, refreshError, refresh } = usePullRequest(
    repoId,
    number,
  );
  const repo = state.repos.find(({ id }) => id === repoId);
  const pr = loaded?.ok ? loaded.value : null;
  const patch = pr?.patch ?? '';
  const patches = useMemo(() => changedFiles(patch), [patch]);
  const drafts = usePlacedDrafts(pr, patches);
  const [writing, setWriting] = useState(false);
  return (
    <Page
      title={`#${number} ${pr?.title ?? ''}`}
      beside={
        <span className="flex-none text-xs text-fg-3">
          {[pr?.author, repo?.name].filter(Boolean).join(' · ')}
          {pr && refreshError ? (
            <span title={refreshError}> · {REFRESH_FAILED}</span>
          ) : null}
        </span>
      }
      actions={
        <>
          <RefreshButton
            refreshing={refreshing}
            disabled={writing}
            onRefresh={refresh}
          />
          {pr ? (
            <ReviewButtons
              pr={pr}
              drafts={drafts}
              writing={writing}
              onRefresh={refresh}
            />
          ) : null}
        </>
      }
    >
      {loaded ? null : <Spinner />}
      {loaded && !loaded.ok ? (
        <ErrorState
          title="Korev could not read this pull request"
          detail={loaded.message}
          onRetry={refresh}
          className="pt-[12vh]"
        />
      ) : null}
      {pr ? (
        <Changes
          state={state}
          pr={pr}
          patches={patches}
          drafts={drafts}
          onWriting={setWriting}
        />
      ) : null}
    </Page>
  );
}
