import type { KorevEvents } from '../shared/api';
import {
  isScriptKind,
  type AgentKind,
  type AgentModel,
  type PlanLimits,
  type Repo,
  type Workspace,
  type WorkspaceRuntime,
  type WorkspaceStatus,
} from '../shared/model';
import type { AgentAccess } from './agent-server';
import type { Approvals } from './command-approval';
import type { ClaudeTokens } from './claude-accounts';
import type { CommandRunner } from './command-runner';
import type { Git } from './git';
import type { Store } from './store';
import type { Terminals } from './terminals';

export interface Notice {
  title: string;
  body: string;
  workspaceId?: string;
  askChatId?: string;
  sessionId?: string;
}

export interface CoreDeps {
  run: CommandRunner;
  env: NodeJS.ProcessEnv;
  shell: string | undefined;
  home: string;
  userDataPath: string;
  signer: string;
  cliDir: string;
  emit<E extends keyof KorevEvents>(event: E, payload: KorevEvents[E]): void;
  notify(notice: Notice): void;
  playSound(file: string): void;
  isWindowFocused(): boolean;
  setBadge(count: number): void;
  keepAwake(on: boolean): void;
  systemLanguage: string;
  now(): Date;
  newId(): string;
}

export interface Context {
  deps: CoreDeps;
  store: Store;
  git: Git;
  terminals: Terminals;
  agentAccess: AgentAccess;
  claudeTokens: ClaudeTokens;
  runningSessions: Set<string>;
  creationRetries: Map<string, () => Promise<void>>;
  approvals: Approvals;
  planLimits: PlanLimits;
  agentModels(agent: AgentKind, claudeAccount: string | null): AgentModel[];
  focusedWorkspaceIds: string[];
  runtime(workspaceId: string): WorkspaceRuntime;
  setStatus(
    workspaceId: string,
    status: WorkspaceStatus,
    message?: string | null,
  ): void;
  emitState(): void;
  background(task: Promise<unknown>): void;
  settled(): Promise<void>;
  workspace(workspaceId: string): Workspace;
  repo(repoId: string): Repo;
}

export class NotFoundError extends Error {
  constructor(kind: string, id: string) {
    super(`${kind} ${id} not found`);
    this.name = 'NotFoundError';
  }
}

export function terminalRef(workspaceId: string, kind: string): string {
  return `${workspaceId}:${kind}`;
}

export function isScriptRef(ref: string): boolean {
  const [, kind, ...rest] = ref.split(':');
  return rest.length === 0 && isScriptKind(kind ?? '');
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
