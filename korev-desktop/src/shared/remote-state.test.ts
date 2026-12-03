import { describe, expect, it } from 'vitest';
import {
  nextPrStep,
  prBadge,
  type AppState,
  type CheckState,
  type PrCheck,
  type PrStatus,
  type WorkspaceRuntime,
} from './model';
import {
  checkCounts,
  checksPassed,
  hasChecks,
  remoteState,
} from './remote-state';

function check(name: string, state: CheckState, required = true): PrCheck {
  return { name, state, url: `https://ci/${name}`, required };
}

function pr(checks: PrCheck[]): PrStatus {
  return {
    number: 7,
    url: 'https://github.com/acme/web/pull/7',
    title: 'Add login',
    state: 'OPEN',
    isDraft: false,
    mergeable: 'MERGEABLE',
    reviewDecision: null,
    mergedAt: null,
    headRefName: 'dev/login',
    headRefOid: 'abc123',
    baseRefName: 'main',
    createdAt: '2026-01-01T00:00:00Z',
    checks,
    stack: null,
    unansweredThreads: [],
    prSteward: false,
  };
}

function stateWith(prs: PrStatus[]): AppState {
  const runtime = { status: 'idle', prs } as unknown as WorkspaceRuntime;
  return { repos: [], runtime: { ws: runtime } } as unknown as AppState;
}

function remotePrs(prs: PrStatus[]): PrStatus[] {
  return remoteState(stateWith(prs)).runtime.ws.prs;
}

const MIXED = [
  check('lint', 'success'),
  check('docs', 'skipped', false),
  check('e2e', 'failure'),
  check('flaky', 'failure', false),
  check('build', 'pending'),
  check('bench', 'pending', false),
];

describe('checkCounts', () => {
  it('counts the checks by state', () => {
    expect(checkCounts(pr(MIXED))).toEqual({
      success: 1,
      skipped: 1,
      failure: 2,
      pending: 2,
    });
  });

  it('prefers the counts the Mac sent over the trimmed list', () => {
    const [sent] = remotePrs([pr(MIXED)]);
    expect(checkCounts(sent)).toEqual(checkCounts(pr(MIXED)));
  });
});

describe('checksPassed', () => {
  it('passes when every check succeeded or was skipped', () => {
    expect(
      checksPassed(pr([check('lint', 'success'), check('docs', 'skipped')])),
    ).toBe(true);
  });

  it('does not pass while a check is failing or pending', () => {
    expect(
      checksPassed(pr([check('lint', 'success'), check('e2e', 'pending')])),
    ).toBe(false);
    expect(checksPassed(pr([check('flaky', 'failure', false)]))).toBe(false);
  });

  it('does not pass a PR with no checks', () => {
    expect(checksPassed(pr([]))).toBe(false);
    expect(hasChecks(pr([]))).toBe(false);
  });

  it('reads a summarized PR whose list is empty', () => {
    const [sent] = remotePrs([pr([check('lint', 'success')])]);
    expect(sent.checks).toEqual([]);
    expect(hasChecks(sent)).toBe(true);
    expect(checksPassed(sent)).toBe(true);
  });
});

describe('remoteState', () => {
  it('keeps only the required checks that block the merge', () => {
    const [sent] = remotePrs([pr(MIXED)]);
    expect(sent.checks.map((entry) => entry.name)).toEqual(['e2e', 'build']);
  });

  it('keeps one pending required check, enough to show checks running', () => {
    const [sent] = remotePrs([
      pr([check('build', 'pending'), check('test', 'pending')]),
    ]);
    expect(sent.checks.map((entry) => entry.name)).toEqual(['build']);
  });

  it.each([
    [[check('build', 'pending'), check('e2e', 'failure')]],
    [[check('build', 'pending'), check('lint', 'success')]],
    [[check('lint', 'success'), check('flaky', 'failure', false)]],
  ])('picks the same step and badge as the full list', (checks) => {
    const [sent] = remotePrs([pr(checks)]);
    expect(nextPrStep(sent)).toBe(nextPrStep(pr(checks)));
    expect(prBadge(sent)).toBe(prBadge(pr(checks)));
  });

  it('leaves the rest of the state and the original untouched', () => {
    const original = stateWith([pr(MIXED)]);
    const sent = remoteState(original);
    expect(original.runtime.ws.prs[0].checks).toHaveLength(MIXED.length);
    expect(sent.repos).toBe(original.repos);
    expect(sent.runtime.ws).toMatchObject({ status: 'idle' });
  });
});
