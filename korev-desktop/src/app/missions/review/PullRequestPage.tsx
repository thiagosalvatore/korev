import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  cn,
  ErrorState,
  Icon,
  LoadingRing,
  Spinner,
} from '../../../design-system';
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

function FileOfPullRequest({
  file,
  change,
}: {
  file: FilePatch;
  change: FileChange;
}) {
  const layout = useUi((ui) => ui.diffLayout);
  return (
    <PatchDiff
      change={change}
      patch={file.patch}
      layout={layout}
      comments={[]}
      reviewThreads={[]}
      viewed={false}
      onDeleteComment={() => {}}
    />
  );
}

function Changes({ state, pr }: { state: AppState; pr: PullRequestDetails }) {
  const files = useMemo(
    () =>
      changedFiles(pr.patch).map((file) => ({
        file,
        change: fileChangeOf(file),
      })),
    [pr.patch],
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
      {shown ? <FileOfPullRequest {...shown} /> : <Description pr={pr} />}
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
      actions={<RefreshButton refreshing={refreshing} onRefresh={refresh} />}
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
      {pr ? <Changes state={state} pr={pr} /> : null}
    </Page>
  );
}
