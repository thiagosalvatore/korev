import { useEffect, useState, type ReactNode } from 'react';
import { Badge, cn, Icon, LoadingRing, type BadgeTone } from '../design-system';
import { UNATTENDED_ICON } from './WorkspaceHeader';
import { activityLabel, foldActivity } from '../shared/activity';
import {
  AGENT_LABELS,
  MAX_CHECK_ROUNDS,
  MAX_GOAL_TURNS,
  MAX_REVIEW_ROUNDS,
  nextPrStep,
  primaryPr,
  PR_STEPS,
  type AppState,
  type ChatItem,
  type PrStatus,
  type PrStepTone,
  type Workspace,
} from '../shared/model';
import { prNumberOf } from '../shared/pr-links';
import {
  boardColumn,
  loadingPrUrls,
  needsYou,
  OTHER_SWIMLANE,
  prStage,
  reasonNeedsYou,
  STAGE_LABELS,
  taskSwimlanes,
  workflowReasonLabel,
  workflowStageLabel,
  workspaceLabel,
  workspacePrStack,
  workspaceStage,
  WORKSPACE_STAGES,
  type Swimlane,
  type WorkspaceStage,
} from '../shared/workspaces';
import { activeSessionId, openWorkspace } from './actions';
import { useTranscript } from './hooks';
import { setUi, updateWorkspaceUi, useUi } from './ui-store';

const STEP_BADGE_TONES: Record<PrStepTone, BadgeTone> = {
  primary: 'accent',
  secondary: 'neutral',
  success: 'success',
  danger: 'danger',
};

const GRID_COLUMNS = `minmax(220px, 280px) repeat(${WORKSPACE_STAGES.length}, 84px) minmax(240px, 1fr)`;
const FLASH_MS = 1000;
const FINISHED_STAGES: ReadonlySet<WorkspaceStage> = new Set([
  'to-test',
  'merge',
  'merged',
]);

type PillTone = 'accent' | 'success' | 'warning';

const PILL_CLASSES: Record<PillTone, string> = {
  accent: 'bg-accent text-fg-on-accent',
  success: 'bg-success text-fg-on-accent',
  warning: 'border border-warning bg-warning-subtle text-warning-text',
};

export const EMPTY_BOARD =
  'No workspaces yet. Approve a plan with lanes and its workspaces show here as one row.';

export function lastLine(items: ChatItem[] | null): string | null {
  const reply = items?.findLast((item) => item.kind === 'assistant');
  return reply?.text.trim().split('\n').at(-1) ?? null;
}

