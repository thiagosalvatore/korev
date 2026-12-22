import type { PullRequestDetails, Result } from '../shared/model';
import { errorMessage, type Context } from './context';
import { originGithubUrl } from './git';

const GH_TIMEOUT_MS = 60_000;
const FIELDS =
  'number,url,title,author,body,headRefOid,headRefName,baseRefName,isDraft,state';

type PrJson = Omit<
  PullRequestDetails,
  'repoId' | 'author' | 'patch' | 'patchError'
> & {
  author: { login: string } | null;
};

export async function readPullRequest(
  ctx: Context,
  repoId: string,
  number: number,
): Promise<Result<PullRequestDetails>> {
  try {
    const { path: cwd } = ctx.repo(repoId);
    const gh = async (...args: string[]) => {
      const result = await ctx.deps.run('gh', args, {
        cwd,
        env: ctx.deps.env,
        timeoutMs: GH_TIMEOUT_MS,
      });
      if (result.exitCode !== 0)
        throw new Error(result.stderr.trim() || `gh ${args.join(' ')} failed`);
      return result.stdout;
    };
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
    const author = pr.author?.login ?? '';
    return { ok: true, value: { ...pr, author, repoId, ...diff } };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}
