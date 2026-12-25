import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { missions } from '../../shared/missions';
import type { AppState, InboxPullRequest } from '../../shared/model';
import { getUi, resetUiForTests, setUi } from '../ui-store';
import { PullRequestsPage } from './PullRequestsPage';
import { PullRequestPage } from './review/PullRequestPage';

const urlOf = (repo: string, number: number) =>
  `https://github.com/acme/${repo}/pull/${number}`;

function pr(
  repo: string,
  number: number,
  title: string,
  patch: Partial<InboxPullRequest> = {},
): InboxPullRequest {
  return {
    repoId: repo,
    reason: 'authored',
    number,
    title,
    url: urlOf(repo, number),
    author: 'me',
    isDraft: false,
    headRefName: `branch-${number}`,
    baseRefName: 'main',
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    reviewDecision: null,
    mergeable: 'MERGEABLE',
    checks: 'success',
    unresolvedThreads: 0,
    hasApproval: false,
    requestedAsCodeOwner: false,
    ...patch,
  };
}

const INBOX = [
  pr('api', 7, 'Export endpoint'),
  pr('web', 9, 'Fix a typo'),
  pr('web', 8, 'Export menu', { checks: 'failure' }),
  pr('web', 5, 'Rate limits', { reason: 'review-requested', author: 'jordan' }),
];

const answers: Record<string, () => unknown> = {};
const call = vi.fn(async (method: string) => answers[method]?.() ?? null);

function lane(id: string, repoId: string, number: number) {
  return {
    id,
    repoId,
    name: 'Export invoices',
    label: null,
    branch: id,
    createdAt: '2026-01-01',
    groupId: 'mission',
    archivedAt: null,
    prs: [{ url: urlOf(repoId, number) }],
    prProblemsDismissed: [],
    sessions: [],
  };
}

const STATE = {
  repos: [
    { id: 'api', name: 'acme-api' },
    { id: 'web', name: 'acme-web' },
  ],
  workspaces: [lane('api-lane', 'api', 7), lane('web-lane', 'web', 8)],
  askChats: [],
  runs: [],
  unattendedQueue: [],
  runningSessions: [],
  waitingSessions: [],
  runtime: {},
  settings: { keepPrsReady: false },
} as unknown as AppState;

beforeEach(() => {
  window.korev = { call, on: () => () => {} } as unknown as Window['korev'];
  setUi({ newUi: true });
  answers.pullRequestInbox = () => ({ ok: true, value: INBOX });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  resetUiForTests();
});

async function showEveryPullRequest() {
  fireEvent.click(await screen.findByRole('tab', { name: /^All/ }));
}

const rowIn = (region: string, name: string) =>
  within(screen.getByRole('region', { name: region })).getByRole('button', {
    name,
  });

it('puts your pull requests under their mission, and opens the mission', async () => {
  const all = missions(STATE);
  render(<PullRequestsPage state={STATE} missions={all} />);
  await showEveryPullRequest();

  const group = screen.getByRole('list', { name: all[0].title });
  expect(within(group).getAllByRole('listitem')).toHaveLength(2);
  expect(rowIn('Yours', '#8 Export menu').textContent).toContain(
    'Checks failing',
  );
  fireEvent.click(rowIn('Yours', '#8 Export menu'));
  expect(getUi().missionPage).toEqual({ kind: 'mission', id: all[0].id });

  fireEvent.click(rowIn('Yours', '#9 Fix a typo'));
  expect(getUi().missionPage).toMatchObject({ number: 9 });
});

it('opens a pull request of a teammate on its own page', async () => {
  render(<PullRequestsPage state={STATE} missions={missions(STATE)} />);
  await screen.findByRole('region', { name: 'From your teammates' });
  fireEvent.click(rowIn('From your teammates', '#5 Rate limits'));
  expect(getUi().missionPage).toEqual({
    kind: 'pull-request',
    repoId: 'web',
    number: 5,
  });
});

it('opens a pull request of an archived mission on its own page', async () => {
  const state = {
    ...STATE,
    workspaces: STATE.workspaces.map((workspace) => ({
      ...workspace,
      archivedAt: '2026-01-02',
    })),
  };
  render(<PullRequestsPage state={state} missions={missions(state)} />);
  await showEveryPullRequest();
  fireEvent.click(rowIn('Yours', '#8 Export menu'));
  expect(getUi().missionPage).toMatchObject({
    kind: 'pull-request',
    number: 8,
  });
});

it('starts on what needs your review, and shows the rest in the other views', async () => {
  render(<PullRequestsPage state={STATE} missions={missions(STATE)} />);
  expect(await screen.findByText('Rate limits')).toBeTruthy();
  expect(screen.queryByRole('region', { name: 'Yours' })).toBeNull();

  fireEvent.click(screen.getByRole('tab', { name: /^Needs attention/ }));
  expect(screen.getByText('Export menu')).toBeTruthy();
  expect(screen.queryByText('Fix a typo')).toBeNull();
  expect(
    screen.queryByRole('region', { name: 'From your teammates' }),
  ).toBeNull();
});

