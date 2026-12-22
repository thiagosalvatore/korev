import type {
  Mission,
  MissionTask,
  MissionTaskStatus,
} from '../../korev-desktop/src/shared/missions';
import type { AppState, Workspace } from '../../korev-desktop/src/shared/model';

export const TASK_LABELS: Record<MissionTaskStatus, string> = {
  'needs-you': 'Needs you',
  working: 'Working',
  'ready-to-merge': 'Ready to merge',
  'in-review': 'Waits for a review',
  waiting: 'Waiting',
  paused: 'Paused',
  idle: 'Nothing is running',
  merged: 'Merged',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Interrupted',
};

export function needText(
  mission: Mission,
  workspaceId: string,
): string | undefined {
  return mission.needs.find(
    (need) => !need.runId && need.workspaceId === workspaceId,
  )?.text;
}

export function isHeld({ status, pause }: Mission): boolean {
  if (status === 'paused') return true;
  return pause !== null && pause.by !== 'stopped-at-limit';
}

export function needsElsewhere(mission: Mission, workspaceId: string): boolean {
  return mission.needs.some((need) => need.workspaceId !== workspaceId);
}

export function withoutTask(mission: Mission): Workspace[] {
  const withTask = new Set(mission.tasks.map((task) => task.workspaceId));
  return mission.workspaces.filter(
    ({ id, archivedAt }) => !archivedAt && !withTask.has(id),
  );
}

export function taskDetails(
  state: AppState,
  mission: Mission,
  task: MissionTask,
) {
  const before = mission.tasks.filter(({ id }) => task.after.includes(id));
  const result = mission.runs
    .find(({ id }) => id === task.runId)
    ?.tasks.find(({ id }) => id === task.taskId)?.result;
  return {
    after: before.length
      ? `After ${before.map(({ title }) => title).join(', ')}`
      : undefined,
    repo: state.repos.find(({ id }) => id === task.repoId)?.name,
    need: task.workspaceId ? needText(mission, task.workspaceId) : undefined,
    summary: result?.summary,
  };
}
