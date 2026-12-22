import { createHash } from 'node:crypto';
import type {
  CommandApproval,
  CommandToApprove,
  Repo,
  RepoConfig,
  Result,
  RunScript,
} from '../shared/model';
import { FILE_LAYERS, type RepoSettingKey } from '../shared/repo-settings';
import type { Context } from './context';
import { loadRepoConfig } from './repo-config';

export const NOT_ALLOWED = 'You did not allow this command to run';
const UNNAMED_COMMAND = 'Command';

export interface ApprovedCommands {
  ids: string[];
  names: string[];
}

export interface CommandOwner {
  workspaceId?: string;
  sessionId?: string;
  name?: string;
}

export type ApprovalAnswer = 'allowed' | 'declined' | 'cancelled';

interface ApprovalRequest {
  repoId: string;
  needed: CommandToApprove[];
  shown: CommandToApprove[];
  owner: CommandOwner;
  answer(answer: ApprovalAnswer): void;
}

export interface Approvals {
  requests: Set<ApprovalRequest>;
  declined: Map<string, Set<string>>;
  closing: boolean;
}

interface RepoCommand {
  key: RepoSettingKey;
  name: string;
  value: string;
}

export function createApprovals(): Approvals {
  return { requests: new Set(), declined: new Map(), closing: false };
}

