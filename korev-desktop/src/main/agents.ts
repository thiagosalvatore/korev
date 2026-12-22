import {
  AGENT_KINDS,
  CLAUDE_MODELS,
  isAgentReady,
  offeredModel,
  type AgentAccount,
  type AgentAvailability,
  type AgentKind,
  type AgentModel,
  type TurnUsage,
} from '../shared/model';
import type { CommandResult, CommandRunner } from './command-runner';
import {
  createClaudeParser,
  createCodexParser,
  parseJsonLine,
  type TurnParser,
} from './agent-events';
import { readCodexUsage } from './codex-usage';
import {
  createOpencodeParser,
  opencodeArgs,
  parseOpencodeAccount,
  parseOpencodeModels,
} from './opencode-agent';
import {
  antigravityArgs,
  antigravityUserMessage,
  createAntigravityParser,
  parseAntigravityModels,
} from './antigravity-agent';

const VERSION_PATTERN = /\d+\.\d+\.\d+\S*/;
const PROBE_TIMEOUT_MS = 15_000;
const LISTED_MODEL_VISIBILITY = 'list';
const CODEX_SIGNED_IN_PATTERN = /Logged in using (.+)/;
const STDIN_PROMPT = '-';
const QUESTION_TOOL = 'AskUserQuestion';
const READ_ONLY_DISALLOWED_TOOLS = ['Edit', 'Write', 'NotebookEdit'];
const SHELL_TOOL = 'Bash';
const CODEX_READ_ONLY_PROFILE = 'korev-read-only';
const KOREV_CLI_TOOL = 'Bash(korev:*)';
const ANTIGRAVITY_BINARY = 'agy';
const CLAUDE_MODELS_REQUEST = JSON.stringify({
  type: 'control_request',
  request_id: 'models',
  request: { subtype: 'initialize' },
});
const CLAUDE_CONTROL_RESPONSE = 'control_response';
const CLAUDE_DEFAULT_MODEL_ALIAS = 'default';

export interface TurnRequest {
  model: string;
  planMode: boolean;
  readOnly: boolean;
  writeLocked: boolean;
  noShell: boolean;
  noQuestions: boolean;
  effort: string;
  fast: boolean;
  toolApprovals: boolean;
  codexAutoReview: boolean;
  korevCli: boolean;
  resumeId: string | null;
  fork: boolean;
  newSessionId: string;
  systemPrompt: string;
  addDirs: string[];
}

export type AgentInput = 'stream-json' | 'prompt';

export interface AgentDefinition {
  binary: string;
  input: AgentInput;
  hasOwnReadOnlySandbox?: boolean;
  reportedCost: 'chat-total' | 'turn' | 'none';
  args(request: TurnRequest): string[];
  prompt(request: TurnRequest, text: string): string;
  parser(cwd: string): TurnParser;
  usage(parser: TurnParser, env: NodeJS.ProcessEnv): Promise<TurnUsage | null>;
  account(
    run: CommandRunner,
    env: NodeJS.ProcessEnv,
  ): Promise<AgentAccount | null>;
  models(run: CommandRunner, env: NodeJS.ProcessEnv): Promise<AgentModel[]>;
}

function claudePermissionMode(request: TurnRequest): string {
  if (request.planMode) return 'plan';
  return request.readOnly || request.toolApprovals
    ? 'default'
    : 'bypassPermissions';
}

function disallowedTools(request: TurnRequest): string[] {
  const tools = [
    ...(request.readOnly ? READ_ONLY_DISALLOWED_TOOLS : []),
    ...(request.noShell ? [SHELL_TOOL] : []),
    ...(request.noQuestions ? [QUESTION_TOOL] : []),
  ];
  return tools.length ? ['--disallowedTools', ...tools] : [];
}

// macOS refuses a sandbox inside another sandbox, so Claude's own one is off here.
function claudeSettings({ fast, writeLocked }: TurnRequest) {
  return {
    fastMode: fast,
    ...(writeLocked && { sandbox: { enabled: false } }),
  };
}

function claudeArgs(request: TurnRequest): string[] {
  const session = request.resumeId
    ? [
        '--resume',
        request.resumeId,
        ...(request.fork ? ['--fork-session'] : []),
      ]
    : ['--session-id', request.newSessionId];
  return [
    '-p',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    '--permission-prompt-tool',
    'stdio',
    '--replay-user-messages',
    '--model',
    request.model,
    '--permission-mode',
    claudePermissionMode(request),
    '--settings',
    JSON.stringify(claudeSettings(request)),
    '--effort',
    request.effort,
    '--append-system-prompt',
    request.systemPrompt,
    ...request.addDirs.flatMap((dir) => ['--add-dir', dir]),
    ...disallowedTools(request),
    ...(request.korevCli ? ['--allowedTools', KOREV_CLI_TOOL] : []),
    ...session,
  ];
}

