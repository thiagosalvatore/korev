import { describe, expect, it } from 'vitest';
import type {
  CheckRun,
  CheckRunState,
} from '../../korev-desktop/src/shared/model';
import { checkRunsLabel } from './checkRuns';

const runs = (...states: CheckRunState[]) =>
  states.map((state) => ({ state }) as CheckRun);

describe('checkRunsLabel', () => {
  it('says the worst thing first', () => {
    expect(checkRunsLabel(runs('passed', 'failed', 'running'))).toBe(
      '1 check failed',
    );
    expect(checkRunsLabel(runs('passed', 'running'))).toBe('Checks running');
    expect(checkRunsLabel(runs('passed', 'warned', 'warned'))).toBe(
      '2 warnings',
    );
    expect(checkRunsLabel(runs('passed', 'cancelled'))).toBe('Checks stopped');
    expect(checkRunsLabel(runs('passed', 'passed'))).toBe('2 checks passed');
  });
});