function idOf(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function runScriptText(script: RunScript): string {
  return script.cwd
    ? `cd ${script.cwd} && ${script.command}`
    : script.command.trim();
}

function variables(environment: Record<string, string>): RepoCommand[] {
  return Object.entries(environment).map(([name, value]) => ({
    key: 'environment',
    name: `Variable ${name}`,
    value: `${name}=${value}`,
  }));
}

function repoCommands(config: RepoConfig): RepoCommand[] {
  const commands: RepoCommand[] = [
    { key: 'setup', name: 'Setup', value: config.setup },
    ...config.runScripts.map((script) => ({
      key: 'runScripts' as const,
      name: `Run ${script.id}`,
      value: runScriptText(script),
    })),
    ...config.checks.map((check) => ({
      key: 'checks' as const,
      name: `Check ${check.name}`,
      value: check.run,
    })),
    { key: 'check', name: 'Check', value: config.check },
    { key: 'archive', name: 'Archive', value: config.archive },
  ];
  return [
    ...commands
      .map((command) => ({ ...command, value: command.value.trim() }))
      .filter((command) => command.value),
    ...variables(config.environment),
  ];
}

function isFromFile(config: RepoConfig, command: RepoCommand): boolean {
  return FILE_LAYERS.includes(config.sources[command.key]);
}

function approvedIn(ctx: Context, repoId: string): ApprovedCommands {
  return ctx.store.state.approvedCommands?.[repoId] ?? { ids: [], names: [] };
}

function approve(
  ctx: Context,
  repoId: string,
  commands: { name: string; value: string }[],
) {
  const { ids, names } = approvedIn(ctx, repoId);
  ctx.store.state.approvedCommands = {
    ...ctx.store.state.approvedCommands,
    [repoId]: {
      ids: [...new Set([...ids, ...commands.map(({ value }) => idOf(value))])],
      names: [...new Set([...names, ...commands.map(({ name }) => name)])],
    },
  };
  ctx.store.save();
}

function notApproved(
  ctx: Context,
  repoId: string,
  commands: { name: string; value: string }[],
): CommandToApprove[] {
  const approved = approvedIn(ctx, repoId);
  const waiting = commands
    .map(({ name, value }) => ({
      id: idOf(value),
      name,
      value,
      changed: approved.names.includes(name),
    }))
    .filter(({ id }) => !approved.ids.includes(id));
  return [...new Map(waiting.map((command) => [command.id, command])).values()];
}

function repoConfig(ctx: Context, repo: Repo): Promise<RepoConfig> {
  return loadRepoConfig(repo, ctx.store.state.settings);
}

function ask(
  ctx: Context,
  repo: Repo,
  needed: CommandToApprove[],
  others: CommandToApprove[],
  owner: CommandOwner,
): Promise<ApprovalAnswer> {
  const { requests, declined, closing } = ctx.approvals;
  if (closing) return Promise.resolve('cancelled');
  if (needed.some(({ id }) => declined.get(repo.id)?.has(id)))
    return Promise.resolve('declined');
  const alreadyAsking = [...requests].some(({ repoId }) => repoId === repo.id);
  const answered = new Promise<ApprovalAnswer>((resolve) => {
    const request: ApprovalRequest = {
      repoId: repo.id,
      needed,
      shown: [...needed, ...others],
      owner,
      answer(answer) {
        requests.delete(request);
        resolve(answer);
      },
    };
    requests.add(request);
  });
  if (!alreadyAsking && !ctx.deps.isWindowFocused())
    ctx.deps.notify({
      title: `${repo.name} wants to run commands on your Mac`,
      body: needed.map(({ name }) => name).join(', '),
      workspaceId: owner.workspaceId,
    });
  ctx.emitState();
  return answered;
}

export async function askToRun(
  ctx: Context,
  repo: Repo,
  command: string,
  owner: CommandOwner = {},
): Promise<ApprovalAnswer> {
  const value = command.trim();
  const config = await repoConfig(ctx, repo);
  const commands = repoCommands(config);
  const known = commands.filter((entry) => entry.value === value);
  if (known.some((entry) => !isFromFile(config, entry))) return 'allowed';
  const name = known[0]?.name ?? owner.name ?? UNNAMED_COMMAND;
  const needed = notApproved(ctx, repo.id, [{ name, value }]);
  if (!needed.length) return 'allowed';
  const others = commands.filter((entry) => isFromFile(config, entry));
  return ask(ctx, repo, needed, notApproved(ctx, repo.id, others), owner);
}

export async function requireApproved(
  ctx: Context,
  repo: Repo,
  command: string,
  owner: CommandOwner = {},
): Promise<Result> {
  const answer = await askToRun(ctx, repo, command, owner);
  return answer === 'allowed'
    ? { ok: true, value: undefined }
    : { ok: false, message: NOT_ALLOWED };
}

export async function approvedEnvironment(
  ctx: Context,
  repo: Repo,
  config: RepoConfig,
  owner: CommandOwner,
): Promise<Record<string, string>> {
  const { environment } = config;
  if (!FILE_LAYERS.includes(config.sources.environment)) return environment;
  const refused = ctx.approvals.declined.get(repo.id);
  const needed = notApproved(ctx, repo.id, variables(environment)).filter(
    ({ id }) => !refused?.has(id),
  );
  if (needed.length) {
    const others = repoCommands(config).filter((entry) =>
      isFromFile(config, entry),
    );
    await ask(ctx, repo, needed, notApproved(ctx, repo.id, others), owner);
  }
  const { ids } = approvedIn(ctx, repo.id);
  return Object.fromEntries(
    Object.entries(environment).filter(([name, value]) =>
      ids.includes(idOf(`${name}=${value}`)),
    ),
  );
}

export function pendingApprovals(ctx: Context): CommandApproval[] {
  const byRepo = Map.groupBy(ctx.approvals.requests, ({ repoId }) => repoId);
  return [...byRepo].map(([repoId, requests]) => ({
    repoId,
    commands: notApproved(
      ctx,
      repoId,
      requests.flatMap(({ shown }) => shown),
    ),
    workspaceIds: [
      ...new Set(requests.flatMap(({ owner }) => owner.workspaceId ?? [])),
    ],
  }));
}

export function answerCommands(
  ctx: Context,
  repoId: string,
  ids: string[],
  allow: boolean,
) {
  const { declined, requests } = ctx.approvals;
  const answered =
    pendingApprovals(ctx)
      .find((approval) => approval.repoId === repoId)
      ?.commands.filter(({ id }) => ids.includes(id)) ?? [];
  if (allow) approve(ctx, repoId, answered);
  else
    declined.set(
      repoId,
      new Set([
        ...(declined.get(repoId) ?? []),
        ...answered.map(({ id }) => id),
      ]),
    );
  const has = (id: string) => answered.some((command) => command.id === id);
  for (const request of requests) {
    if (request.repoId !== repoId) continue;
    if (allow && !notApproved(ctx, repoId, request.needed).length)
      request.answer('allowed');
    if (!allow && request.needed.some(({ id }) => has(id)))
      request.answer('declined');
  }
  ctx.emitState();
}

export function askAgain(ctx: Context, repoId: string) {
  ctx.approvals.declined.delete(repoId);
}

export function cancelApprovals(ctx: Context, ownerId: string) {
  for (const request of ctx.approvals.requests) {
    const { workspaceId, sessionId } = request.owner;
    if (ownerId === workspaceId || ownerId === sessionId)
      request.answer('cancelled');
  }
}

export function closeApprovals(ctx: Context) {
  ctx.approvals.closing = true;
  for (const request of ctx.approvals.requests) request.answer('cancelled');
}

export async function approveExistingCommands(ctx: Context) {
  if (ctx.store.state.approvedCommands) return;
  ctx.store.state.approvedCommands = {};
  for (const repo of ctx.store.state.repos) {
    const config = await repoConfig(ctx, repo);
    approve(
      ctx,
      repo.id,
      repoCommands(config).filter((entry) => isFromFile(config, entry)),
    );
  }
}

export async function approveWhatYouSave(
  ctx: Context,
  repo: Repo,
  save: () => Promise<Result>,
): Promise<Result> {
  const before = new Set(
    repoCommands(await repoConfig(ctx, repo)).map(({ value }) => value),
  );
  const saved = await save();
  if (!saved.ok) return saved;
  const after = repoCommands(await repoConfig(ctx, repo));
  approve(
    ctx,
    repo.id,
    after.filter(({ value }) => !before.has(value)),
  );
  return saved;
}

export function forgetApprovals(ctx: Context, repoId: string) {
  delete ctx.store.state.approvedCommands?.[repoId];
}
