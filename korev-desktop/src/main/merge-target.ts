import type { AppState, PrStatus, Result, Workspace } from '../shared/model';

export interface MergeTargetDeps {
  state(): Pick<AppState, 'repos' | 'workspaces' | 'runtime'>;
  latestPrOf(
    workspace: Workspace,
    branch: string,
  ): Promise<Result<PrStatus | null>>;
}

function fail(message: string): Result<never> {
  return { ok: false, message };
}

export function createMergeTarget({ state, latestPrOf }: MergeTargetDeps) {
  function othersInRepo(workspace: Workspace) {
    return state().workspaces.filter(
      (other) => other.id !== workspace.id && other.repoId === workspace.repoId,
    );
  }

  function madeInKorev(workspace: Workspace, branch: string): boolean {
    const others = othersInRepo(workspace);
    return (
      others.some((other) => other.branch === branch) ||
      [workspace, ...others].some((entry) =>
        state().runtime[entry.id]?.prs.some((pr) => pr.headRefName === branch),
      )
    );
  }

  // GitHub merges a pull request into whatever branch it names, also when that
  // branch belongs to another pull request that GitHub does not show as a stack.
  return async function mergeTarget(
    workspace: Workspace,
    pr: PrStatus,
  ): Promise<Result<string>> {
    const trunk = state().repos.find(
      ({ id }) => id === workspace.repoId,
    )?.defaultBranch;
    const visited = new Set<string>();
    let base = pr.baseRefName;
    while (!pr.stack && base !== trunk && !visited.has(base)) {
      visited.add(base);
      const ours = madeInKorev(workspace, base);
      if (!ours && base === workspace.baseBranch) break;
      const lookup = await latestPrOf(workspace, base);
      if (!lookup.ok) return lookup;
      const below = lookup.value;
      if (!below && ours)
        return fail(
          `#${pr.number} goes into ${base}, which has no pull request of its own yet.`,
        );
      if (!below || (!ours && below.state === 'CLOSED')) break;
      if (!ours)
        return fail(
          `#${pr.number} goes into ${base}, the branch of #${below.number}, and not into ${trunk}. If that is right, make ${base} the target branch of this workspace.`,
        );
      if (below.state === 'OPEN')
        return fail(
          `#${pr.number} is built on #${below.number}. Merge #${below.number} first.`,
        );
      if (below.state === 'CLOSED')
        return fail(
          `#${pr.number} is built on #${below.number}, which was closed without merging.`,
        );
      if (below.mergedAt && below.mergedAt < pr.createdAt)
        return fail(
          `#${pr.number} goes into ${base}, but #${below.number} had already merged ${base} when #${pr.number} was opened. Point it at another branch on GitHub, or merge it there.`,
        );
      base = below.baseRefName;
    }
    return { ok: true, value: base };
  };
}
