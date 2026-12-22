import type { PullRequestDetails, Result, ViewerReview } from '../shared/model';
import type { PrReview } from '../shared/pr-review';
import { errorMessage, type Context } from './context';
import { originGithubUrl } from './git';
import { fetchPrThreads } from './pull-requests';

const GH_TIMEOUT_MS = 60_000;
const GITHUB_URL = 'https://github.com/';
const FIELDS =
  'number,url,title,author,body,headRefOid,headRefName,baseRefName,isDraft,state';
const VIEWER_QUERY = `query($url: URI!) {
  resource(url: $url) {
    ... on PullRequest { viewerDidAuthor viewerLatestReview { state } }
  }
}`;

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

interface ViewerJson {
  data?: {
    resource?: {
      viewerDidAuthor?: boolean;
      viewerLatestReview?: { state: ViewerReview } | null;
    } | null;
  };
}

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
    const [view, diff] = await Promise.all([
      gh('pr', 'view', ref, '--json', FIELDS),
      gh('pr', 'diff', ref).then(
        (patch) => ({ patch, patchError: null }),
        (error: unknown) => ({ patch: '', patchError: errorMessage(error) }),
      ),
    ]);
    const pr = JSON.parse(view) as PrJson;
    const [threads, viewer] = await Promise.all([
      fetchPrThreads(ctx.deps.run, ctx.deps.env, cwd, pr.url),
      gh('api', 'graphql', '-f', `query=${VIEWER_QUERY}`, '-f', `url=${pr.url}`)
        .then((reply) => (JSON.parse(reply) as ViewerJson).data?.resource)
        .catch(() => null),
    ]);
    return {
      ok: true,
      value: {
        ...pr,
        ...diff,
        repoId,
        author: pr.author?.login ?? '',
        threads,
        viewerDidAuthor: viewer?.viewerDidAuthor === true,
        viewerReview: viewer?.viewerLatestReview?.state ?? null,
      },
    };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

export async function postPrReview(
  ctx: Context,
  repoId: string,
  number: number,
  { verdict, headRefOid, body, comments }: PrReview,
): Promise<Result> {
  try {
    const { path: cwd } = ctx.repo(repoId);
    const origin = await originGithubUrl(ctx.git, cwd);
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
    return { ok: false, message: errorMessage(error) };
  }
}
