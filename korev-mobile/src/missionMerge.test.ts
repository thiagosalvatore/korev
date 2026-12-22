import { describe, expect, it } from 'vitest';
import { findMission, missions } from '../../korev-desktop/src/shared/missions';
import type {
  AppState,
  MergingPr,
  MissionMerge,
} from '../../korev-desktop/src/shared/model';
import { demoWorld } from './demoContent';
import { mergeActionLabel } from './missionMerge';

const { state } = demoWorld(Date.now());
const SEARCH = 'demo-ws-search';
const [readyPr] = state.runtime[SEARCH].prs;

function labelIn(current: AppState) {
  return mergeActionLabel(current, findMission(missions(current), SEARCH)!);
}

function withPrs(prs: AppState['runtime'][string]['prs']): AppState {
  const runtime = { ...state.runtime[SEARCH], prs };
  return { ...state, runtime: { ...state.runtime, [SEARCH]: runtime } };
}

function withMerge(stoppedAt: string | null): AppState {
  const pr = (number: number, prState: MergingPr['state']) =>
    ({ number, state: prState }) as MergingPr;
  const merge: MissionMerge = {
    prs: [pr(1, 'merged'), pr(2, 'waiting')],
    stoppedAt,
    error: null,
  };
  return {
    ...state,
    workspaces: state.workspaces.map((workspace) =>
      workspace.id === SEARCH ? { ...workspace, merge } : workspace,
    ),
  };
}

describe('mergeActionLabel', () => {
  it('leaves a single pull request to its own Merge button', () => {
    expect(labelIn(state)).toBeNull();
  });

  it('offers to merge several ready pull requests together', () => {
    const second = {
      ...readyPr,
      number: 99,
      url: `${readyPr.url}-second`,
      headRefName: 'second',
    };
    expect(labelIn(withPrs([readyPr, second]))).toBe('Merge 2 pull requests');
  });

  it('shows how far a merge is, and where it stopped', () => {
    expect(labelIn(withMerge(null))).toBe('Merged 1 of 2');
    expect(labelIn(withMerge('2026-12-22T10:00:00.000Z'))).toBe(
      'Merge stopped at 1 of 2',
    );
  });
});
