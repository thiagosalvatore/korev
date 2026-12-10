import { describe, expect, it } from 'vitest';
import {
  primaryPr,
  type AppState,
  type PrStatus,
  type Workspace,
  type WorkspaceRuntime,
} from '../shared/model';
import { nextAction, prMenuItems } from './WorkspaceHeader';

const READY_PR: PrStatus = {
  number: 7,
  url: 'https://github.com/acme/web/pull/7',
  title: 'Add login',
  state: 'OPEN',
  isDraft: false,
  mergeable: 'MERGEABLE',
  reviewDecision: 'APPROVED',
  mergedAt: null,
  headRefName: 'dev/login',
  headRefOid: 'abc123',
  baseRefName: 'main',
  createdAt: '2026-01-01T00:00:00Z',
  checks: [{ name: 'lint', state: 'success', url: null, required: true }],
  stack: null,
  unansweredThreads: [],
  prSteward: false,
};

function actionLabel(pr: PrStatus): string {
  return nextAction({} as AppState, {} as Workspace, pr).label;
}

describe('next PR action', () => {
  it('offers Merge once the PR is approved and checks pass', () => {
    expect(actionLabel(READY_PR)).toBe('Merge');
  });

  it('offers Merge when the repo requires no review', () => {
    expect(actionLabel({ ...READY_PR, reviewDecision: null })).toBe('Merge');
  });

  it('shows the PR is waiting for review', () => {
    expect(
      actionLabel({ ...READY_PR, reviewDecision: 'REVIEW_REQUIRED' }),
    ).toBe('Waiting for review');
  });

  it('shows checks are running before anything about review', () => {
    expect(
      actionLabel({
        ...READY_PR,
        reviewDecision: 'REVIEW_REQUIRED',
        checks: [{ name: 'lint', state: 'pending', url: null, required: true }],
      }),
    ).toBe('Checks running');
  });

  it.each(['pending', 'failure'] as const)(
    'offers Merge while a check that is not required is %s',
    (state) => {
      expect(
        actionLabel({
          ...READY_PR,
          checks: [{ name: 'preview', state, url: null, required: false }],
        }),
      ).toBe('Merge');
    },
  );

  it.each([
    [{ openBelow: 0, openAbove: 2, belowReady: true }, 'Merge'],
    [{ openBelow: 1, openAbove: 1, belowReady: true }, 'Merge partial stack'],
    [{ openBelow: 2, openAbove: 0, belowReady: true }, 'Merge stack'],
  ])('offers to merge a stacked PR at %j as %s', (stack, label) => {
    expect(actionLabel({ ...READY_PR, stack })).toBe(label);
  });

  it('says the stack cannot be merged while a PR below is not ready', () => {
    const stack = { openBelow: 1, openAbove: 0, belowReady: false };
    expect(actionLabel({ ...READY_PR, stack })).toBe("Stack can't be merged");
  });

  it('acts on the PR still open when another one already merged', () => {
    const workspace = { branch: 'dev/login' } as Workspace;
    const merged: PrStatus = { ...READY_PR, number: 6, state: 'MERGED' };
    const stacked: PrStatus = {
      ...READY_PR,
      number: 8,
      headRefName: 'dev/login-part-2',
    };
    const runtime = { prs: [merged, stacked] } as WorkspaceRuntime;

    expect(primaryPr(workspace, runtime)?.number).toBe(8);
  });

  describe('with two open PRs from different branches', () => {
    const workspace = { branch: 'dev/login' } as Workspace;
    const other: PrStatus = {
      ...READY_PR,
      number: 9,
      url: 'https://github.com/acme/web/pull/9',
      headRefName: 'dev/signup',
    };
    const runtime = { prs: [READY_PR, other] } as WorkspaceRuntime;

    it('acts on the PR the user picked', () => {
      expect(primaryPr(workspace, runtime, other.url)?.number).toBe(9);
    });

    it('falls back to the branch PR when the picked one is gone', () => {
      const gone = 'https://github.com/acme/web/pull/42';
      expect(primaryPr(workspace, runtime, gone)?.number).toBe(7);
    });
  });
});

describe('pull request menu', () => {
  it('lists open PRs first and merged PRs under a Merged header', () => {
    const merged: PrStatus = {
      ...READY_PR,
      number: 5,
      url: 'https://github.com/acme/web/pull/5',
      state: 'MERGED',
    };
    const items = prMenuItems({} as Workspace, READY_PR, [merged, READY_PR]);
    expect(items.map(({ id, section }) => ({ id, section }))).toEqual([
      { id: READY_PR.url, section: undefined },
      { id: merged.url, section: 'Merged' },
      { id: 'stop-tracking', section: 'Wrong pull request?' },
    ]);
  });

  it('offers only Stop tracking when the workspace has one PR', () => {
    const items = prMenuItems({} as Workspace, READY_PR, [READY_PR]);
    expect(items.map(({ id }) => id)).toEqual(['stop-tracking']);
  });
});
