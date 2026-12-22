import { expect, it } from 'vitest';
import type { PrReview } from '../shared/pr-review';
import type { Context } from './context';
import type { CommandOptions } from './command-runner';
import { postPrReview, readPullRequest } from './pull-request-details';

const REVIEW: PrReview = {
  verdict: 'APPROVE',
  headRefOid: 'head1',
  previousReviewId: null,
  body: '',
  comments: [],
};

interface GithubState {
  heads: string[];
  reviewId: string | null;
  postFails: string;
}

function setup({ heads, reviewId, postFails }: GithubState) {
  const calls: string[] = [];
  const reply = (args: string[]) => {
    const asked = args.join(' ');
    if (asked.startsWith('pr view')) {
      const headRefOid = heads.length > 1 ? heads.shift() : heads[0];
      return { headRefOid, url: 'pr-url', author: { login: 'ana' } };
    }
    if (asked.startsWith('pr diff')) return `diff of ${heads[0]}`;
    return {
      data: {
        viewer: { login: 'me' },
        resource: {
          state: 'OPEN',
          headRefOid: heads[0],
          viewerLatestReview: reviewId && { id: reviewId, state: 'APPROVED' },
        },
      },
    };
  };
  const run = async (file: string, args: string[], _: CommandOptions) => {
    calls.push(args.join(' '));
    if (args.includes('POST'))
      return { exitCode: 1, stdout: '', stderr: postFails };
    const answer = reply(args);
    const stdout = typeof answer === 'string' ? answer : JSON.stringify(answer);
    return { exitCode: 0, stdout, stderr: '' };
  };
  const git = { tryRun: async () => 'https://github.com/acme/web.git' };
  const ctx = {
    git,
    deps: { run, env: {} },
    repo: () => ({ path: '/web' }),
  } as unknown as Context;
  return { ctx, calls };
}

it('reads again when a commit arrives between the diff and its head', async () => {
  const { ctx } = setup({
    heads: ['head1', 'head2'],
    reviewId: null,
    postFails: '',
  });
  const result = await readPullRequest(ctx, 'web', 5);
  expect(result).toMatchObject({
    ok: true,
    value: { headRefOid: 'head2', patch: 'diff of head2' },
  });
});

it('takes a review as posted when only the answer of GitHub got lost', async () => {
  const { ctx } = setup({
    heads: ['head1'],
    reviewId: 'new',
    postFails: 'connection reset',
  });
  expect(await postPrReview(ctx, 'web', 5, REVIEW)).toEqual({
    ok: true,
    value: undefined,
  });
});

it('reports a review that GitHub refused, without another question', async () => {
  const { ctx, calls } = setup({
    heads: ['head1'],
    reviewId: 'new',
    postFails: 'gh: Unprocessable Entity (HTTP 422)',
  });
  expect(await postPrReview(ctx, 'web', 5, REVIEW)).toMatchObject({
    ok: false,
  });
  expect(calls).toHaveLength(1);
});
