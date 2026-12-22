import type {
  Mission,
  MissionNeed,
  MissionNeedKind,
  MissionStatus,
  MissionTask,
} from './missions';

export const MISSION_GROUPS: { label: string; status: MissionStatus }[] = [
  { label: 'Needs you', status: 'needs-you' },
  { label: 'Ready to merge', status: 'ready-to-merge' },
  { label: 'Your questions', status: 'answered' },
  { label: 'Working', status: 'working' },
  { label: 'In review', status: 'in-review' },
  { label: 'Waiting to start', status: 'waiting' },
  { label: 'Open', status: 'idle' },
  { label: 'Merged', status: 'merged' },
];

const GROUP_ORDER = MISSION_GROUPS.map(({ status }) => status);

export function inStatusOrder(
  missions: Mission[],
  order: MissionStatus[] = GROUP_ORDER,
): Mission[] {
  return order.flatMap((status) =>
    missions.filter((mission) => mission.status === status),
  );
}

const STATUS_LINES: Record<MissionStatus, string> = {
  'needs-you': 'Needs you',
  'ready-to-merge': 'Ready to merge',
  answered: 'Answered',
  working: 'Working',
  'in-review': 'Waits for a review',
  waiting: 'Waits for a free slot',
  idle: 'Nothing is running',
  merged: 'Merged',
  archived: 'Archived',
};

const FINISHED = ['done', 'merged', 'ready-to-merge', 'in-review'];

const NEED_LABELS: Record<MissionNeedKind, string> = {
  approval: 'Commands',
  plan: 'Plan',
  decision: 'Question',
  answer: 'Question',
  failed: 'Failed',
  stuck: 'Stuck',
  paused: 'Paused',
  'pull-request': 'Pull request',
  finished: 'Finished',
};

export function needLabel({ kind }: MissionNeed): string {
  return NEED_LABELS[kind];
}

export function isTaskDone({ status }: MissionTask): boolean {
  return FINISHED.includes(status);
}

export function finishedTasks({ tasks }: Mission) {
  return tasks.filter(isTaskDone);
}

export function missionLine(mission: Mission): string {
  const [need] = mission.needs;
  if (need) return need.text;
  if (mission.status !== 'working' || !mission.tasks.length)
    return STATUS_LINES[mission.status];
  return `${finishedTasks(mission).length} of ${mission.tasks.length} tasks done`;
}
