import type { Mission, MissionStatus } from '../../shared/missions';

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

export function missionLine(mission: Mission): string {
  const [need] = mission.needs;
  if (need) return need.text;
  if (mission.status !== 'working' || !mission.tasks.length)
    return STATUS_LINES[mission.status];
  const done = mission.tasks.filter((task) => FINISHED.includes(task.status));
  return `${done.length} of ${mission.tasks.length} tasks done`;
}
