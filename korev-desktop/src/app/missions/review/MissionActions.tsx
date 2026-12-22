import { Button, Icon, LoadingRing } from '../../../design-system';
import { mergePlan, missionMergeHolder } from '../../../shared/merge-order';
import type { Mission, MissionStatus } from '../../../shared/missions';
import {
  primaryPr,
  type AppState,
  type MissionMerge,
  type Workspace,
} from '../../../shared/model';
import { hasDiff, loadingPrUrls } from '../../../shared/workspaces';
import { archiveWorkspace, createPr } from '../../actions';
import { useUi } from '../../ui-store';
import { nextAction } from '../../WorkspaceHeader';
import { openMissionPage } from '../navigation';
import { mergeLabel, openMergeDialog } from './MergeDialog';

const NOT_TO_REVIEW: ReadonlySet<MissionStatus> = new Set([
  'working',
  'merged',
]);

export interface MissionActionsProps {
  state: AppState;
  mission: Mission;
}

function isInterrupted({ pause }: Mission): boolean {
  return pause !== null && pause.by !== 'stopped-at-limit';
}

function MergeProgress({
  merge,
  onOpen,
}: {
  merge: MissionMerge;
  onOpen: () => void;
}) {
  const done = merge.prs.filter(({ state }) => state === 'merged').length;
  if (merge.stoppedAt)
    return (
      <Button size="sm" variant="danger" icon="circle-alert" onClick={onOpen}>
        Merge stopped at {done} of {merge.prs.length}
      </Button>
    );
  return (
    <Button size="sm" onClick={onOpen}>
      <LoadingRing size={13} />
      Merged {done} of {merge.prs.length}
    </Button>
  );
}

function withoutPullRequest(state: AppState, workspace: Workspace): boolean {
  const runtime = state.runtime[workspace.id];
  return (
    runtime?.status === 'idle' &&
    (workspace.workflow?.stage ?? 'idle') === 'idle' &&
    hasDiff(runtime) &&
    !primaryPr(workspace, runtime) &&
    !loadingPrUrls(workspace, runtime).length
  );
}

function CreatePullRequests({
  state,
  workspaces,
}: {
  state: AppState;
  workspaces: Workspace[];
}) {
  return (
    <Button
      size="sm"
      variant="primary"
      icon="git-pull-request-arrow"
      onClick={() =>
        Promise.all(workspaces.map((workspace) => createPr(state, workspace)))
      }
    >
      {workspaces.length > 1
        ? `Create ${workspaces.length} pull requests`
        : 'Create pull request'}
    </Button>
  );
}

function NextStep({
  state,
  mission,
  onMerge,
}: MissionActionsProps & { onMerge: () => void }) {
  const open = mission.workspaces.filter(({ archivedAt }) => !archivedAt);
  if (mission.status === 'merged')
    return (
      <Button
        size="sm"
        icon="archive"
        onClick={async () => {
          for (const workspace of open)
            await archiveWorkspace(state, workspace);
        }}
      >
        Archive
      </Button>
    );
  if (mission.status === 'ready-to-merge')
    return (
      <Button size="sm" variant="primary" icon="git-merge" onClick={onMerge}>
        {mergeLabel(mergePlan(state, mission).ready.length)}
      </Button>
    );
  if (mission.status === 'working' || mission.pause) return null;
  const missing = open.filter((workspace) =>
    withoutPullRequest(state, workspace),
  );
  if (missing.length)
    return <CreatePullRequests state={state} workspaces={missing} />;
  const [only] = open;
  const pr = primaryPr(only, state.runtime[only.id]);
  if (open.length > 1 || pr?.state !== 'OPEN') return null;
  const next = nextAction(state, only, pr);
  return (
    <Button size="sm" variant={next.variant} onClick={next.run}>
      <Icon name={next.icon} size={13} />
      {next.label}
    </Button>
  );
}

function ReviewButton({ state, mission }: MissionActionsProps) {
  const reviewing = useUi((ui) => ui.missionPage.kind === 'review');
  const changed = mission.workspaces.some(
    ({ id, archivedAt }) => !archivedAt && hasDiff(state.runtime[id]),
  );
  if (reviewing || !changed) return null;
  if (isInterrupted(mission) || NOT_TO_REVIEW.has(mission.status)) return null;
  return (
    <Button
      size="sm"
      icon="eye"
      onClick={() => openMissionPage({ kind: 'review', id: mission.id })}
    >
      Review
    </Button>
  );
}

export function MissionActions({ state, mission }: MissionActionsProps) {
  if (!mission.workspaces.length || mission.status === 'archived') return null;
  const merge = missionMergeHolder(mission)?.merge;
  const openDialog = () => openMergeDialog(mission.id);
  return (
    <div className="flex flex-none items-center gap-1.5">
      <ReviewButton state={state} mission={mission} />
      {merge ? (
        <MergeProgress merge={merge} onOpen={openDialog} />
      ) : (
        <NextStep state={state} mission={mission} onMerge={openDialog} />
      )}
    </div>
  );
}