function codexSandboxConfig(request: TurnRequest): string[] {
  if (!request.planMode && !request.readOnly) {
    return [
      'sandbox_mode="workspace-write"',
      'sandbox_workspace_write.network_access=true',
      ...(request.codexAutoReview && !request.toolApprovals
        ? ['approvals_reviewer="auto_review"']
        : []),
    ];
  }
  const profile = `permissions.${CODEX_READ_ONLY_PROFILE}`;
  return [
    'sandbox_mode="read-only"',
    `default_permissions="${CODEX_READ_ONLY_PROFILE}"`,
    `${profile}.extends=":read-only"`,
    `${profile}.network.enabled=true`,
  ];
}

function codexArgs(request: TurnRequest): string[] {
  const model = request.model ? ['--model', request.model] : [];
  const options = [
    '--json',
    '--skip-git-repo-check',
    ...codexSandboxConfig(request).flatMap((setting) => ['-c', setting]),
    '-c',
    `model_reasoning_effort="${request.effort}"`,
    ...(request.fast ? ['-c', 'service_tier="fast"'] : []),
    ...(request.addDirs.length
      ? [
          '-c',
          `sandbox_workspace_write.writable_roots=${JSON.stringify(request.addDirs)}`,
        ]
      : []),
    ...model,
  ];
  if (request.resumeId) {
    const mode = request.fork ? 'fork' : 'resume';
    return ['exec', mode, ...options, request.resumeId, STDIN_PROMPT];
  }
  return ['exec', ...options, STDIN_PROMPT];
}

export function contextPrompt(request: TurnRequest, text: string): string {
  if (request.resumeId) return text;
  return `<workspace-context>\n${request.systemPrompt}\n</workspace-context>\n\n${text}`;
}

interface CodexCatalogModel {
  slug: string;
  display_name: string;
  visibility: string;
  priority: number;
  supported_reasoning_levels?: { effort: string }[];
}

function codexEfforts(model: CodexCatalogModel): Pick<AgentModel, 'efforts'> {
  const levels = model.supported_reasoning_levels;
  return Array.isArray(levels) && levels.length
    ? { efforts: levels.map((level) => level.effort) }
    : {};
}

function isListedCodexModel(value: unknown): value is CodexCatalogModel {
  const model = value as Partial<CodexCatalogModel>;
  return (
    typeof model?.slug === 'string' &&
    typeof model.display_name === 'string' &&
    typeof model.priority === 'number' &&
    model.visibility === LISTED_MODEL_VISIBILITY
  );
}

export function parseCodexModels(stdout: string): AgentModel[] {
  const catalog = parseJsonLine(stdout)?.models;
  if (!Array.isArray(catalog)) return [];
  return catalog
    .filter(isListedCodexModel)
    .sort((left, right) => left.priority - right.priority)
    .map((model) => ({
      id: model.slug,
      label: model.display_name,
      ...codexEfforts(model),
    }));
}

interface ClaudeCatalogModel {
  value: string;
  resolvedModel: string;
  displayName: string;
  supportedEffortLevels?: string[];
}

function isPickableClaudeModel(value: unknown): value is ClaudeCatalogModel {
  const model = value as Partial<ClaudeCatalogModel>;
  return (
    typeof model?.resolvedModel === 'string' &&
    typeof model.displayName === 'string' &&
    model.value !== CLAUDE_DEFAULT_MODEL_ALIAS
  );
}

function claudeCatalog(stdout: string): unknown[] {
  for (const line of stdout.split('\n')) {
    const event = parseJsonLine(line);
    if (event?.type !== CLAUDE_CONTROL_RESPONSE) continue;
    const reply = event.response as { response?: { models?: unknown } };
    const models = reply?.response?.models;
    return Array.isArray(models) ? models : [];
  }
  return [];
}

function parseClaudeModels(stdout: string): AgentModel[] {
  const models = new Map<string, AgentModel>();
  for (const model of claudeCatalog(stdout).filter(isPickableClaudeModel)) {
    if (models.has(model.resolvedModel)) continue;
    const efforts = model.supportedEffortLevels;
    models.set(model.resolvedModel, {
      id: model.resolvedModel,
      label: model.displayName,
      ...(efforts?.length && { efforts }),
    });
  }
  return [...models.values()];
}

export async function claudeModels(
  run: CommandRunner,
  env: NodeJS.ProcessEnv,
): Promise<AgentModel[]> {
  const result = await probe(
    run,
    env,
    'claude',
    [
      '-p',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--verbose',
    ],
    `${CLAUDE_MODELS_REQUEST}\n`,
  );
  const models = result ? parseClaudeModels(result.stdout) : [];
  return models.length ? models : CLAUDE_MODELS;
}

