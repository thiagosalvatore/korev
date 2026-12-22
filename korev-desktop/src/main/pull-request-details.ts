import type { PullRequestDetails, Result } from '../shared/model';
import type { PrReview } from '../shared/pr-review';
import { errorMessage, type Context } from './context';
import { originGithubUrl } from './git';
import { fetchPrThreads, fetchReviewStatus } from './pull-requests';

const GH_TIMEOUT_MS = 60_000;
const GITHUB_URL = 'https://github.com/';
const FIELDS =
  'number,url,title,author,body,headRefOid,headRefName,baseRefName,isDraft,state';
const MAX_READS = 3;
const LOOK_FIRST =
  'Your review may be on GitHub. Look there before you post it again.';
const REFUSED = /HTTP 4\d\d/;

type PrJson = Pick<
  PullRequestDetails,
  | 'number'
  | 'url'
  | 'title'
  | 'body'
  | 'state'
  | 'isDraft'
  | 'headRefOid'
  | 'headRefName'
  | 'baseRefName'
> & { author: { login: string } | null };

async function runGh(
  ctx: Context,
  cwd: string,
  args: string[],
  stdin?: string,
): Promise<string> {
  const result = await ctx.deps.run('gh', args, {
    cwd,
    env: ctx.deps.env,
    timeoutMs: GH_TIMEOUT_MS,
    stdin,
  });
  if (result.exitCode === 0) return result.stdout;
  throw new Error(
    [result.stderr.trim(), githubErrors(result.stdout)]
      .filter(Boolean)
      .join(' ') || `gh ${args[0]} ${args[1]} failed`,
  );
}

function githubErrors(reply: string): string {
  try {
    const { errors = [] } = JSON.parse(reply) as {
      errors?: (string | { message?: string })[];
    };
    return errors
      .map((error) => (typeof error === 'string' ? error : error.message))
      .filter(Boolean)
      .join(' ');
  } catch {
    return '';
  }
}

const reviewStatus = (ctx: Context, cwd: string, url: string) =>
  fetchReviewStatus(ctx.deps.run, ctx.deps.env, cwd, url);

export async function readPullRequest(
  ctx: Context,
  repoId: string,
  number: number,
): Promise<Result<PullRequestDetails>> {
  try {
    const { path: cwd } = ctx.repo(repoId);
    const gh = (...args: string[]) => runGh(ctx, cwd, args);
    // With only a number, gh reads the upstream repository of a fork.
    const origin = await originGithubUrl(ctx.git, cwd);
    const ref = origin ? `${origin}/pull/${number}` : String(number);
    for (let read = 0; read < MAX_READS; read++) {
      const pr = JSON.parse(
        await gh('pr', 'view', ref, '--json', FIELDS),
      ) as PrJson;
      const [diff, threads] = await Promise.all([
        gh('pr', 'diff', ref).then(
          (patch) => ({ patch, patchError: null }),
          (error: unknown) => ({ patch: '', patchError: errorMessage(error) }),
        ),
        fetchPrThreads(ctx.deps.run, ctx.deps.env, cwd, pr.url),
      ]);
      // Read last: an equal head commit proves that the diff belongs to it.
      const status = await reviewStatus(ctx, cwd, pr.url);
      if (!status) throw new Error('GitHub did not send your review status.');
      if (status.headRefOid !== pr.headRefOid) continue;
      const author = pr.author?.login ?? '';
      return {
        ok: true,
        value: {
          ...pr,
          ...diff,
          repoId,
          author,
          threads,
          isYours: author === status.viewer,
          yourReview: status.latestReview,
        },
      };
    }
    throw new Error('New commits keep arriving. Try again in a moment.');
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

export async function postPrReview(
  ctx: Context,
  repoId: string,
  number: number,
  { verdict, headRefOid, previousReviewId, body, comments }: PrReview,
): Promise<Result> {
  const { path: cwd } = ctx.repo(repoId);
  const origin = await originGithubUrl(ctx.git, cwd);
  try {
    const repo = origin?.slice(GITHUB_URL.length) ?? '{owner}/{repo}';
    const review = {
      event: verdict,
      commit_id: headRefOid,
      body,
      comments: comments.map((comment) => ({
        path: comment.file,
        line: comment.line,
        side: 'RIGHT',
        body: comment.body,
      })),
    };
    await runGh(
      ctx,
      cwd,
      [
        'api',
        `repos/${repo}/pulls/${number}/reviews`,
        '--method',
        'POST',
        '--input',
        '-',
      ],
      JSON.stringify(review),
    );
    return { ok: true, value: undefined };
  } catch (error) {
    const message = errorMessage(error);
    if (REFUSED.test(message)) return { ok: false, message };
    // Without an answer, GitHub may still have the review: a second one would reach the author twice.
    const status =
      origin && (await reviewStatus(ctx, cwd, `${origin}/pull/${number}`));
    if (!status) return { ok: false, message: `${message} ${LOOK_FIRST}` };
    const arrived = (status.latestReview?.id ?? null) !== previousReviewId;
    return arrived ? { ok: true, value: undefined } : { ok: false, message };
  }
}
