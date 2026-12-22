import type { Result } from '../../../shared/model';
import type { TeamCheckTime } from '../../../shared/teams';

export const CHECK_TIME_LABELS: Record<TeamCheckTime, string> = {
  'each-task': 'After each task',
  'before-pr': 'Before the PR',
  'before-merge': 'Before the merge',
};

export function counted(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function settled<T>(call: Promise<Result<T>>): Promise<Result<T>> {
  return call.catch((error: unknown) => ({
    ok: false,
    message: errorText(error),
  }));
}