it('says that nobody waits for your review', async () => {
  answers.pullRequestInbox = () => ({ ok: true, value: INBOX.slice(0, 3) });
  render(<PullRequestsPage state={STATE} missions={missions(STATE)} />);
  expect(
    await screen.findByText('Nobody is waiting for your review.'),
  ).toBeTruthy();
});

it.each([
  ['Review', 'reviewPullRequest', ['web', 5]],
  ['Explain', 'startExplainer', [{ kind: 'pr', repoId: 'web', number: 5 }]],
])('starts %s from the list, and stays on it', async (name, method, args) => {
  answers[method] = () => ({ ok: true, value: { askChatId: 'ask' } });
  setUi({ missionPage: { kind: 'pull-requests' } });
  render(<PullRequestsPage state={STATE} missions={missions(STATE)} />);
  await screen.findByText('Rate limits');

  const button = rowIn('From your teammates', name);
  fireEvent.click(button);
  await waitFor(() => expect(call).toHaveBeenCalledWith(method, args));
  await waitFor(() => expect(button).toHaveProperty('disabled', false));
  expect(getUi().missionPage).toEqual({ kind: 'pull-requests' });
});

function explained(status: string, runningSessions: string[] = []): AppState {
  const explainer = {
    target: { kind: 'pr', repoId: 'web', number: 5 },
    url: urlOf('web', 5),
    status,
  };
  return {
    ...STATE,
    askChats: [
      { id: 'ask', repoIds: ['web'], session: { id: 'chat', explainer } },
    ],
    runningSessions,
  } as unknown as AppState;
}

it.each([
  ['Explaining', explained('writing', ['chat'])],
  ['Open explanation', explained('ready')],
])('opens the explanation with %s', async (name, state) => {
  render(<PullRequestsPage state={state} missions={[]} />);
  await screen.findByText('Rate limits');
  fireEvent.click(rowIn('From your teammates', name));
  expect(getUi().missionPage).toEqual({ kind: 'mission', id: 'ask' });
  expect(call).not.toHaveBeenCalledWith('startExplainer', expect.anything());
});

it('offers Explain again after an explanation failed', async () => {
  render(<PullRequestsPage state={explained('failed')} missions={[]} />);
  await screen.findByText('Rate limits');
  expect(rowIn('From your teammates', 'Explain')).toBeTruthy();
});

it('checks out a pull request of an archived mission from the menu', async () => {
  answers.createWorkspaces = () => ({ ok: true, value: [{ id: 'new' }] });
  const state = {
    ...STATE,
    workspaces: [
      { ...lane('old', 'web', 5), archivedAt: '2026-01-02' },
    ] as unknown as AppState['workspaces'],
  };
  render(<PullRequestsPage state={state} missions={missions(state)} />);
  await screen.findByText('Rate limits');
  fireEvent.click(
    rowIn('From your teammates', 'More actions for #5 Rate limits'),
  );
  fireEvent.click(screen.getByRole('menuitem', { name: 'Check out' }));
  await waitFor(() =>
    expect(getUi().missionPage).toEqual({ kind: 'mission', id: 'new' }),
  );
});

it('uses the live workspace of a pull request that also has an archived one', async () => {
  const state = {
    ...STATE,
    workspaces: [
      { ...lane('old', 'web', 5), archivedAt: '2026-01-02' },
      { ...lane('live', 'web', 5), keepPrReady: false, pausePrReady: false },
    ] as unknown as AppState['workspaces'],
  };
  render(<PullRequestsPage state={state} missions={missions(state)} />);
  await screen.findByText('Rate limits');
  const openMenu = () =>
    fireEvent.click(
      rowIn('From your teammates', 'More actions for #5 Rate limits'),
    );

  openMenu();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Keep ready' }));
  expect(call).toHaveBeenCalledWith('setKeepPrReady', ['live', true]);
  openMenu();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Open its mission' }));
  expect(getUi().missionPage).toEqual({ kind: 'mission', id: 'live' });
});

it('keeps the actions when GitHub does not give the changes', async () => {
  answers.pullRequest = () => ({
    ok: true,
    value: {
      ...pr('web', 5, 'Rate limits'),
      body: 'Why',
      patch: '',
      patchError: 'diff too large',
      threads: [],
    },
  });
  render(<PullRequestPage state={STATE} repoId="web" number={5} />);
  expect((await screen.findByRole('alert')).textContent).toContain(
    'diff too large',
  );
  expect(screen.getByRole('button', { name: 'Check out' })).toBeTruthy();
});

it('says why it cannot read a pull request, and tries again', async () => {
  answers.pullRequest = () => ({ ok: false, message: 'diff too large' });
  render(<PullRequestPage state={STATE} repoId="web" number={5} />);
  await screen.findByText('diff too large');
  answers.pullRequest = () => ({
    ok: true,
    value: {
      ...pr('web', 5, 'Rate limits'),
      body: '',
      patchError: null,
      threads: [],
      patch:
        'diff --git a/limits.ts b/limits.ts\n--- a/limits.ts\n+++ b/limits.ts\n@@ -1 +1,2 @@\n a\n+const limit = 10;',
    },
  });
  fireEvent.click(screen.getByRole('button', { name: /again/i }));
  await waitFor(() =>
    expect(
      screen.getByRole('region', { name: 'limits.ts' }).textContent,
    ).toContain('const limit = 10;'),
  );
});
