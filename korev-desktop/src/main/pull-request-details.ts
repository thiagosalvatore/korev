import type { PullRequestDetails, Result } from '../shared/model';
import type { CommandRunner } from './command-runner';
import { errorMessage } from './context';

const GH_TIMEOUT_MS = 60_000;
const FIELDS =
  'number,url,title,author,body,headRefOid,headRefName,baseRefName,isDraft,state';

type PrJson = Omit<PullRequestDetails, 'repoId' | 'author' | 'patch'> & {
  author: { login: string } | null;
};

export async function readPullRequest(
  run: CommandRunner,
  env: NodeJS.ProcessEnv,
  repo: { id: string; path: string },
  number: number,
): Promise<Result<PullRequestDetails>> {
  const gh = async (args: string[]) => {
    const result = await run('gh', args, {
      cwd: repo.path,
      env,
      timeoutMs: GH_TIMEOUT_MS,
    });
    if (result.exitCode !== 0)
      throw new Error(result.stderr.trim() || `gh ${args.join(' ')} failed`);
    return result.stdout;
  };
  try {
    const [view, patch] = await Promise.all([
      gh(['pr', 'view', String(number), '--json', FIELDS]),
      gh(['pr', 'diff', String(number)]),
    ]);
    const pr = JSON.parse(view) as PrJson;
    const author = pr.author?.login ?? '';
    return { ok: true, value: { ...pr, author, repoId: repo.id, patch } };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}