const CODE_BLOCK = /^ *```[^`\n]*\n[\s\S]*?(^ *```|$(?![\s\S]))/gm;
const HEADING = /^#{1,6} .*$/gm;
const BOLD_OR_CODE_MARK = /\*\*|`/g;
const SHORT_ANSWER_CHARS = 400;

export function answerInShort(items: ChatItem[] | null): string | null {
  const reply = items?.findLast((item) => item.kind === 'assistant');
  const words = reply?.text
    .replaceAll(CODE_BLOCK, '')
    .replaceAll(HEADING, '')
    .replaceAll(BOLD_OR_CODE_MARK, '')
    .replaceAll(/\s+/g, ' ')
    .trim();
  return words?.slice(0, SHORT_ANSWER_CHARS) || null;
}

export function currentActivity(items: ChatItem[] | null): string | null {
  if (!items) return null;
  const lastUser = items.findLastIndex((item) => item.kind === 'user');
  const row = foldActivity(items.slice(lastUser + 1)).at(-1);
  return row?.kind === 'activity' ? activityLabel(row, true) : null;
}

function isWorking(state: AppState, workspace: Workspace): boolean {
  const runtime = state.runtime[workspace.id];
  return runtime !== undefined && boardColumn(runtime) === 'working';
}

function startsFolded(swimlane: Swimlane, count: number): boolean {
  if (swimlane.id === OTHER_SWIMLANE) return count > 1;
  return swimlane.total > 0 && swimlane.done === swimlane.total;
}

function stackedOn(
  state: AppState,
  workspace: Workspace,
  swimlane: Swimlane,
): Workspace | undefined {
  const pr = primaryPr(workspace, state.runtime[workspace.id]);
  if (!pr) return undefined;
  return swimlane.workspaces.find(
    (other) =>
      other.id !== workspace.id &&
      other.repoId === workspace.repoId &&
      other.branch === pr.baseRefName,
  );
}

type TreeGuide = 'none' | 'pass' | 'branch' | 'last';

interface LaneRow {
  workspace: Workspace;
  depth: number;
  below: Workspace | undefined;
  guides: TreeGuide[];
}

function hasLaterSibling(rows: LaneRow[], index: number, level: number) {
  for (const row of rows.slice(index + 1)) {
    if (row.depth === level) return true;
    if (row.depth < level) return false;
  }
  return false;
}

function withGuides(rows: LaneRow[]): LaneRow[] {
  return rows.map((row, index) => ({
    ...row,
    guides: Array.from({ length: row.depth }, (_, at): TreeGuide => {
      const more = hasLaterSibling(rows, index, at + 1);
      if (at + 1 === row.depth) return more ? 'branch' : 'last';
      return more ? 'pass' : 'none';
    }),
  }));
}

function laneRows(state: AppState, swimlane: Swimlane): LaneRow[] {
  const byName = (a: Workspace, b: Workspace) =>
    workspaceLabel(a).localeCompare(workspaceLabel(b));
  const below = new Map(
    swimlane.workspaces.map((ws) => [ws.id, stackedOn(state, ws, swimlane)]),
  );
  const baseDepth = swimlane.coordinators.length ? 1 : 0;
  const rows: LaneRow[] = [];
  const seen = new Set<string>();
  const visit = (workspace: Workspace, depth: number) => {
    if (seen.has(workspace.id)) return;
    seen.add(workspace.id);
    rows.push({ workspace, depth, below: below.get(workspace.id), guides: [] });
    swimlane.workspaces
      .filter((ws) => below.get(ws.id)?.id === workspace.id)
      .sort(byName)
      .forEach((ws) => visit(ws, depth + 1));
  };
  [...swimlane.workspaces]
    .filter((ws) => !below.get(ws.id))
    .sort(byName)
    .forEach((ws) => visit(ws, baseDepth));
  swimlane.workspaces.forEach((ws) => visit(ws, baseDepth));
  return withGuides(rows);
}

function pillTone(
  state: AppState,
  workspace: Workspace,
  stage: WorkspaceStage,
  coordinates: boolean,
): PillTone {
  if (needsYou(state, workspace)) return 'warning';
  if (isWorking(state, workspace)) return 'accent';
  return coordinates || FINISHED_STAGES.has(stage) ? 'success' : 'accent';
}

function PrStepDetail({ pr }: { pr: PrStatus }) {
  const step = PR_STEPS[nextPrStep(pr)];
  return (
    <span className="flex items-center gap-1.5">
      <span className="font-mono text-fg-1">#{pr.number}</span>
      {pr.state === 'OPEN' ? (
        <Badge tone={STEP_BADGE_TONES[step.tone]}>{step.label}</Badge>
      ) : (
        'merged'
      )}
    </span>
  );
}

function PrDetail({
  state,
  workspace,
}: {
  state: AppState;
  workspace: Workspace;
}) {
  const pr = primaryPr(workspace, state.runtime[workspace.id]);
  if (pr && pr.state !== 'CLOSED') return <PrStepDetail pr={pr} />;
  const loading = loadingPrUrls(workspace, state.runtime[workspace.id])[0];
  if (!loading) return null;
  return <span className="text-fg-3">PR #{prNumberOf(loading)} · loading</span>;
}

function trackLabel(workspace: Workspace, stage: WorkspaceStage): string {
  const workflow = workspace.workflow;
  if (stage === 'build' && workflow?.stage === 'continuing')
    return `Goal ${workflow.goalTurns}/${MAX_GOAL_TURNS}`;
  if (stage === 'agent-review') return reviewRound(workspace);
  return STAGE_LABELS[stage];
}

function reviewRound(workspace: Workspace): string {
  const workflow = workspace.workflow;
  if (workflow?.round) return `Review ${workflow.round}/${MAX_REVIEW_ROUNDS}`;
  return `Check ${(workflow?.checkFixes ?? 0) + 1}/${MAX_CHECK_ROUNDS + 1}`;
}

function NowDetail({
  state,
  workspace,
  stage,
  working,
}: {
  state: AppState;
  workspace: Workspace;
  stage: WorkspaceStage;
  working: boolean;
}) {
  const runtime = state.runtime[workspace.id];
  const items = useTranscript(activeSessionId(workspace));
  const hasPr =
    primaryPr(workspace, runtime) !== null ||
    loadingPrUrls(workspace, runtime).length > 0;
  if (hasPr) return <PrDetail state={state} workspace={workspace} />;
  const workflow = workspace.workflow;
  if (stage === 'agent-review' && workflow)
    return <span className="truncate">{workflowStageLabel(workflow)}</span>;
  const activity = working ? currentActivity(items) : null;
  if (!activity && workflow?.reason)
    return (
      <span
        className={cn(
          'truncate',
          reasonNeedsYou(workflow.reason) && 'text-warning-text',
        )}
      >
        {workflowReasonLabel(workflow.reason)}
      </span>
    );
  return <span className="truncate">{activity ?? lastLine(items)}</span>;
}

function TrackCell({
  index,
  current,
  solid,
  children,
}: {
  index: number;
  current: number;
  solid: string;
  children: ReactNode;
}) {
  const last = WORKSPACE_STAGES.length - 1;
  const half = (filled: boolean, side: 'left-0' | 'right-0') => (
    <span
      className={cn(
        'absolute top-1/2 w-1/2',
        side,
        filled
          ? cn('h-0.5 -translate-y-1/2', solid)
          : 'border-t-2 border-dashed border-border-2 -translate-y-px',
      )}
    />
  );
  return (
    <span className="relative flex h-full items-center justify-center">
      {index > 0 ? half(index <= current, 'left-0') : null}
      {index < last ? half(index < current, 'right-0') : null}
      {children}
    </span>
  );
}

function StageTrack({
  current,
  tone,
  label,
  working,
  merged,
}: {
  current: number;
  tone: PillTone;
  label: string;
  working: boolean;
  merged: boolean;
}) {
  const solid = merged ? 'bg-success' : 'bg-accent';
  return WORKSPACE_STAGES.map((stage, index) => (
    <TrackCell key={stage} index={index} current={current} solid={solid}>
      {index === current ? (
        <span
          className={cn(
            'relative z-10 flex h-6 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-2xs font-semibold',
            PILL_CLASSES[tone],
          )}
        >
          {working ? <LoadingRing size={10} /> : null}
          {tone === 'warning' ? <Icon name="flag" size={10} /> : null}
          {tone === 'success' && current === 0 ? (
            <Icon name="check" size={10} />
          ) : null}
          {label}
        </span>
      ) : (
        <span
          className={cn(
            'relative size-2.5 rounded-full',
            index < current ? solid : 'border-2 border-border-2 bg-surface',
          )}
        />
      )}
    </TrackCell>
  ));
}

const GUIDE_LINE = 'absolute left-2 border-border-2';

function TreeGuides({ guides }: { guides: TreeGuide[] }) {
  return guides.map((guide, index) => (
    <span key={index} className="relative w-4 shrink-0 self-stretch">
      {guide === 'none' ? null : (
        <span
          className={cn(
            GUIDE_LINE,
            'top-0 border-l',
            guide === 'last' ? 'h-1/2' : 'h-full',
          )}
        />
      )}
      {guide === 'branch' || guide === 'last' ? (
        <span className={cn(GUIDE_LINE, 'top-1/2 w-2 border-t')} />
      ) : null}
    </span>
  ));
}

function CoordinatorMark() {
  return (
    <span className="relative flex w-4 shrink-0 items-center justify-center self-stretch">
      <Icon name="map" size={12} className="relative z-10 text-accent" />
      <span className={cn(GUIDE_LINE, 'top-1/2 h-1/2 border-l')} />
    </span>
  );
}

function LaneName({
  state,
  workspace,
  guides,
  below,
  coordinates,
}: {
  state: AppState;
  workspace: Workspace;
  guides: TreeGuide[];
  below: Workspace | undefined;
  coordinates: boolean;
}) {
  const session = workspace.sessions.find(
    (entry) => entry.id === activeSessionId(workspace),
  );
  const repo = state.repos.find((entry) => entry.id === workspace.repoId);
  const belowPr = below ? primaryPr(below, state.runtime[below.id]) : null;
  const agent = session
    ? `${AGENT_LABELS[session.agent]} · ${session.model}`
    : null;
  return (
    <span className="flex min-w-0 items-center gap-1.5 self-stretch px-3">
      {coordinates ? <CoordinatorMark /> : <TreeGuides guides={guides} />}
      <span className="flex min-w-0 flex-col">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-sm font-medium text-fg-1">
            {workspaceLabel(workspace)}
          </span>
          {repo ? (
            <span className="shrink-0 rounded-sm bg-active px-1 text-2xs font-semibold text-fg-2">
              {repo.name}
            </span>
          ) : null}
          {belowPr ? (
            <span className="shrink-0 rounded-sm bg-active px-1 text-2xs text-fg-3">
              stacked on #{belowPr.number}
            </span>
          ) : null}
          {workspace.unattended ? (
            <span className="flex shrink-0 items-center gap-1 rounded-full bg-accent-subtle px-1.5 text-2xs font-medium text-accent-text">
              <Icon name={UNATTENDED_ICON} size={10} />
              Unattended
            </span>
          ) : null}
        </span>
        <span className="truncate text-xs text-fg-3">{agent}</span>
      </span>
    </span>
  );
}

function LaneRowButton({
  state,
  row,
  coordinates = false,
}: {
  state: AppState;
  row: LaneRow;
  coordinates?: boolean;
}) {
  const { workspace } = row;
  const working = isWorking(state, workspace);
  const stage: WorkspaceStage = coordinates
    ? 'plan'
    : workspaceStage(workspace, state.runtime[workspace.id]);
  const waiting = needsYou(state, workspace);
  const label = workspaceLabel(workspace);
  return (
    <button
      type="button"
      aria-label={`${label}, ${coordinates ? 'coordinates lanes' : STAGE_LABELS[stage]}`}
      onClick={() => openWorkspace(state, workspace)}
      className="col-span-full grid h-14 cursor-pointer grid-cols-subgrid items-center border-0 border-t border-border-1 bg-transparent p-0 text-left hover:bg-hover"
    >
      <LaneName
        state={state}
        workspace={workspace}
        guides={row.guides}
        below={row.below}
        coordinates={coordinates}
      />
      <StageTrack
        current={WORKSPACE_STAGES.indexOf(stage)}
        tone={pillTone(state, workspace, stage, coordinates)}
        label={trackLabel(workspace, stage)}
        working={working}
        merged={stage === 'merged'}
      />
      <span className="flex min-w-0 items-center gap-1.5 truncate px-4 text-xs text-fg-2">
        {waiting ? (
          <span className="shrink-0 font-medium text-warning-text">
            Needs you
          </span>
        ) : null}
        <NowDetail
          state={state}
          workspace={workspace}
          stage={stage}
          working={working}
        />
      </span>
    </button>
  );
}

function stackGuides(
  row: LaneRow,
  isLast: boolean,
  hasLanesBelow: boolean,
): TreeGuide[] {
  const through = row.guides.map(
    (guide): TreeGuide =>
      guide === 'branch' || guide === 'pass' ? 'pass' : 'none',
  );
  return [...through, isLast && !hasLanesBelow ? 'last' : 'branch'];
}

function PrStackRow({
  state,
  workspace,
  pr,
  guides,
}: {
  state: AppState;
  workspace: Workspace;
  pr: PrStatus;
  guides: TreeGuide[];
}) {
  const stage = prStage(pr);
  const open = () => {
    updateWorkspaceUi(workspace.id, () => ({ prUrl: pr.url }));
    openWorkspace(state, workspace);
  };
  return (
    <button
      type="button"
      aria-label={`#${pr.number}, ${STAGE_LABELS[stage]}`}
      onClick={open}
      className="col-span-full grid h-10 cursor-pointer grid-cols-subgrid items-center border-0 border-t border-border-1 bg-transparent p-0 text-left hover:bg-hover"
    >
      <span className="flex min-w-0 items-center gap-1.5 self-stretch px-3">
        <TreeGuides guides={guides} />
        <span className="shrink-0 font-mono text-xs text-fg-2">
          #{pr.number}
        </span>
        <span className="truncate text-xs text-fg-3">{pr.title}</span>
      </span>
      <StageTrack
        current={WORKSPACE_STAGES.indexOf(stage)}
        tone={FINISHED_STAGES.has(stage) ? 'success' : 'accent'}
        label={STAGE_LABELS[stage]}
        working={false}
        merged={stage === 'merged'}
      />
      <span className="flex min-w-0 items-center truncate px-4 text-xs text-fg-2">
        <PrStepDetail pr={pr} />
      </span>
    </button>
  );
}

function LaneWithStack({
  state,
  row,
  hasLanesBelow,
}: {
  state: AppState;
  row: LaneRow;
  hasLanesBelow: boolean;
}) {
  const stack = workspacePrStack(state.runtime[row.workspace.id]);
  return (
    <>
      <LaneRowButton state={state} row={row} />
      {stack.map((pr, index) => (
        <PrStackRow
          key={pr.url}
          state={state}
          workspace={row.workspace}
          pr={pr}
          guides={stackGuides(row, index === stack.length - 1, hasLanesBelow)}
        />
      ))}
    </>
  );
}

function ColumnHeaders() {
  const cell = 'px-1 py-2 text-2xs font-semibold uppercase text-fg-4';
  return (
    <>
      <span className={cn(cell, 'px-3')}>Workspace</span>
      {WORKSPACE_STAGES.map((stage) => (
        <span
          key={stage}
          role="columnheader"
          className={cn(cell, 'text-center')}
        >
          {STAGE_LABELS[stage]}
        </span>
      ))}
      <span className={cn(cell, 'px-4')}>Now</span>
    </>
  );
}

function SwimlaneHeader({
  state,
  swimlane,
  folded,
  flashing,
}: {
  state: AppState;
  swimlane: Swimlane;
  folded: boolean;
  flashing: boolean;
}) {
  const waiting = swimlane.workspaces.filter((ws) => needsYou(state, ws));
  const toggle = () =>
    setUi((ui) => ({
      swimlaneFolds: { ...ui.swimlaneFolds, [swimlane.id]: !folded },
    }));
  return (
    <div
      id={`swimlane-${swimlane.id}`}
      className={cn(
        'col-span-full flex items-center gap-3 px-3 py-2.5 transition-colors',
        flashing && 'bg-active',
      )}
    >
      <button
        type="button"
        aria-expanded={!folded}
        onClick={toggle}
        className="flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-sm font-semibold text-fg-1"
      >
        <Icon
          name="chevron-down"
          size={12}
          className={cn(
            'text-fg-4 transition-transform',
            folded && '-rotate-90',
          )}
        />
        {swimlane.name}
      </button>
      {swimlane.id === OTHER_SWIMLANE ? (
        <span className="text-xs text-fg-3">
          {swimlane.workspaces.length} workspaces
        </span>
      ) : (
        <>
          <span className="h-1 w-20 overflow-hidden rounded-full bg-active">
            <span
              className="block h-full bg-success"
              style={{
                width: `${(swimlane.done / Math.max(swimlane.total, 1)) * 100}%`,
              }}
            />
          </span>
          <span className="text-xs text-fg-3">
            {swimlane.done} of {swimlane.total} done
          </span>
        </>
      )}
      {waiting.length ? (
        <Badge tone="warning">{waiting.length} need you</Badge>
      ) : null}
    </div>
  );
}

function useBoardTarget(swimlanes: Swimlane[]): string | null {
  const target = useUi((ui) => ui.boardTarget);
  const [flashing, setFlashing] = useState<string | null>(null);
  useEffect(() => {
    if (!target) return;
    setUi((ui) => ({
      boardTarget: null,
      swimlaneFolds: { ...ui.swimlaneFolds, [target]: false },
    }));
    if (!swimlanes.some((swimlane) => swimlane.id === target)) return;
    document
      .getElementById(`swimlane-${target}`)
      ?.scrollIntoView?.({ block: 'start' });
    setFlashing(target);
  }, [target, swimlanes]);
  useEffect(() => {
    if (!flashing) return;
    const timer = setTimeout(() => setFlashing(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flashing]);
  return flashing;
}

export function BoardByTask({ state }: { state: AppState }) {
  const swimlanes = taskSwimlanes(state);
  const folds = useUi((ui) => ui.swimlaneFolds);
  const flashing = useBoardTarget(swimlanes);
  if (!swimlanes.length)
    return <p className="p-6 text-sm text-fg-3">{EMPTY_BOARD}</p>;

  return (
    <div className="min-h-0 flex-1 overflow-auto p-4">
      <div className="flex min-w-fit flex-col gap-3">
        {swimlanes.map((swimlane) => {
          const folded =
            folds[swimlane.id] ?? startsFolded(swimlane, swimlanes.length);
          return (
            <section
              key={swimlane.id}
              aria-label={swimlane.name}
              className="grid overflow-hidden rounded-lg border border-border-1 bg-surface"
              style={{ gridTemplateColumns: GRID_COLUMNS }}
            >
              <SwimlaneHeader
                state={state}
                swimlane={swimlane}
                folded={folded}
                flashing={flashing === swimlane.id}
              />
              {folded ? null : (
                <>
                  <div className="col-span-full grid grid-cols-subgrid items-end border-t border-border-1">
                    <ColumnHeaders />
                  </div>
                  {swimlane.coordinators.map((workspace) => (
                    <LaneRowButton
                      key={workspace.id}
                      state={state}
                      row={{
                        workspace,
                        depth: 0,
                        below: undefined,
                        guides: [],
                      }}
                      coordinates
                    />
                  ))}
                  {laneRows(state, swimlane).map((row, index, rows) => (
                    <LaneWithStack
                      key={row.workspace.id}
                      state={state}
                      row={row}
                      hasLanesBelow={(rows[index + 1]?.depth ?? 0) > row.depth}
                    />
                  ))}
                </>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
