import { useMemo } from 'react';
import { cn, DiffStat, ErrorState } from '../../design-system';
import { timeAgo } from '../../shared/format';
import { findMission, type Mission } from '../../shared/missions';
import {
  INBOX_GROUPS,
  primaryStatus,
  stackRows,
  type AppState,
  type InboxPullRequest,
  type InboxStatus,
} from '../../shared/model';
import { reviewChatOf, workspaceOfPr } from '../../shared/workspaces';
import {
  INBOX_FAILED,
  InboxFilters,
  InboxSkeleton,
  isFiltering,
  NoMatch,
  REFRESH_FAILED,
  RefreshButton,
  useInbox,
  useMatchingInbox,
} from '../PullRequestsPage';
import { useUi } from '../ui-store';
import { openMission, openMissionPage } from './navigation';
import { Page } from './Page';
import { draftCount } from './review/pr-drafts';

const STACK_INDENT_PX = 18;

const TONE_CLASS: Record<InboxStatus['tone'], string> = {
  neutral: 'text-fg-2',
  success: 'text-success-text',
  warning: 'text-warning-text',
  danger: 'text-danger-text',
};

const EMPTY_TEXT = Object.fromEntries(
  INBOX_GROUPS.map(({ reason, empty }) => [reason, empty]),
);

interface MissionPrs {
  mission: Mission | undefined;
  prs: InboxPullRequest[];
}

export function byMission(
  state: AppState,
  missions: Mission[],
  prs: InboxPullRequest[],
): MissionPrs[] {
  const groups = new Map<string, MissionPrs>();
  for (const pr of prs) {
    const workspace = workspaceOfPr(state, pr.url);
    const mission =
      workspace && !workspace.archivedAt
        ? findMission(missions, workspace.id)
        : undefined;
    const key = mission?.id ?? pr.url;
    const group = groups.get(key) ?? { mission, prs: [] };
    groups.set(key, { mission, prs: [...group.prs, pr] });
  }
  return [...groups.values()].sort((a, b) => a.prs.length - b.prs.length);
}

function reviewStatus(
  state: AppState,
  pr: InboxPullRequest,
  drafts: number,
): InboxStatus {
  if (drafts)
    return { label: `${draftCount(drafts)} not posted`, tone: 'warning' };
  const review = reviewChatOf(state, pr.url);
  if (review && state.runningSessions.includes(review.session.id))
    return { label: 'An agent is reading it', tone: 'neutral' };
  const status = primaryStatus(pr);
  if (status.tone !== 'success') return status;
  if (pr.reviewDecision === 'APPROVED')
    return { label: 'Approved', tone: 'success' };
  if (review?.error) return { label: 'The agent failed', tone: 'danger' };
  return {
    label: review ? 'An agent read it' : 'Needs your review',
    tone: 'neutral',
  };
}

function PullRequestRow({
  state,
  pr,
  when,
  status,
  indent = 0,
  onOpen,
}: {
  state: AppState;
  pr: InboxPullRequest;
  when: string;
  status: InboxStatus;
  indent?: number;
  onOpen: () => void;
}) {
  const repo = state.repos.find(({ id }) => id === pr.repoId);
  return (
    <li className="border-b border-border-1 last:border-b-0">
      <button
        type="button"
        aria-label={`#${pr.number} ${pr.title}`}
        className="grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_170px_170px] items-center gap-4 rounded-md border-0 bg-transparent px-2 py-2.5 text-left text-sm text-fg-2 hover:bg-hover lg:grid-cols-[minmax(0,1fr)_130px_90px_190px_170px]"
        onClick={onOpen}
      >
        <span
          className="flex min-w-0 items-baseline gap-2"
          style={{ paddingLeft: indent }}
        >
          <span className="flex-none font-mono text-xs text-fg-3">
            #{pr.number}
          </span>
          <span className="truncate font-medium text-fg-1">{pr.title}</span>
        </span>
        <span className="truncate max-lg:hidden">{repo?.name}</span>
        <span className="max-lg:hidden">
          <DiffStat
            additions={pr.additions ?? 0}
            deletions={pr.deletions ?? 0}
            showBar={false}
          />
        </span>
        <span className="truncate">{when}</span>
        <span className={cn('truncate text-right', TONE_CLASS[status.tone])}>
          {status.label}
        </span>
      </button>
    </li>
  );
}

