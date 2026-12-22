import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type {
  AppState,
  PrComment,
  PrThread,
  PullRequestDetails,
} from '../../../shared/model';
import type { PrReview } from '../../../shared/pr-review';
import { getUi, resetUiForTests, setUi } from '../../ui-store';
import { PullRequestPage } from './PullRequestPage';

const URL = 'https://github.com/acme/web/pull/5';
const OTHER_URL = 'https://github.com/acme/web/pull/6';
const OTHER_DRAFT = {
  id: 'x',
  file: 'a.ts',
  line: 1,
  code: 'a',
  body: 'Later',
};

const PR: PullRequestDetails = {
  repoId: 'web',
  number: 5,
  url: URL,
  title: 'Rate limits',
  author: 'jordan',
  body: '',
  state: 'OPEN',
  isDraft: false,
  headRefOid: 'commit-one',
  headRefName: 'limits',
  baseRefName: 'main',
  patch:
    'diff --git a/limits.ts b/limits.ts\n--- a/limits.ts\n+++ b/limits.ts\n@@ -1 +1,2 @@\n a\n+const limit = 10;',
  patchError: null,
  threads: [],
  isYours: false,
  yourReview: null,
};

const STATE = {
  repos: [{ id: 'web', name: 'acme-web' }],
  workspaces: [],
  askChats: [],
  runningSessions: [],
} as unknown as AppState;

let pr = PR;
let posted: unknown = { ok: true };
const call = vi.fn(async (method: string, _args: unknown[]) =>
  method === 'pullRequest' ? { ok: true, value: pr } : posted,
);

beforeEach(() => {
  window.korev = { call, on: () => () => {} } as unknown as Window['korev'];
  setUi({ prDrafts: { [OTHER_URL]: [OTHER_DRAFT] } });
});

afterEach(() => {
  cleanup();
  call.mockClear();
  resetUiForTests();
  pr = PR;
  posted = { ok: true };
});

const click = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));

async function openAndComment() {
  render(<PullRequestPage state={STATE} repoId="web" number={5} />);
  await screen.findByRole('region', { name: 'limits.ts' });
  click('2');
  fireEvent.change(screen.getByRole('textbox', { name: 'Comment' }), {
    target: { value: 'Why 10?' },
  });
  click('Add comment');
}

const reviews = () =>
  call.mock.calls
    .filter(([method]) => method === 'postPrReview')
    .map(([, args]) => args as [string, number, PrReview]);

it('posts only the comments of this pull request, on the commit that you read', async () => {
  await openAndComment();
  expect(reviews()).toEqual([]);
  click('Ask for changes');

  await waitFor(() => expect(getUi().prDrafts[URL]).toBeUndefined());
  expect(getUi().prDrafts[OTHER_URL]).toEqual([OTHER_DRAFT]);
  const [[repoId, number, review]] = reviews();
  expect([repoId, number]).toEqual(['web', 5]);
  expect(review).toMatchObject({
    verdict: 'REQUEST_CHANGES',
    headRefOid: 'commit-one',
    comments: [{ file: 'limits.ts', line: 2, body: 'Why 10?' }],
  });
});

it('keeps your comments when GitHub does not accept the review', async () => {
  posted = { ok: false, message: 'Validation failed' };
  await openAndComment();
  click('Approve with 1 comment');
  await waitFor(() => expect(reviews()).toHaveLength(1));
  await waitFor(() =>
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Post 1 comment' })
        .disabled,
    ).toBe(false),
  );
  expect(getUi().prDrafts[URL]).toHaveLength(1);
});

it('keeps the lines of your comments when it cannot read the changes', async () => {
  const draft = { ...OTHER_DRAFT, file: 'limits.ts' };
  setUi({ prDrafts: { [URL]: [draft] } });
  pr = { ...PR, patch: '', patchError: 'timeout' };
  render(<PullRequestPage state={STATE} repoId="web" number={5} />);
  const ask = await screen.findByRole<HTMLButtonElement>('button', {
    name: 'Ask for changes',
  });
  expect(ask.disabled).toBe(true);
  expect(screen.queryByText(/The code of these comments changed/)).toBeNull();
});

it('shows a thread on a removed line at that line', async () => {
  const patch = PR.patch.replace('+1,2 @@\n a', '+1 @@\n-old limit');
  const comment = {
    id: 'c1',
    author: 'ana',
    body: 'Why remove it?',
    createdAt: '2026-12-01T10:00:00Z',
  } as PrComment;
  const thread: PrThread = {
    id: 't1',
    path: 'limits.ts',
    line: 1,
    isOnOldLine: true,
    diffHunk: '',
    isResolved: false,
    isOutdated: false,
    comments: [comment],
  };
  pr = { ...PR, patch, threads: [thread] };
  render(<PullRequestPage state={STATE} repoId="web" number={5} />);
  const note = await screen.findByText('Why remove it?');
  const added = screen.getByRole('button', { name: '1' });
  expect(
    note.compareDocumentPosition(added) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

it('lets you approve again after new commits', async () => {
  const review = { id: 'r1', state: 'APPROVED', commitOid: 'older' };
  pr = { ...PR, yourReview: review };
  render(<PullRequestPage state={STATE} repoId="web" number={5} />);
  await screen.findByText(/You approved, but the code changed after that/);
  click('Approve');
  await waitFor(() =>
    expect(reviews()[0][2]).toMatchObject({ previousReviewId: 'r1' }),
  );
});

it('does not offer to approve your own pull request', async () => {
  pr = { ...PR, isYours: true };
  await openAndComment();
  expect(screen.getByRole('button', { name: 'Post 1 comment' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Approve/ })).toBeNull();
});
