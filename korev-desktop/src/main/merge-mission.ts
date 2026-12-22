import {
  mergePlan,
  mergeUnits,
  missionMergeHolder,
} from '../shared/merge-order';
import { findMission, missions, type Mission } from '../shared/missions';
import {
  MERGE_STEPS,
  nextPrStep,
  PR_STEPS,
  type AppState,
  type MergingPr,
  type MissionMerge,
  type PrStatus,
  type PrStep,
  type Result,
  type Workspace,
} from '../shared/model';
import { errorMessage } from './context';

const RETRY_MS = 3_000;
const QUEUE_POLL_MS = 15_000;
const MAX_TRIES = 10;
const CANNOT_MERGE_ANY_MORE: ReadonlySet<PrStep> = new Set([
  'resolve-conflicts',
  'fix-errors',
  'draft',
]);
const CLOSED_TOO_EARLY = 'Korev closed before the merge was done.';

export interface MergeHost {
  state(): AppState;
  fetchPrs(urls: string[]): Promise<Map<string, PrStatus>>;
  showPrs(workspaceId: string, prs: Map<string, PrStatus>): void;
  target(workspace: Workspace, pr: PrStatus): Promise<Result<string>>;
  retarget(
    workspace: Workspace,
    pr: PrStatus,
    base: string,
  ): Promise<string | null>;
  merge(workspace: Workspace, pr: PrStatus): Promise<string | null>;
  isBusy(workspace: Workspace): boolean;
  hasUnpushedCommits(workspace: Workspace, pr: PrStatus): Promise<boolean>;
  finished(workspaceIds: string[], merged: MergingPr[]): Promise<void>;
  stopped(workspaceId: string, problem: string): void;
  save(): void;
  now(): Date;
  background(task: Promise<unknown>): void;
  wait(ms: number): Promise<void>;
  closing(): boolean;
}

export interface MissionMerges {
  start(missionId: string, confirmed: MergingPr[]): Promise<Result>;
  stop(missionId: string): void;
  isRunning(workspaceId: string): boolean;
  holds(workspaceId: string): boolean;
  settle(workspaceId: string): void;
  interruptAll(): void;
}

function fail(message: string): Result<never> {
  return { ok: false, message };
}

function sameList(shown: MergingPr[], current: MergingPr[]): boolean {
  const identity = (prs: MergingPr[]) =>
    JSON.stringify(
      prs.map(({ url, headRefOid, baseRefName }) => [
        url,
        headRefOid,
        baseRefName,
      ]),
    );
  return identity(shown) === identity(current);
}

const notReady = (pr: PrStatus) =>
  `#${pr.number} is not ready: ${PR_STEPS[nextPrStep(pr)].label}.`;

const autoMergeNote = (pr: PrStatus) =>
  pr.mergeQueued
    ? ' GitHub still merges it by itself when that is solved, because auto-merge is on.'
    : '';

const isMerged = (pr: PrStatus | undefined) => pr?.state === 'MERGED';

