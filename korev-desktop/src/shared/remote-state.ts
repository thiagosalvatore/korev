import type {
  AppState,
  CheckCounts,
  PrCheck,
  PrStatus,
  WorkspaceRuntime,
} from './model';

export function checkCounts(pr: PrStatus): CheckCounts {
  if (pr.checkCounts) return pr.checkCounts;
  const counts: CheckCounts = {
    pending: 0,
    success: 0,
    failure: 0,
    skipped: 0,
  };
  for (const check of pr.checks) counts[check.state]++;
  return counts;
}

export function hasChecks(pr: PrStatus): boolean {
  return Object.values(checkCounts(pr)).some(Boolean);
}

export function checksPassed(pr: PrStatus): boolean {
  const counts = checkCounts(pr);
  return hasChecks(pr) && !counts.pending && !counts.failure;
}

// Keeps what nextPrStep, prBadge and failingRequiredChecks read (every failing
// required check, any pending one), so phones that predate checkCounts still
// pick the right step.
function mergeBlockers(checks: PrCheck[]): PrCheck[] {
  const failing = checks.filter(
    (check) => check.required && check.state === 'failure',
  );
  const pending = checks.find(
    (check) => check.required && check.state === 'pending',
  );
  return pending ? [...failing, pending] : failing;
}

function remotePr(pr: PrStatus): PrStatus {
  return {
    ...pr,
    checks: mergeBlockers(pr.checks),
    checkCounts: checkCounts(pr),
  };
}

function remoteRuntime(runtime: WorkspaceRuntime): WorkspaceRuntime {
  return { ...runtime, prs: runtime.prs.map(remotePr) };
}

// Repos with hundreds of CI jobs per PR made the full check lists most of
// every state update; the phone fetches one PR's list with prChecks.
export function remoteState(state: AppState): AppState {
  return {
    ...state,
    runtime: Object.fromEntries(
      Object.entries(state.runtime).map(([id, runtime]) => [
        id,
        remoteRuntime(runtime),
      ]),
    ),
  };
}
