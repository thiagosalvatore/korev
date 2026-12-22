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
  name?: string;
  signal?: AbortSignal;
  onWait?: () => void;
}

export class ApprovalCancelledError extends Error {
  constructor() {
    super('Korev stopped waiting for your answer');
    this.name = 'ApprovalCancelledError';
  }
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
  rounds: Map<string, number>;
  closing: boolean;
}

interface RepoCommand {
  key: RepoSettingKey;
  name: string;
  value: string;
}

export function createApprovals(): Approvals {
  return {
    requests: new Set(),
    declined: new Map(),
    rounds: new Map(),
    closing: false,
  };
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

function nextRound({ approvals }: Context, repoId: string) {
  approvals.rounds.set(repoId, (approvals.rounds.get(repoId) ?? 0) + 1);
}

function requestsOf(ctx: Context, repoId: string): ApprovalRequest[] {
  return [...ctx.approvals.requests].filter(
    (request) => request.repoId === repoId,
  );
}

function refusedIn(ctx: Context, repoId: string): ReadonlySet<string> {
  return ctx.approvals.declined.get(repoId) ?? new Set();
}

function notifyAway(
  ctx: Context,
  repo: Repo,
  needed: CommandToApprove[],
  workspaceId?: string,
) {
  const known = new Set(
    requestsOf(ctx, repo.id).flatMap(({ shown }) => shown.map(({ id }) => id)),
  );
  if (ctx.deps.isWindowFocused() || needed.every(({ id }) => known.has(id)))
    return;
  ctx.deps.notify({
    title: `${repo.name} wants to run commands on your Mac`,
    body: needed.map(({ name }) => name).join(', '),
    workspaceId,
  });
}

async function ask(
  ctx: Context,
  repo: Repo,
  config: RepoConfig,
  needed: CommandToApprove[],
  owner: CommandOwner,
): Promise<ApprovalAnswer> {
  const { requests, closing } = ctx.approvals;
  const { signal } = owner;
  if (closing || signal?.aborted) return 'cancelled';
  notifyAway(ctx, repo, needed, owner.workspaceId);
  const others = repoCommands(config).filter((entry) =>
    isFromFile(config, entry),
  );
  const answered = new Promise<ApprovalAnswer>((resolve) => {
    const cancel = () => {
      request.answer('cancelled');
      ctx.emitState();
    };
    const request: ApprovalRequest = {
      repoId: repo.id,
      needed,
      shown: [...needed, ...notApproved(ctx, repo.id, others)],
      owner,
      answer(answer) {
        requests.delete(request);
        signal?.removeEventListener('abort', cancel);
        if (!requestsOf(ctx, repo.id).length) nextRound(ctx, repo.id);
        resolve(answer);
      },
    };
    signal?.addEventListener('abort', cancel);
    requests.add(request);
  });
  ctx.emitState();
  owner.onWait?.();
  return answered;
}

function commandToAsk(
  ctx: Context,
  repo: Repo,
  config: RepoConfig,
  command: string,
  fallbackName = UNNAMED_COMMAND,
): CommandToApprove | null {
  const value = command.trim();
  const known = repoCommands(config).filter((entry) => entry.value === value);
  if (known.some((entry) => !isFromFile(config, entry))) return null;
  const name = known[0]?.name ?? fallbackName;
  return notApproved(ctx, repo.id, [{ name, value }])[0] ?? null;
}

function variablesToAsk(
  ctx: Context,
  repo: Repo,
  config: RepoConfig,
): CommandToApprove[] {
  if (!FILE_LAYERS.includes(config.sources.environment)) return [];
  const refused = refusedIn(ctx, repo.id);
  return notApproved(ctx, repo.id, variables(config.environment)).filter(
    ({ id }) => !refused.has(id),
  );
}

export async function askToRun(
  ctx: Context,
  repo: Repo,
  command: string,
  owner: CommandOwner = {},
): Promise<ApprovalAnswer> {
  const config = await repoConfig(ctx, repo);
  const needed = commandToAsk(ctx, repo, config, command, owner.name);
  if (!needed) return 'allowed';
  if (refusedIn(ctx, repo.id).has(needed.id)) return 'declined';
  return ask(ctx, repo, config, [needed], owner);
}

export async function waitsForAnswer(
  ctx: Context,
  repo: Repo,
  command: string,
): Promise<boolean> {
  const config = await repoConfig(ctx, repo);
  const needed = commandToAsk(ctx, repo, config, command);
  if (needed) return !refusedIn(ctx, repo.id).has(needed.id);
  return variablesToAsk(ctx, repo, config).length > 0;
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
  const needed = variablesToAsk(ctx, repo, config);
  if (needed.length) {
    const answer = await ask(ctx, repo, config, needed, owner);
    if (answer === 'cancelled') throw new ApprovalCancelledError();
  }
  const { ids } = approvedIn(ctx, repo.id);
  return Object.fromEntries(
    Object.entries(environment).filter(([name, value]) =>
      ids.includes(idOf(`${name}=${value}`)),
    ),
  );
}

export function pendingApprovals(ctx: Context): CommandApproval[] {
  const repoIds = new Set(
    [...ctx.approvals.requests].map(({ repoId }) => repoId),
  );
  return [...repoIds].map((repoId) => {
    const requests = requestsOf(ctx, repoId);
    const commands = notApproved(
      ctx,
      repoId,
      requests.flatMap(({ shown }) => shown),
    );
    const round = ctx.approvals.rounds.get(repoId) ?? 0;
    return {
      id: [repoId, round, ...commands.map(({ id }) => id)].join(':'),
      repoId,
      commands,
      workspaceIds: [
        ...new Set(requests.flatMap(({ owner }) => owner.workspaceId ?? [])),
      ],
    };
  });
}

export function answerCommands(
  ctx: Context,
  repoId: string,
  ids: string[],
  allow: boolean,
) {
  const answered =
    pendingApprovals(ctx)
      .find((approval) => approval.repoId === repoId)
      ?.commands.filter(({ id }) => ids.includes(id)) ?? [];
  if (allow) approve(ctx, repoId, answered);
  else
    ctx.approvals.declined.set(
      repoId,
      new Set([...refusedIn(ctx, repoId), ...answered.map(({ id }) => id)]),
    );
  const has = (id: string) => answered.some((command) => command.id === id);
  for (const request of requestsOf(ctx, repoId)) {
    if (allow && !notApproved(ctx, repoId, request.needed).length)
      request.answer('allowed');
    if (!allow && request.needed.some(({ id }) => has(id)))
      request.answer('declined');
  }
  ctx.emitState();
}

export function askAgain(ctx: Context, repoId: string) {
  ctx.approvals.declined.delete(repoId);
  nextRound(ctx, repoId);
}

export function cancelApprovals(ctx: Context, workspaceId: string) {
  for (const request of ctx.approvals.requests) {
    if (request.owner.workspaceId === workspaceId) request.answer('cancelled');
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
  const old = await repoConfig(ctx, repo);
  const before = new Set(
    repoCommands(old)
      .filter((entry) => isFromFile(old, entry))
      .map(({ value }) => value),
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

export function approveTypedCommands(
  ctx: Context,
  repoId: string,
  commands: { name: string; value: string }[],
) {
  if (commands.length) approve(ctx, repoId, commands);
}

export function rememberCopied(
  ctx: Context,
  repoId: string | null,
  commands: string[],
) {
  const { ids } = approvedIn(ctx, repoId ?? '');
  const copied = commands
    .map((command) => idOf(command.trim()))
    .filter((id) => !ids.includes(id));
  const { state } = ctx.store;
  state.copiedCommands = [
    ...new Set([...(state.copiedCommands ?? []), ...copied]),
  ];
  ctx.store.save();
}

export function approveYourCommands(
  ctx: Context,
  repoId: string,
  commands: { name: string; value: string }[],
) {
  const copied = ctx.store.state.copiedCommands ?? [];
  approveTypedCommands(
    ctx,
    repoId,
    commands.filter(({ value }) => !copied.includes(idOf(value.trim()))),
  );
}

export function forgetApprovals(ctx: Context, repoId: string) {
  delete ctx.store.state.approvedCommands?.[repoId];
}