async function probe(
  run: CommandRunner,
  env: NodeJS.ProcessEnv,
  binary: string,
  args: string[],
  stdin?: string,
): Promise<CommandResult | null> {
  try {
    const result = await run(binary, args, {
      env,
      stdin,
      timeoutMs: PROBE_TIMEOUT_MS,
    });
    return result.exitCode === 0 ? result : null;
  } catch {
    return null;
  }
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

export function parseClaudeAccount(stdout: string): AgentAccount | null {
  const status = parseJsonLine(stdout);
  if (status?.loggedIn !== true) return null;
  return {
    method: stringOrNull(status.authMethod),
    email: stringOrNull(status.email),
    organization: stringOrNull(status.orgName),
  };
}

export function parseCodexAccount(output: string): AgentAccount | null {
  const method = CODEX_SIGNED_IN_PATTERN.exec(output)?.[1].trim();
  return method ? { method, email: null, organization: null } : null;
}

export const AGENTS: Record<AgentKind, AgentDefinition> = {
  claude: {
    binary: 'claude',
    input: 'stream-json',
    reportedCost: 'chat-total',
    args: claudeArgs,
    prompt: (_, text) => claudeUserMessage(text),
    parser: createClaudeParser,
    usage: async (parser) => parser.usage(),
    async account(run, env) {
      const result = await probe(run, env, 'claude', ['auth', 'status']);
      return result ? parseClaudeAccount(result.stdout) : null;
    },
    models: claudeModels,
  },
  codex: {
    binary: 'codex',
    input: 'prompt',
    reportedCost: 'none',
    hasOwnReadOnlySandbox: true,
    args: codexArgs,
    prompt: contextPrompt,
    parser: createCodexParser,
    usage: (parser, env) => readCodexUsage(env, parser.sessionId()),
    async account(run, env) {
      const result = await probe(run, env, 'codex', ['login', 'status']);
      return result
        ? parseCodexAccount(`${result.stdout}\n${result.stderr}`)
        : null;
    },
    async models(run, env) {
      const result = await probe(run, env, 'codex', ['debug', 'models']);
      return result ? parseCodexModels(result.stdout) : [];
    },
  },
  opencode: {
    binary: 'opencode',
    input: 'prompt',
    reportedCost: 'turn',
    args: opencodeArgs,
    prompt: contextPrompt,
    parser: createOpencodeParser,
    usage: async () => null,
    async account(run, env) {
      const result = await probe(run, env, 'opencode', [
        'auth',
        'list',
        '--format',
        'json',
      ]);
      return result ? parseOpencodeAccount(result.stdout) : null;
    },
    async models(run, env) {
      const result = await probe(run, env, 'opencode', ['models']);
      return result ? parseOpencodeModels(result.stdout) : [];
    },
  },
  antigravity: {
    binary: ANTIGRAVITY_BINARY,
    input: 'prompt',
    reportedCost: 'none',
    args: antigravityArgs,
    prompt: (request, text) =>
      antigravityUserMessage(contextPrompt(request, text)),
    parser: createAntigravityParser,
    usage: async () => null,
    async account(run, env) {
      const result = await probe(run, env, ANTIGRAVITY_BINARY, ['models']);
      return result ? { method: null, email: null, organization: null } : null;
    },
    async models(run, env) {
      const result = await probe(run, env, ANTIGRAVITY_BINARY, ['models']);
      return result ? parseAntigravityModels(result.stdout) : [];
    },
  },
};

async function detectAgent(
  agent: AgentKind,
  run: CommandRunner,
  env: NodeJS.ProcessEnv,
): Promise<AgentAvailability> {
  const installed = await probe(run, env, AGENTS[agent].binary, ['--version']);
  const version = installed
    ? (VERSION_PATTERN.exec(installed.stdout)?.[0] ?? null)
    : null;
  const account = version ? await AGENTS[agent].account(run, env) : null;
  const models = account ? await AGENTS[agent].models(run, env) : [];
  return { agent, version, account, models };
}

export function detectAgents(
  run: CommandRunner,
  env: NodeJS.ProcessEnv,
): Promise<AgentAvailability[]> {
  return Promise.all(AGENT_KINDS.map((agent) => detectAgent(agent, run, env)));
}

export function reconcileDefaultModels(
  defaultModels: Record<AgentKind, string>,
  agents: AgentAvailability[],
  modelsOf: (entry: AgentAvailability) => AgentModel[] = (entry) =>
    entry.models,
): Record<AgentKind, string> {
  const reconciled = { ...defaultModels };
  for (const entry of agents.filter(isAgentReady))
    reconciled[entry.agent] = offeredModel(modelsOf(entry), [
      reconciled[entry.agent],
    ]);
  return reconciled;
}

export function claudeUserMessage(text: string): string {
  return JSON.stringify({
    type: 'user',
    message: { role: 'user', content: text },
  });
}

export function isUserMessageAck(event: Record<string, unknown>): boolean {
  const message = event.message as { content?: unknown } | undefined;
  return event.type === 'user' && typeof message?.content === 'string';
}

const BACKGROUND_TASKS_CHANGED = 'background_tasks_changed';

export function backgroundTaskCount(
  event: Record<string, unknown>,
): number | null {
  if (event.type !== 'system' || event.subtype !== BACKGROUND_TASKS_CHANGED)
    return null;
  return Array.isArray(event.tasks) ? event.tasks.length : 0;
}
