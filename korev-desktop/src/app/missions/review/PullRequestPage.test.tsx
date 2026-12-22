import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AppState, PullRequestDetails } from '../../../shared/model';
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
  viewerDidAuthor: false,
  viewerReview: null,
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

it('does not offer to approve your own pull request', async () => {
  pr = { ...PR, viewerDidAuthor: true };
  await openAndComment();
  expect(screen.getByRole('button', { name: 'Post 1 comment' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Approve/ })).toBeNull();
});
