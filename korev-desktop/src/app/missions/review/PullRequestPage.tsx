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
import { RefreshButton } from '../../PullRequestsPage';
import { useUi } from '../../ui-store';
import { openMission } from '../navigation';
import { Page } from '../Page';
import { FileButton, ReviewLayout } from './ReviewLayout';

const DESCRIPTION = '';

export interface PullRequestPageProps {
  state: AppState;
  repoId: string;
  number: number;
}

function usePullRequest(repoId: string, number: number) {
  const [loaded, setLoaded] = useState<Result<PullRequestDetails> | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    const latest = await api.pullRequest(repoId, number);
    setRefreshing(false);
    setLoaded(latest);
  }, [repoId, number]);
  useEffect(() => void refresh(), [refresh]);
  return { loaded, refreshing, refresh };
}

function AgentReview({
  state,
  pr,
}: {
  state: AppState;
  pr: PullRequestDetails;
}) {
  const [starting, setStarting] = useState(false);
  const review = reviewChatOf(state, pr.url);
  if (!review)
    return (
      <Button
        size="sm"
        icon="bot"
        disabled={starting}
        onClick={async () => {
          setStarting(true);
          await reviewInboxPullRequest(pr);
          setStarting(false);
        }}
      >
        Review with an agent
      </Button>
    );
  const reading = state.runningSessions.includes(review.session.id);
  return (
    <Button size="sm" onClick={() => openAsk(review.id)}>
      {reading ? <LoadingRing size={13} /> : <Icon name="bot" size={13} />}
      {reading ? 'An agent is reading the change' : 'Open the agent’s review'}
    </Button>
  );
}

function CheckOut({ state, pr }: { state: AppState; pr: PullRequestDetails }) {
  const workspace = workspaceOfPr(state, pr.url);
  if (workspace)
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

function FileOfPullRequest({ file }: { file: FilePatch }) {
  const layout = useUi((ui) => ui.diffLayout);
  return (
    <PatchDiff
      change={fileChangeOf(file)}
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
  const files = useMemo(() => changedFiles(pr.patch), [pr.patch]);
  const [selected, setSelected] = useState<string | null>(null);
  const shown =
    selected === DESCRIPTION
      ? undefined
      : (files.find(({ path }) => path === selected) ?? files[0]);
  return (
    <ReviewLayout
      label="Changed files"
      shown={shown?.path ?? DESCRIPTION}
      list={
        <>
          <button
            type="button"
            aria-current={shown ? undefined : 'true'}
            className={cn(
              'flex h-control-md w-full cursor-pointer items-center gap-2 rounded-sm border-0 bg-transparent px-2.5 text-left text-sm text-fg-1 hover:bg-hover',
              !shown && 'bg-active',
            )}
            onClick={() => setSelected(DESCRIPTION)}
          >
            <Icon name="file-text" size={13} className="text-fg-3" />
            Description
          </button>
          {files.map((file) => (
            <FileButton
              key={file.path}
              change={fileChangeOf(file)}
              active={file === shown}
              onClick={() => setSelected(file.path)}
            />
          ))}
        </>
      }
      footer={<OtherActions state={state} pr={pr} />}
    >
      {shown ? <FileOfPullRequest file={shown} /> : <Description pr={pr} />}
    </ReviewLayout>
  );
}

export function PullRequestPage({
  state,
  repoId,
  number,
}: PullRequestPageProps) {
  const { loaded, refreshing, refresh } = usePullRequest(repoId, number);
  const repo = state.repos.find(({ id }) => id === repoId);
  const pr = loaded?.ok ? loaded.value : null;
  return (
    <Page
      title={`#${number} ${pr?.title ?? ''}`}
      beside={
        <span className="flex-none text-xs text-fg-3">
          {[pr?.author, repo?.name].filter(Boolean).join(' · ')}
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
