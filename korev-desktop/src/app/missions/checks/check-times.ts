import type { TeamCheckTime } from '../../../shared/teams';

export const CHECK_TIME_LABELS: Record<TeamCheckTime, string> = {
  'each-task': 'After each task',
  'before-pr': 'Before the PR',
  'before-merge': 'Before the merge',
};

export function counted(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}
