import { useEffect, useState } from 'react';
import { Button, cn, Dialog, Icon, LoadingRing } from '../../../design-system';
import { timeAgo } from '../../../shared/format';
import type { AppState, Result } from '../../../shared/model';
import type {
  SyncConflict,
  SyncSide,
  TeamSync,
} from '../../../shared/team-sync';
import { api } from '../../bridge';
import { reportFailure } from '../../ui/toast';

const NEW_REPO = 'korev-teams';
const PULLS =
  'Korev keeps your personal teams in a private repository of yours. It pulls when it starts and every 10 minutes, and pushes when you save. It uses your gh sign-in.';
const FIRST_SYNC =
  'Korev puts your teams in the teams folder and brings in the teams that are there. Nothing else in the repository changes. If a team is different on both sides, Korev asks you.';
const STOPPING =
  'When you stop, your teams stay on this Mac and on GitHub. Korev only stops the sync.';

function SyncStatus({ sync }: { sync: TeamSync }) {
  if (sync.problem)
    return (
      <span className="flex min-w-0 items-center gap-1.5 text-danger-text">
        <Icon name="triangle-alert" size={12} className="flex-none" />
        <span className="min-w-0">Not syncing: {sync.problem}</span>
      </span>
    );
  if (!sync.syncedAt) return <span>Syncing with {sync.repo}</span>;
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <Icon name="check" size={12} className="flex-none text-success-text" />
      <span className="truncate">
        Synced {timeAgo(sync.syncedAt)} with {sync.repo}
      </span>
    </span>
  );
}

function RepoChoice({
  name,
  note,
  picked,
  onPick,
}: {
  name: string;
  note: string;
  picked: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={picked}
      aria-label={name}
      className={cn(
        'flex w-full cursor-pointer items-center gap-2.5 rounded-sm border bg-transparent px-3 py-2 text-left text-sm text-fg-1 hover:bg-hover',
        picked ? 'border-accent-border' : 'border-border-1',
      )}
      onClick={onPick}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{name}</span>
        <span className="block text-xs text-fg-3">{note}</span>
      </span>
      {picked ? (
        <Icon name="check" size={14} className="flex-none text-accent-text" />
      ) : null}
    </button>
  );
}

function useSyncRepos(): Result<string[]> | null {
  const [repos, setRepos] = useState<Result<string[]> | null>(null);
  useEffect(() => {
    void api.teamSyncRepos().then(setRepos);
  }, []);
  return repos;
}

function repoNote(name: string, sync: TeamSync | undefined): string {
  return name === sync?.repo ? 'Private · syncing now' : 'Private';
}

function SyncDialog({
  sync,
  onClose,
}: {
  sync: TeamSync | undefined;
  onClose: () => void;
}) {
  const repos = useSyncRepos();
  const [picked, setPicked] = useState<string | null>(sync?.repo ?? null);
  const names = repos?.ok ? repos.value : [];
  const hasNewRepo = names.some((name) => name.endsWith(`/${NEW_REPO}`));
  const isCurrent = sync !== undefined && picked === sync.repo;
  const start = async () => {
    if (reportFailure(await api.startTeamSync(picked))) onClose();
  };
  const stop = async () => {
    await api.stopTeamSync();
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title="Sync your teams with GitHub"
      description={PULLS}
      footer={
        <>
          {sync ? (
            <Button variant="ghost" className="mr-auto" onClick={stop}>
              Stop syncing
            </Button>
          ) : null}
          <Button onClick={onClose}>{isCurrent ? 'Close' : 'Cancel'}</Button>
          {isCurrent ? null : (
            <Button
              variant="primary"
              disabled={!repos?.ok || (picked === null && hasNewRepo)}
              onClick={start}
            >
              {sync ? 'Switch repository' : 'Start syncing'}
            </Button>
          )}
        </>
      }
    >
      {repos ? null : <LoadingRing size={16} />}
      {repos && !repos.ok ? (
        <p role="alert" className="m-0 text-sm text-danger-text">
          {repos.message}
        </p>
      ) : null}
      {repos?.ok ? (
        <div
          role="radiogroup"
          aria-label="Repository"
          className="flex max-h-[34vh] flex-col gap-1.5 overflow-y-auto"
        >
          {hasNewRepo ? null : (
            <RepoChoice
              name={`Create ${NEW_REPO}`}
              note="New private repository"
              picked={picked === null}
              onPick={() => setPicked(null)}
            />
          )}
          {names.map((name) => (
            <RepoChoice
              key={name}
              name={name}
              note={repoNote(name, sync)}
              picked={picked === name}
              onPick={() => setPicked(name)}
            />
          ))}
        </div>
      ) : null}
      <p className="mt-3 mb-0 text-xs text-fg-3">
        {isCurrent ? STOPPING : FIRST_SYNC}
      </p>
    </Dialog>
  );
}

function conflictText({ file, mine, github }: SyncConflict) {
  if (!mine)
    return {
      text: `You deleted ${file}, and it changed on GitHub.`,
      keepMine: 'Delete it there too',
      useGithub: 'Get it back',
    };
  if (!github)
    return {
      text: `You changed ${file}, and it was deleted on GitHub.`,
      keepMine: 'Keep mine',
      useGithub: 'Delete mine',
    };
  return {
    text: `${file} changed on this Mac and on GitHub.`,
    keepMine: 'Keep mine',
    useGithub: 'Use the one from GitHub',
  };
}

function Conflict({ conflict }: { conflict: SyncConflict }) {
  const { text, keepMine, useGithub } = conflictText(conflict);
  const choose = async (keep: SyncSide) =>
    reportFailure(await api.chooseSyncedTeam(conflict.file, keep));
  return (
    <div
      role="alert"
      className="mb-3 flex flex-wrap items-center gap-2.5 rounded-lg bg-surface px-3.5 py-2.5 text-sm"
    >
      <Icon
        name="triangle-alert"
        size={14}
        className="flex-none text-warning-text"
      />
      <span className="min-w-60 flex-1 text-fg-1">
        {text} Korev changed neither.
      </span>
      <Button size="sm" onClick={() => choose('mine')}>
        {keepMine}
      </Button>
      <Button size="sm" onClick={() => choose('github')}>
        {useGithub}
      </Button>
    </div>
  );
}

export function SyncConflicts({ state }: { state: AppState }) {
  return (state.teamSync?.conflicts ?? []).map((conflict) => (
    <Conflict key={conflict.file} conflict={conflict} />
  ));
}

export function SyncLine({ state }: { state: AppState }) {
  const [open, setOpen] = useState(false);
  const { teamSync } = state;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-fg-3">
      {teamSync ? <SyncStatus sync={teamSync} /> : 'Only on this Mac'}
      {teamSync ? (
        <Button size="sm" variant="ghost" onClick={() => api.syncTeams()}>
          Sync now
        </Button>
      ) : null}
      <Button
        size="sm"
        variant={teamSync ? 'ghost' : 'secondary'}
        onClick={() => setOpen(true)}
      >
        {teamSync ? 'Sync settings' : 'Sync with GitHub'}
      </Button>
      {open ? (
        <SyncDialog sync={teamSync} onClose={() => setOpen(false)} />
      ) : null}
    </div>
  );
}