export function createMissionMerges(host: MergeHost): MissionMerges {
  const stopRequested = new WeakSet<MissionMerge>();

  function missionOf(id: string): Mission | undefined {
    return findMission(missions(host.state()), id);
  }

  function holderOf(id: string): Workspace | null {
    if (!host.state().workspaces.some(({ merge }) => merge)) return null;
    const mission = missionOf(id);
    return mission ? missionMergeHolder(mission) : null;
  }

  function workspaceOf(pr: MergingPr): Workspace {
    const found = host
      .state()
      .workspaces.find(({ id }) => id === pr.workspaceId);
    if (!found) throw new Error(`The workspace of #${pr.number} is gone`);
    return found;
  }

  async function look(unit: MergingPr[]): Promise<(PrStatus | undefined)[]> {
    const found = await host.fetchPrs(unit.map(({ url }) => url));
    for (const workspaceId of new Set(unit.map((pr) => pr.workspaceId)))
      host.showPrs(workspaceId, found);
    return unit.map(({ url }) => found.get(url));
  }

  function mark(prs: MergingPr[], state: MergingPr['state']) {
    for (const pr of prs) pr.state = state;
    host.save();
  }

  function expectedBase(record: MissionMerge, confirmed: MergingPr): string {
    const below = record.prs.find(
      (pr) =>
        pr.state === 'merged' &&
        pr.repoId === confirmed.repoId &&
        pr.headRefName === confirmed.baseRefName,
    );
    return below ? expectedBase(record, below) : confirmed.baseRefName;
  }

  async function whyNot(
    record: MissionMerge,
    confirmed: MergingPr,
    pr: PrStatus | undefined,
    movedTo: string | null,
  ): Promise<string | null> {
    if (!pr) return `Korev could not read #${confirmed.number} from GitHub.`;
    const name = `#${pr.number}`;
    if (pr.state === 'MERGED') return null;
    if (pr.state === 'CLOSED') return `${name} was closed.`;
    if (pr.headRefOid !== confirmed.headRefOid)
      return `${name} has new commits since you confirmed.`;
    const base = expectedBase(record, confirmed);
    if (![base, confirmed.baseRefName, movedTo].includes(pr.baseRefName))
      return `${name} now goes into ${pr.baseRefName}, not into ${base}.`;
    if (!MERGE_STEPS.has(nextPrStep(pr))) return notReady(pr);
    const workspace = workspaceOf(confirmed);
    if (host.isBusy(workspace))
      return `${name} is not finished: its agent is paused or still works.`;
    if (await host.hasUnpushedCommits(workspace, pr))
      return `${name} does not have the last commits of its agent. Ask the agent to push them.`;
    return null;
  }

  // GitHub needs a moment to work out again whether a pull request can merge
  // after another one went into the same branch.
  async function readyToMerge(
    record: MissionMerge,
    unit: MergingPr[],
  ): Promise<Result<PrStatus[]>> {
    const workspace = workspaceOf(unit[0]);
    let movedTo: string | null = null;
    for (let tries = 1; ; tries++) {
      const prs = await look(unit);
      if (host.closing()) return fail(CLOSED_TOO_EARLY);
      for (const [index, confirmed] of unit.entries()) {
        const problem = await whyNot(record, confirmed, prs[index], movedTo);
        if (problem) return fail(problem);
      }
      const found = prs.filter((pr) => pr !== undefined);
      const bottom = found.find((pr) => !isMerged(pr));
      if (!bottom) return { ok: true, value: found };
      const target = await host.target(workspace, bottom);
      if (!target.ok) return target;
      const moves = target.value !== bottom.baseRefName;
      const unknown = found.some(({ mergeable }) => mergeable === 'UNKNOWN');
      if (!moves && (!unknown || tries >= MAX_TRIES))
        return { ok: true, value: found };
      if (tries >= MAX_TRIES)
        return fail(`#${bottom.number} still goes into ${bottom.baseRefName}.`);
      if (moves) {
        const refused = await host.retarget(workspace, bottom, target.value);
        if (refused) return fail(`#${bottom.number}: ${refused}`);
        movedTo = target.value;
      }
      await host.wait(RETRY_MS);
    }
  }

  async function untilMerged(
    record: MissionMerge,
    unit: MergingPr[],
    refused: string | null,
  ): Promise<string | null> {
    const top = unit.at(-1)!;
    for (let tries = 1; ; ) {
      const prs = await look(unit);
      mark(
        unit.filter((_, index) => isMerged(prs[index])),
        'merged',
      );
      if (prs.every(isMerged)) return null;
      if (refused) return `#${top.number}: ${refused}`;
      const closed = prs.find((pr) => pr?.state === 'CLOSED');
      if (closed) return `#${closed.number} was closed.`;
      const blocked = prs.find(
        (pr) => pr && CANNOT_MERGE_ANY_MORE.has(nextPrStep(pr)),
      );
      if (blocked) return notReady(blocked) + autoMergeNote(blocked);
      const queued = prs.some((pr) => pr?.mergeQueued);
      const cannotSee = prs.includes(undefined) && top.state === 'queued';
      if (queued && top.state !== 'queued')
        mark(
          unit.filter(({ state }) => state !== 'merged'),
          'queued',
        );
      if (!queued && !cannotSee)
        tries += top.state === 'queued' ? MAX_TRIES : 1;
      if (tries > MAX_TRIES) return `GitHub has not merged #${top.number}.`;
      if (host.closing() || stopRequested.has(record)) return null;
      await host.wait(queued || cannotSee ? QUEUE_POLL_MS : RETRY_MS);
    }
  }

  async function mergeUnit(
    record: MissionMerge,
    unit: MergingPr[],
  ): Promise<string | null> {
    mark(unit, 'merging');
    const ready = await readyToMerge(record, unit);
    if (!ready.ok) return ready.message;
    if (host.closing()) return CLOSED_TOO_EARLY;
    const top = ready.value.at(-1)!;
    const refused =
      isMerged(top) || top.mergeQueued
        ? null
        : await host
            .merge(workspaceOf(unit.at(-1)!), top)
            // Only GitHub knows if a merge whose command died went through.
            .catch(() => null);
    return untilMerged(record, unit, refused);
  }

  function halt(record: MissionMerge, error: string | null) {
    record.stoppedAt = host.now().toISOString();
    record.error = error;
    mark(
      record.prs.filter(({ state }) => state === 'merging'),
      'waiting',
    );
  }

  async function mergeAll(record: MissionMerge, prs: MergingPr[]) {
    for (const unit of mergeUnits(prs)) {
      if (host.closing()) return false;
      const problem = stopRequested.has(record)
        ? null
        : await mergeUnit(record, unit);
      if (host.closing()) return false;
      if (problem || unit.some(({ state }) => state !== 'merged')) {
        halt(record, problem);
        if (problem) host.stopped(unit[0].workspaceId, problem);
        return false;
      }
    }
    return true;
  }

  async function run(
    mission: Mission,
    holder: Workspace,
    record: MissionMerge,
    prs: MergingPr[],
  ) {
    try {
      if (!(await mergeAll(record, prs))) return;
    } catch (error) {
      halt(record, errorMessage(error));
      return host.stopped(holder.id, errorMessage(error));
    }
    delete holder.merge;
    host.save();
    await host
      .finished(
        mission.workspaces.map(({ id }) => id),
        record.prs,
      )
      // The next poll refreshes what this one could not.
      .catch(() => undefined);
  }

  return {
    async start(missionId, confirmed) {
      const mission = missionOf(missionId);
      if (!mission) return fail('This mission is gone.');
      const earlier = missionMergeHolder(mission);
      if (earlier?.merge && !earlier.merge.stoppedAt)
        return fail('Korev is already merging this mission.');
      const { ready } = mergePlan(host.state(), mission);
      if (!sameList(confirmed, ready))
        return fail('The pull requests changed. Check the list again.');
      if (!ready.length) return fail('Nothing is ready to merge.');
      const holder = earlier ?? mission.workspaces[0];
      const done = (earlier?.merge?.prs ?? []).filter(
        ({ state }) => state === 'merged',
      );
      const record: MissionMerge = {
        prs: [...done, ...ready],
        stoppedAt: null,
        error: null,
      };
      holder.merge = record;
      host.save();
      host.background(run(mission, holder, record, ready));
      return { ok: true, value: undefined };
    },

    stop(missionId) {
      const holder = holderOf(missionId);
      if (!holder?.merge) return;
      if (holder.merge.stoppedAt) delete holder.merge;
      else stopRequested.add(holder.merge);
      host.save();
    },

    isRunning(workspaceId) {
      const merge = holderOf(workspaceId)?.merge;
      return Boolean(merge && !merge.stoppedAt);
    },

    holds: (workspaceId) => holderOf(workspaceId) !== null,

    settle(workspaceId) {
      const holder = holderOf(workspaceId);
      if (!holder?.merge?.stoppedAt) return;
      const known = Object.values(host.state().runtime).flatMap(
        ({ prs }) => prs,
      );
      const settled = (pr: MergingPr) =>
        pr.state === 'merged' ||
        known.some(({ url, state }) => url === pr.url && state !== 'OPEN');
      if (!holder.merge.prs.every(settled)) return;
      delete holder.merge;
      host.save();
    },

    interruptAll() {
      for (const { merge } of host.state().workspaces)
        if (merge && !merge.stoppedAt) halt(merge, CLOSED_TOO_EARLY);
    },
  };
}
