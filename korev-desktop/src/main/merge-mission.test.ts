import { beforeEach, describe, expect, it } from 'vitest';
import { mergePlan } from '../shared/merge-order';
import { missions } from '../shared/missions';
import type { AppState, PrStatus, Result, Workspace } from '../shared/model';
import { createMissionMerges, type MergeHost } from './merge-mission';

const API = 'https://github.com/acme/api/pull/214';
const WEB = 'https://github.com/acme/web/pull/92';

function pr(url: string, head: string): PrStatus {
  return {
    number: Number(url.split('/').pop()),
    url,
    title: head,
    state: 'OPEN',
    isDraft: false,
    mergeable: 'MERGEABLE',
    reviewDecision: null,
    headRefName: head,
    headRefOid: `${head}-1`,
    baseRefName: 'main',
    checks: [],
    stack: null,
    unansweredThreads: [],
  } as unknown as PrStatus;
}

function lane(id: string, repoId: string, day: number): Workspace {
  return {
    id,
    repoId,
    branch: id,
    name: id,
    label: null,
    createdAt: `2026-01-0${day}`,
    groupId: 'mission',
    archivedAt: null,
    sessions: [],
    prs: [],
    prProblemsDismissed: [],
    prReadyHandled: [],
  } as unknown as Workspace;
}

