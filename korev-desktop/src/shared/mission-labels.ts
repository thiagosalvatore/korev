import {
  missionIsMerging,
  type Mission,
  type MissionNeed,
  type MissionNeedKind,
  type MissionStatus,
  type MissionTask,
} from './missions';

export const MISSION_GROUPS: { label: string; status: MissionStatus }[] = [
  { label: 'Needs you', status: 'needs-you' },
  { label: 'Ready to merge', status: 'ready-to-merge' },
  { label: 'Your questions', status: 'answered' },
  { label: 'Working', status: 'working' },
  { label: 'In review', status: 'in-review' },
  { label: 'Waiting to start', status: 'waiting' },
  { label: 'Paused', status: 'paused' },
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

export interface MissionGroup {
  label: string;
  status: MissionStatus;
  missions: Mission[];
}

function groupOf({ kind, status }: Mission): MissionStatus {
  return kind === 'question' && status === 'idle' ? 'answered' : status;
}

function newestFirst(a: Mission, b: Mission): number {
  const changedAt = ({ ask, startedAt }: Mission) =>
    ask?.lastMessageAt ?? startedAt ?? '';
  const unread = ({ status }: Mission) => Number(status === 'answered');
  return unread(b) - unread(a) || changedAt(b).localeCompare(changedAt(a));
}

export function missionGroups(missions: Mission[]): MissionGroup[] {
  return MISSION_GROUPS.map((group) => ({
    ...group,
    missions: missions
      .filter((mission) => groupOf(mission) === group.status)
      .sort(newestFirst),
  })).filter((group) => group.missions.length > 0);
}

const STATUS_LINES: Record<MissionStatus, string> = {
  'needs-you': 'Needs you',
  'ready-to-merge': 'Ready to merge',
  answered: 'New answer',
  working: 'Working',
  paused: 'Paused',
  'in-review': 'Waits for a review',
  waiting: 'Waits for a free slot',
  idle: 'Nothing is running',
  merged: 'Merged',
  archived: 'Archived',
};

export const STOPPED_AT_LIMIT = 'Stopped at your cost limit';

const FINISHED = ['done', 'merged', 'ready-to-merge', 'in-review'];

const NEED_LABELS: Record<MissionNeedKind, string> = {
  'cost-limit': 'Cost limit',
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
  if (mission.status === 'paused' && mission.pause?.by === 'stopped-at-limit')
    return STOPPED_AT_LIMIT;
  if (mission.kind === 'question' && mission.status === 'idle')
    return 'Answered';
  if (missionIsMerging(mission)) return 'Merging';
  if (mission.status !== 'working' || !mission.tasks.length)
    return STATUS_LINES[mission.status];
  return `${finishedTasks(mission).length} of ${mission.tasks.length} tasks done`;
}
