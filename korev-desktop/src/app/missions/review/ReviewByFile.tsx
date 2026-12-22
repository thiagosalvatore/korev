import { useState } from 'react';
import { FileRow, Spinner } from '../../../design-system';
import { tasksFirst } from '../../../shared/merge-order';
import type { Mission } from '../../../shared/missions';
import {
  hasWorktree,
  type AppState,
  type FileChange,
  type Workspace,
} from '../../../shared/model';
import { workspaceLabel } from '../../../shared/workspaces';
import { api } from '../../bridge';
import { usePrThreads } from '../../comments/PrComments';
import { FileDiff } from '../../diff/FileDiff';
import { usePolling } from '../../hooks';
import { useUi } from '../../ui-store';
import { useWorkspaceUi } from './pending-comments';
import { ReviewLayout } from './ReviewLayout';

const REFRESH_MS = 4_000;

interface ChangedWorkspace {
  workspace: Workspace;
  changes: FileChange[];
}

interface MissionChanges {
  changed: ChangedWorkspace[];
  unread: Workspace[];
}

function useMissionChanges(
  state: AppState,
  mission: Mission,
): MissionChanges | null {
  const [changes, setChanges] = useState<Record<
    string,
    FileChange[] | undefined
  > | null>(null);
  const open = tasksFirst(mission).filter(
    ({ id, archivedAt }) => !archivedAt && hasWorktree(state.runtime[id]),
  );
  const ids = open.map(({ id }) => id);
  usePolling(
    () => {
      void Promise.allSettled(
        ids.map(async (id) => ({ [id]: await api.changes(id) })),
      ).then((results) =>
        setChanges((known) =>
          Object.assign(
            { ...known },
            ...results.map((result) =>
              result.status === 'fulfilled' ? result.value : {},
            ),
          ),
        ),
      );
    },
    REFRESH_MS,
    [ids.join(',')],
  );
  if (!changes) return null;
  return {
    changed: open
      .map((workspace) => ({ workspace, changes: changes[workspace.id] ?? [] }))
      .filter((entry) => entry.changes.length),
    unread: open.filter(({ id }) => !changes[id]),
  };
}

function WorkspaceFiles({
  entry: { workspace, changes },
  title,
  shown,
  onSelect,
}: {
  entry: ChangedWorkspace;
  title: string | null;
  shown: FileChange | null;
  onSelect: (change: FileChange) => void;
}) {
  const { viewed } = useWorkspaceUi(workspace.id);
  return (
    <section aria-label={title ?? 'Files'} className="mb-3">
      {title ? (
        <h2 className="m-0 truncate px-2.5 py-1.5 text-xs font-medium text-fg-3">
          {title}
        </h2>
      ) : null}
      {changes.map((change) => (
        <button
          key={change.path}
          type="button"
          aria-label={change.path}
          aria-current={change === shown ? 'true' : undefined}
          className="block w-full border-0 bg-transparent p-0 text-left"
          onClick={() => onSelect(change)}
        >
          <FileRow
            {...change}
            active={change === shown}
            reviewed={Boolean(viewed?.[change.path])}
          />
        </button>
      ))}
    </section>
  );
}

function ShownFile({
  state,
  workspace,
  change,
}: {
  state: AppState;
  workspace: Workspace;
  change: FileChange;
}) {
  const layout = useUi((ui) => ui.diffLayout);
  const { comments, viewed } = useWorkspaceUi(workspace.id);
  const threads = usePrThreads(state, workspace).threads ?? [];
  return (
    <FileDiff
      workspace={workspace}
      change={change}
      range={null}
      agentWorks={workspace.sessions.some(({ id }) =>
        state.runningSessions.includes(id),
      )}
      layout={layout}
      comments={comments}
      reviewThreads={threads.filter(
        ({ path, line }) => path === change.path && line !== null,
      )}
      viewedSignature={viewed?.[change.path] ?? null}
    />
  );
}

export function ReviewByFile({
  state,
  mission,
}: {
  state: AppState;
  mission: Mission;
}) {
  const loaded = useMissionChanges(state, mission);
  const [selected, setSelected] = useState<{
    workspaceId: string;
    path: string;
  } | null>(null);
  if (!loaded) return <Spinner />;
  const { changed, unread } = loaded;
  const repoName = ({ repoId }: Workspace) =>
    state.repos.find(({ id }) => id === repoId)?.name;
  const notRead = unread.map((workspace) => (
    <p
      key={workspace.id}
      role="alert"
      className="m-0 px-2.5 py-1.5 text-sm text-danger-text"
    >
      Korev cannot read the changes in {repoName(workspace)} ·{' '}
      {workspaceLabel(workspace)}.
    </p>
  ));
  if (!changed.length)
    return (
      <div className="p-3">
        {unread.length ? (
          notRead
        ) : (
          <p className="m-0 px-2.5 py-1.5 text-sm text-fg-3">
            This mission has no changes yet.
          </p>
        )}
      </div>
    );
  const entry =
    changed.find(({ workspace }) => workspace.id === selected?.workspaceId) ??
    changed[0];
  const change =
    entry.changes.find(({ path }) => path === selected?.path) ??
    entry.changes[0];
  if (!selected)
    setSelected({ workspaceId: entry.workspace.id, path: change.path });
  const titleOf = (workspace: Workspace) => {
    if (changed.length < 2) return null;
    return `${repoName(workspace)} · ${workspaceLabel(workspace)}`;
  };
  return (
    <ReviewLayout
      state={state}
      mission={mission}
      label="Changed files"
      shown={`${entry.workspace.id}:${change.path}`}
      list={
        <>
          {notRead}
          {changed.map((item) => (
            <WorkspaceFiles
              key={item.workspace.id}
              entry={item}
              title={titleOf(item.workspace)}
              shown={change}
              onSelect={({ path }) =>
                setSelected({ workspaceId: item.workspace.id, path })
              }
            />
          ))}
        </>
      }
    >
      <ShownFile state={state} workspace={entry.workspace} change={change} />
    </ReviewLayout>
  );
}
