import { useEffect, useState, type ReactNode } from 'react';
import { Button, Dialog, Icon, LoadingRing } from '../../../design-system';
import {
  canMergeMission,
  mergePlan,
  missionMergeHolder,
} from '../../../shared/merge-order';
import { findMission, type Mission } from '../../../shared/missions';
import type { AppState, MergingPr, Repo } from '../../../shared/model';
import { api } from '../../bridge';
import { RepoAvatar } from '../../RepoAvatar';
import { Banner } from '../../ui/Banner';
import { reportFailure } from '../../ui/toast';
import { setUi, useUi } from '../../ui-store';
import { usePendingComments } from './pending-comments';

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? '' : 's'}`;

export function mergeLabel(count: number): string {
  return count > 1 ? `Merge ${count}` : 'Merge';
}

function StateIcon({ state }: { state: MergingPr['state'] }) {
  if (state === 'merged')
    return <Icon name="git-merge" size={14} className="text-success-text" />;
  if (state === 'waiting')
    return <Icon name="git-pull-request" size={14} className="text-fg-3" />;
  return <LoadingRing size={14} className="text-running" />;
}

const STATE_LABELS: Record<MergingPr['state'], string> = {
  waiting: '',
  merging: 'Merging',
  queued: 'In the merge queue',
  merged: 'Merged',
};

function byRepo(prs: MergingPr[]): MergingPr[][] {
  const groups: MergingPr[][] = [];
  for (const pr of prs) {
    if (groups.at(-1)?.[0].repoId === pr.repoId) groups.at(-1)!.push(pr);
    else groups.push([pr]);
  }
  return groups;
}

function MergeList({ prs, repos }: { prs: MergingPr[]; repos: Repo[] }) {
  return (
    <ol
      aria-label="Merge order"
      className="m-0 flex list-none flex-col gap-3 p-0"
    >
      {byRepo(prs).map((group) => {
        const repo = repos.find(({ id }) => id === group[0].repoId);
        return (
          <li key={group[0].url}>
            {repo ? (
              <div className="mb-1 flex items-center gap-2 text-xs font-medium text-fg-2">
                <RepoAvatar repo={repo} size="sm" />
                {repo.name}
              </div>
            ) : null}
            {group.map((pr) => (
              <div
                key={pr.url}
                className="flex h-7 items-center gap-2 pl-6 text-sm text-fg-1"
              >
                <StateIcon state={pr.state} />
                <span className="font-mono text-xs text-fg-3">
                  #{pr.number}
                </span>
                <span className="min-w-0 flex-1 truncate">{pr.title}</span>
                <span className="flex-none text-xs text-fg-3">
                  {STATE_LABELS[pr.state]}
                </span>
              </div>
            ))}
          </li>
        );
      })}
    </ol>
  );
}

function warningsOf(mission: Mission): string[] {
  return mission.workspaces
    .filter(({ archivedAt }) => !archivedAt)
    .flatMap(({ checkRuns }) => checkRuns ?? [])
    .filter(({ state }) => state === 'warned')
    .map(({ name }) => name);
}

function UnsentComments({ mission }: { mission: Mission }) {
  const count = usePendingComments(mission).flatMap(
    ({ comments }) => comments,
  ).length;
  if (!count) return null;
  return (
    <WarningLine>
      <b className="font-semibold text-fg-1">
        {plural(count, 'comment')} not sent.
      </b>{' '}
      The agents do not know about {count === 1 ? 'it' : 'them'} yet.
    </WarningLine>
  );
}

function WarningLine({ children }: { children: ReactNode }) {
  return (
    <p className="m-0 flex items-start gap-2 text-sm text-fg-2">
      <Icon
        name="triangle-alert"
        size={15}
        className="mt-0.5 text-warning-text"
      />
      <span>{children}</span>
    </p>
  );
}

function Warnings({ mission }: { mission: Mission }) {
  const warnings = warningsOf(mission);
  if (!warnings.length) return null;
  return (
    <WarningLine>
      <b className="font-semibold text-fg-1">
        {plural(warnings.length, 'warning')}:
      </b>{' '}
      {warnings.join(', ')}. You can still merge.
    </WarningLine>
  );
}

function titleOf(running: boolean, stopped: boolean, prs: MergingPr[]): string {
  if (running) return 'Merging';
  if (stopped) return 'The merge stopped';
  if (prs.length === 1) return `Merge #${prs[0].number}`;
  return `Merge ${plural(prs.length, 'pull request')}`;
}

