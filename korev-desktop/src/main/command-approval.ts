import type { Repo, Result } from '../shared/model';
import type { Context } from './context';

// ponytail: allows every command, as Korev does today, until the approval dialog exists.
export async function requireApproved(
  _ctx: Context,
  _repo: Repo,
  _command: string,
): Promise<Result> {
  return { ok: true, value: undefined };
}
