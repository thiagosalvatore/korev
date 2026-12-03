import {
  failingRequiredChecks,
  MERGE_STEPS,
  nextPrStep,
  PR_BADGE_LABELS,
  prBadge,
  type PrStatus,
  type PrStep,
} from '../../../korev-desktop/src/shared/model';
import { checksPassed } from '../../../korev-desktop/src/shared/remote-state';

export type ChatStatusKind =
  | 'working'
  | 'waiting'
  | 'ready'
  | 'done'
  | 'alert'
  | 'idle';

export interface ChatStatus {
  kind: ChatStatusKind;
  label: string;
}

const STEP_STATUS: Partial<Record<PrStep, ChatStatus>> = {
  archive: { kind: 'done', label: 'Merged' },
  'fix-errors': { kind: 'alert', label: 'Checks failing' },
  'resolve-conflicts': { kind: 'alert', label: 'Has conflicts' },
};

const READY: ChatStatus = { kind: 'ready', label: 'Ready to merge' };

export function chatStatus({
  running,
  waiting,
  pr,
  finished,
}: {
  running: boolean;
  waiting: boolean;
  pr: PrStatus | null;
  finished?: string;
}): ChatStatus | null {
  if (running) return { kind: 'working', label: 'Working' };
  if (waiting) return { kind: 'waiting', label: 'Needs your answer' };
  const idle = finished ? { kind: 'idle' as const, label: finished } : null;
  if (!pr) return idle;
  const step = nextPrStep(pr);
  if (MERGE_STEPS.has(step)) return READY;
  return STEP_STATUS[step] ?? idle;
}

function checksSummary(pr: PrStatus): string {
  const failing = failingRequiredChecks(pr);
  if (failing.length === 1) return `${failing[0].name} failing`;
  if (failing.length > 1) return `${failing.length} checks failing`;
  if (pr.state === 'OPEN' && checksPassed(pr)) return 'checks passed';
  return PR_BADGE_LABELS[prBadge(pr)].toLowerCase();
}

export function prCapsuleLabel(pr: PrStatus | null): string {
  if (!pr) return 'No PR yet';
  return `#${pr.number} · ${checksSummary(pr)}`;
}