function descriptionOf(count: number, stopped: boolean): string {
  if (stopped)
    return 'What already merged stays merged. Korev goes on only when you say so.';
  if (count > 1)
    return 'Korev merges them in this order. If one fails, it stops there and tells you.';
  return 'Korev checks it once more before it merges.';
}

function MergeDialog({
  state,
  mission,
  onClose,
  onRefused,
}: {
  state: AppState;
  mission: Mission;
  onClose: () => void;
  onRefused: () => void;
}) {
  const merge = missionMergeHolder(mission)?.merge ?? null;
  const running = Boolean(merge && !merge.stoppedAt);
  const stopped = Boolean(merge?.stoppedAt);
  // Frozen while the dialog is open: what you read is what you confirm.
  const [plan] = useState(() => mergePlan(state, mission));
  const merged = merge?.prs.filter((pr) => pr.state === 'merged') ?? [];
  const shown = running ? merge!.prs : [...merged, ...plan.ready];
  const left = plan.ready.length;

  const confirm = async () => {
    const started = await api.mergeMission(mission.id, plan.ready);
    if (reportFailure(started)) return onClose();
    onRefused();
  };
  const leaveTheRest = async () => {
    await api.stopMissionMerge(mission.id);
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={titleOf(running, stopped, plan.ready)}
      description={descriptionOf(shown.length, stopped)}
      footer={
        running ? (
          <>
            <Button
              variant="ghost"
              onClick={() => api.stopMissionMerge(mission.id)}
            >
              Stop after this one
            </Button>
            <Button onClick={onClose}>Close</Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={stopped ? leaveTheRest : onClose}>
              {stopped ? 'Leave the rest open' : 'Cancel'}
            </Button>
            <Button variant="primary" disabled={!left} onClick={confirm}>
              {stopped ? 'Merge the rest' : mergeLabel(left)}
            </Button>
          </>
        )
      }
    >
      <div className="flex max-h-[50vh] flex-col gap-3.5 overflow-y-auto">
        {stopped && merge?.error ? (
          <Banner tone="danger" icon={<Icon name="circle-alert" size={15} />}>
            {merge.error}
          </Banner>
        ) : null}
        <MergeList prs={shown} repos={state.repos} />
        {!running && plan.notReady.length ? (
          <section className="text-sm text-fg-2">
            <h3 className="m-0 mb-1 text-xs font-medium text-fg-3">
              These stay open
            </h3>
            {plan.notReady.map(({ pr, why }) => (
              <div key={pr.url} className="flex h-7 items-center gap-2">
                <span className="font-mono text-xs text-fg-3">
                  #{pr.number}
                </span>
                <span className="min-w-0 flex-1 truncate">{pr.title}</span>
                <span className="flex-none text-xs text-fg-3">{why}</span>
              </div>
            ))}
          </section>
        ) : null}
        <Warnings mission={mission} />
        <UnsentComments mission={mission} />
      </div>
    </Dialog>
  );
}

export function openMergeDialog(missionId: string) {
  setUi({ mergeDialog: missionId });
}

const closeMergeDialog = () => setUi({ mergeDialog: null });

export function OpenMergeDialog({
  state,
  missions,
}: {
  state: AppState;
  missions: Mission[];
}) {
  const missionId = useUi((ui) => ui.mergeDialog);
  const [refusals, setRefusals] = useState(0);
  const mission = missionId ? findMission(missions, missionId) : undefined;
  const canMerge = mission !== undefined && canMergeMission(mission);
  useEffect(() => {
    if (missionId && !canMerge) closeMergeDialog();
  }, [missionId, canMerge]);
  if (!mission || !canMerge) return null;
  const merge = missionMergeHolder(mission)?.merge;
  return (
    <MergeDialog
      key={`${refusals}:${merge ? (merge.stoppedAt ?? 'running') : 'new'}`}
      state={state}
      mission={mission}
      onClose={closeMergeDialog}
      onRefused={() => setRefusals((count) => count + 1)}
    />
  );
}
