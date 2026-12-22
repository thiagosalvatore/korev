import type {
  CheckRun,
  CheckRunState,
} from '../../korev-desktop/src/shared/model';

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export function countRuns(runs: CheckRun[], state: CheckRunState): number {
  return runs.filter((run) => run.state === state).length;
}

export function checkRunsLabel(runs: CheckRun[]): string {
  const failed = countRuns(runs, 'failed');
  const warned = countRuns(runs, 'warned');
  if (failed) return `${plural(failed, 'check')} failed`;
  if (countRuns(runs, 'running')) return 'Checks running';
  if (warned) return plural(warned, 'warning');
  if (countRuns(runs, 'cancelled')) return 'Checks stopped';
  return `${plural(runs.length, 'check')} passed`;
}