describe('merging a mission', () => {
  let github: Record<string, PrStatus>;
  let state: AppState;
  let merged: string[];
  let finished: string[];
  let stops: string[][];
  let onMerge: (url: string) => string | null;
  let onWait: () => void;
  let busy: boolean;
  let unpushed: boolean;
  let closing: boolean;
  let work: Promise<unknown>[];
  let merges: ReturnType<typeof createMissionMerges>;
  let target: (pr: PrStatus) => Result<string>;

  const accept = (url: string) => {
    github[url] = { ...github[url], state: 'MERGED' };
    return null;
  };

  const host = (): MergeHost => ({
    state: () => state,
    fetchPrs: async (urls) =>
      new Map(urls.flatMap((url) => (github[url] ? [[url, github[url]]] : []))),
    showPrs: (workspaceId, prs) => {
      const runtime = state.runtime[workspaceId];
      runtime.prs = runtime.prs.map((entry) => prs.get(entry.url) ?? entry);
    },
    target: async (_workspace, entry) => target(entry),
    retarget: async (_workspace, entry, base) => {
      github[entry.url] = { ...github[entry.url], baseRefName: base };
      return null;
    },
    merge: async (_workspace, entry) => {
      merged.push(entry.url);
      return onMerge(entry.url);
    },
    isBusy: () => busy,
    hasUnpushedCommits: async () => unpushed,
    finished: async (workspaceIds, prs) => {
      finished.push(...workspaceIds, ...prs.map(({ number }) => `#${number}`));
    },
    stopped: (workspaceId, problem) => void stops.push([workspaceId, problem]),
    save: () => undefined,
    now: () => new Date('2026-02-01T10:00:00Z'),
    background: (task) => void work.push(task),
    wait: async () => onWait(),
    closing: () => closing,
  });

  beforeEach(() => {
    github = { [API]: pr(API, 'endpoint'), [WEB]: pr(WEB, 'menu') };
    merged = [];
    finished = [];
    stops = [];
    work = [];
    onMerge = accept;
    onWait = () => undefined;
    busy = false;
    unpushed = false;
    closing = false;
    target = (entry) => ({ ok: true, value: entry.baseRefName });
    state = {
      repos: [],
      workspaces: [lane('endpoint', 'api', 1), lane('menu', 'web', 2)],
      askChats: [],
      runs: [],
      unattendedQueue: [],
      runningSessions: [],
      waitingSessions: [],
      settings: { keepPrsReady: false },
      runtime: {
        endpoint: { status: 'idle', prs: [github[API]] },
        menu: { status: 'idle', prs: [github[WEB]] },
      },
    } as unknown as AppState;
    merges = createMissionMerges(host());
  });

  const mission = () => missions(state)[0];
  const confirmed = () => mergePlan(state, mission()).ready;
  const record = () => state.workspaces[0].merge;
  const progress = () => record()?.prs.map((entry) => entry.state);

  async function merge(prs = confirmed()) {
    const started = await merges.start('endpoint', prs);
    await Promise.all(work);
    return started;
  }

  it('merges in order, holds the workspaces until the end, then hands them over', async () => {
    let held = false;
    onMerge = (url) => {
      held ||= merges.holds('endpoint') && merges.holds('menu');
      return accept(url);
    };
    expect((await merge()).ok).toBe(true);

    expect(merged).toEqual([API, WEB]);
    expect(held).toBe(true);
    expect(record()).toBeUndefined();
    expect(finished).toEqual(['endpoint', 'menu', '#214', '#92']);
  });

  it('refuses a list that is not the one Korev would merge now', async () => {
    const shown = confirmed();
    state.runtime.menu.prs = [{ ...github[WEB], headRefOid: 'menu-2' }];

    expect(await merge(shown)).toEqual({
      ok: false,
      message: 'The pull requests changed. Check the list again.',
    });
    expect(merged).toEqual([]);
  });

  it('stops at the second repository, survives a restart and continues only when told', async () => {
    onMerge = (url) =>
      url === WEB ? 'Required check "tests" failed' : accept(url);
    await merge();

    expect(progress()).toEqual(['merged', 'waiting']);
    expect(record()).toMatchObject({
      error: '#92: Required check "tests" failed',
      stoppedAt: '2026-02-01T10:00:00.000Z',
    });
    expect(merges.holds('endpoint')).toBe(true);
    expect(stops).toEqual([['menu', '#92: Required check "tests" failed']]);

    state = JSON.parse(JSON.stringify(state)) as AppState;
    merges = createMissionMerges(host());
    merges.interruptAll();
    expect(merged).toEqual([API, WEB]);
    expect(progress()).toEqual(['merged', 'waiting']);

    onMerge = accept;
    await merge();
    expect(merged).toEqual([API, WEB, WEB]);
    expect(record()).toBeUndefined();
    expect(finished).toContain('#214');
  });

  it('says that Korev closed when a merge was cut off', async () => {
    state.workspaces[0].merge = {
      prs: [{ ...confirmed()[0], state: 'merging' }],
      stoppedAt: null,
      error: null,
    };
    merges.interruptAll();
    expect(progress()).toEqual(['waiting']);
    expect(record()?.error).toBe('Korev closed before the merge was done.');
  });

  it.each([
    [
      'a new commit',
      () => (github[WEB] = { ...github[WEB], headRefOid: 'menu-2' }),
      '#92 has new commits since you confirmed.',
    ],
    [
      'another base branch',
      () => (github[WEB] = { ...github[WEB], baseRefName: 'release' }),
      '#92 now goes into release, not into main.',
    ],
    [
      'a closed pull request',
      () => (github[WEB] = { ...github[WEB], state: 'CLOSED' }),
      '#92 was closed.',
    ],
    [
      'a pull request that is a draft again',
      () => (github[WEB] = { ...github[WEB], isDraft: true }),
      '#92 is not ready: Draft.',
    ],
    [
      'an agent that works again',
      () => (busy = true),
      '#92 is not finished: its agent is paused or still works.',
    ],
    [
      'commits that are only on this Mac',
      () => (unpushed = true),
      '#92 does not have the last commits of its agent. Ask the agent to push them.',
    ],
  ])('stops before it merges %s', async (_name, change, message) => {
    onMerge = (url) => {
      if (url === API) change();
      return accept(url);
    };
    await merge();
    expect(merged).toEqual([API]);
    expect(record()?.error).toBe(message);
  });

  it('waits for the merge queue before it goes on, and does not call it merged', async () => {
    onMerge = (url) => {
      if (url !== API) return accept(url);
      github[API] = { ...github[API], mergeQueued: true };
      return null;
    };
    const seen: unknown[] = [];
    onWait = () => {
      seen.push(progress());
      accept(API);
    };
    await merge();
    expect(seen).toEqual([['queued', 'waiting']]);
    expect(merged).toEqual([API, WEB]);
  });

  it('stops when GitHub takes a pull request out of the queue', async () => {
    onMerge = () => {
      github[API] = { ...github[API], mergeQueued: true };
      return null;
    };
    onWait = () => {
      github[API] = { ...github[API], mergeQueued: false };
    };
    await merge();
    expect(merged).toEqual([API]);
    expect(record()?.error).toBe('GitHub has not merged #214.');
  });

  it('points an upper layer at the main branch once the layer below has merged', async () => {
    state.workspaces = [lane('endpoint', 'api', 1), lane('menu', 'api', 2)];
    github[WEB] = { ...github[WEB], baseRefName: 'endpoint' };
    state.runtime.menu.prs = [github[WEB]];
    target = (entry) => ({
      ok: true,
      value: entry.baseRefName === 'endpoint' ? 'main' : entry.baseRefName,
    });
    await merge();
    expect(merged).toEqual([API, WEB]);
    expect(github[WEB].baseRefName).toBe('main');
  });

  it('goes on after its own change of the base branch', async () => {
    github[WEB] = { ...github[WEB], baseRefName: 'merged-long-ago' };
    state.runtime.menu.prs = [github[WEB]];
    target = () => ({ ok: true, value: 'main' });
    await merge();
    expect(merged).toEqual([API, WEB]);
  });

  it('believes GitHub when the merge command dies but the merge went through', async () => {
    onMerge = (url) => {
      if (url === API) throw new Error('gh did not finish in time');
      return accept(url);
    };
    onWait = () => void accept(API);
    await merge();
    expect(merged).toEqual([API, WEB]);
    expect(record()).toBeUndefined();
  });

  it('stops waiting for a pull request that can no longer merge', async () => {
    github[API] = { ...github[API], mergeQueued: true };
    onWait = () => {
      github[API] = { ...github[API], mergeable: 'CONFLICTING' };
    };
    await merge();
    expect(record()?.error).toContain(
      '#214 is not ready: Resolve conflicts. GitHub still merges it',
    );
  });

  it('merges nothing more once Korev closes', async () => {
    github[API] = { ...github[API], mergeable: 'UNKNOWN' };
    onWait = () => {
      closing = true;
    };
    await merge();
    expect(merged).toEqual([]);
    merges.interruptAll();
    expect(record()?.error).toBe('Korev closed before the merge was done.');
  });

  it('lets go when you leave the rest open, or merge the rest on GitHub', async () => {
    onMerge = (url) => (url === WEB ? 'No' : accept(url));
    await merge();
    merges.stop('endpoint');
    expect(record()).toBeUndefined();

    await merge();
    expect(record()?.error).toBe('#92: No');
    state.runtime.menu.prs = [{ ...github[WEB], state: 'MERGED' }];
    merges.settle('menu');
    expect(record()).toBeUndefined();
  });
});