function openPullRequest({ repoId, number }: InboxPullRequest) {
  openMissionPage({ kind: 'pull-request', repoId, number });
}

function Theirs({ state, prs }: { state: AppState; prs: InboxPullRequest[] }) {
  const drafts = useUi((ui) => ui.prDrafts);
  return (
    <ul className="m-0 list-none p-0">
      {prs.map((pr) => (
        <PullRequestRow
          key={pr.url}
          state={state}
          pr={pr}
          when={`${pr.author} · ${timeAgo(pr.updatedAt)}`}
          status={reviewStatus(state, pr, drafts[pr.url]?.length ?? 0)}
          onOpen={() => openPullRequest(pr)}
        />
      ))}
    </ul>
  );
}

function YoursOfMission({
  state,
  group: { mission, prs },
}: {
  state: AppState;
  group: MissionPrs;
}) {
  return (
    <>
      {mission && prs.length > 1 ? (
        <h3 className="m-0 px-2 pt-3.5 pb-1 text-sm font-medium text-fg-2">
          {mission.title}
        </h3>
      ) : null}
      <ul
        aria-label={mission?.title}
        className="m-0 list-none border-b border-border-1 p-0 last:border-b-0"
      >
        {stackRows(prs).map(({ pr, depth }) => (
          <PullRequestRow
            key={pr.url}
            state={state}
            pr={pr}
            when={timeAgo(pr.updatedAt)}
            status={primaryStatus(pr)}
            indent={depth * STACK_INDENT_PX}
            onOpen={() =>
              mission ? openMission(mission.id) : openPullRequest(pr)
            }
          />
        ))}
      </ul>
    </>
  );
}

function Inbox({
  state,
  missions,
  prs,
}: {
  state: AppState;
  missions: Mission[];
  prs: InboxPullRequest[];
}) {
  const filtering = isFiltering(useUi((ui) => ui.prFilter));
  const theirs = prs.filter(({ reason }) => reason === 'review-requested');
  const yours = useMemo(
    () =>
      byMission(
        state,
        missions,
        prs.filter(({ reason }) => reason === 'authored'),
      ),
    [state, missions, prs],
  );
  if (filtering && !prs.length) return <NoMatch />;
  const empty = (reason: InboxPullRequest['reason']) => (
    <p className="m-0 px-2 py-2.5 text-sm text-fg-3">
      {filtering ? 'None match these filters.' : EMPTY_TEXT[reason]}
    </p>
  );
  return (
    <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-8 px-5 pb-8">
      <section aria-label="From your teammates">
        <h2 className="m-0 px-2 pb-1 type-h3 text-fg-1">From your teammates</h2>
        {theirs.length ? (
          <Theirs state={state} prs={theirs} />
        ) : (
          empty('review-requested')
        )}
      </section>
      <section aria-label="Yours">
        <h2 className="m-0 px-2 pb-1 type-h3 text-fg-1">Yours</h2>
        {yours.map((group) => (
          <YoursOfMission
            key={group.mission?.id ?? group.prs[0].url}
            state={state}
            group={group}
          />
        ))}
        {yours.length ? null : empty('authored')}
      </section>
    </div>
  );
}

export function PullRequestsPage({
  state,
  missions,
}: {
  state: AppState;
  missions: Mission[];
}) {
  const { inbox, refresh, refreshing, refreshError } = useInbox();
  const matching = useMatchingInbox(state, inbox);
  return (
    <Page
      title="Pull requests"
      beside={
        refreshError && inbox?.ok ? (
          <span className="text-xs text-fg-3" title={refreshError}>
            {REFRESH_FAILED}
          </span>
        ) : null
      }
      actions={<RefreshButton refreshing={refreshing} onRefresh={refresh} />}
    >
      <div className="min-h-0 flex-1 overflow-y-auto">
        {inbox?.ok ? (
          <>
            <div className="mx-auto flex w-full max-w-[1080px] items-center gap-2 px-5 py-4">
              <InboxFilters state={state} prs={inbox.value} />
            </div>
            <Inbox state={state} missions={missions} prs={matching} />
          </>
        ) : null}
        {inbox && !inbox.ok ? (
          <ErrorState
            title={INBOX_FAILED}
            detail={inbox.message}
            onRetry={refresh}
            className="pt-[12vh]"
          />
        ) : null}
        {inbox ? null : <InboxSkeleton />}
      </div>
    </Page>
  );
}
