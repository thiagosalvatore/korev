import { lastFencedBlock } from '../shared/explainer';
import type {
  AskChat,
  Automation,
  AutomationDraft,
  AutomationRun,
  ChatSession,
  NewUnattendedTask,
  PullRequestSource,
  Repo,
  Result,
  SendOptions,
  Workspace,
  WorkspaceSource,
} from '../shared/model';
import {
  describeSchedule,
  nextAutomationRun,
  scheduleError,
} from '../shared/schedule';
import type { TurnOutcome } from './chats';
import type { MissionChoices } from './mission-team';
import { errorMessage, NotFoundError, type Context } from './context';
import { fetchPrByNumber } from './pull-requests';
import { defaultTask, newChatSession } from './workspaces';

export const AUTOMATION_TICK_MS = 60_000;
const AUTOMATION_FENCE = 'korev-automation';
const MAX_USED_KEYS = 500;
const MAX_RUNS_KEPT = 20;
const STILL_RUNNING = 'This automation is still running.';
const STOPPED = 'Stopped before the run finished.';
const INCOMPLETE_ENTRY = 'Skipped a workspace without a repo, key or prompt.';

const SHAPE = `{
  "workspaces": [
    { "repo": "repository name", "key": "TICKET-123", "prompt": "Everything the agent in the workspace needs to do the work." },
    { "repo": "repository name", "key": "PR-456", "pr": 456, "prompt": "What to do on the pull request." }
  ]
}`;

interface RequestedWorkspace {
  repo: string;
  key: string;
  prompt: string;
  pr: number | null;
}

export interface AutomationHost {
  send(sessionId: string, options: SendOptions): Promise<Result>;
  isRunning(sessionId: string): boolean;
  addAskChat(repoIds: string[], session: ChatSession): AskChat;
  deleteAskChat(askChatId: string): Promise<void>;
  createWorkspaces(
    repoIds: string[],
    task: SendOptions,
    source: WorkspaceSource | undefined,
    choices: MissionChoices,
  ): Promise<Result<Workspace[]>>;
  queueUnattended(task: NewUnattendedTask): void;
}

export interface Automations {
  create(draft: AutomationDraft): Automation;
  update(automationId: string, patch: Partial<AutomationDraft>): void;
  remove(automationId: string): Promise<void>;
  runNow(automationId: string): Promise<Result<string>>;
  tick(): void;
  turnFinished(session: ChatSession, outcome: TurnOutcome): void;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function prNumber(value: unknown): number | null {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

function requestedWorkspace(value: unknown): RequestedWorkspace {
  const entry = (value ?? {}) as Record<string, unknown>;
  return {
    repo: text(entry.repo),
    key: text(entry.key),
    prompt: text(entry.prompt),
    pr: prNumber(entry.pr),
  };
}

function parseAutomationReply(reply: string): Result<RequestedWorkspace[]> {
  const block = lastFencedBlock(reply, AUTOMATION_FENCE);
  if (block === null)
    return {
      ok: false,
      message: `The reply has no \`\`\`${AUTOMATION_FENCE} block.`,
    };
  try {
    const { workspaces } = JSON.parse(block) as { workspaces?: unknown };
    if (!Array.isArray(workspaces))
      return {
        ok: false,
        message: `The ${AUTOMATION_FENCE} block has no "workspaces" list.`,
      };
    return { ok: true, value: workspaces.map(requestedWorkspace) };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

function pushTo({ number }: PullRequestSource): string {
  return `This branch belongs to pull request #${number}. When you finish, push your commits to it. Do not open another pull request.`;
}

function openedMessage(count: number): string {
  return count === 1 ? 'Opened 1 workspace.' : `Opened ${count} workspaces.`;
}

export function createAutomations(
  ctx: Context,
  host: AutomationHost,
): Automations {
  const automations = () => ctx.store.state.automations;

  function saveAndEmit() {
    ctx.store.save();
    ctx.emitState();
  }

  function automationTask(prompt: string, planMode: boolean): SendOptions {
    return { ...defaultTask(ctx, prompt, planMode), fromKorev: true };
  }

  function find(automationId: string): Automation {
    const found = automations().find((entry) => entry.id === automationId);
    if (!found) throw new NotFoundError('Automation', automationId);
    return found;
  }

  function cleaned(draft: AutomationDraft): AutomationDraft {
    const name = draft.name.trim();
    const prompt = draft.prompt.trim();
    if (!name) throw new Error('An automation needs a name');
    if (!prompt) throw new Error('An automation needs a prompt');
    const invalidSchedule = scheduleError(draft.schedule);
    if (invalidSchedule) throw new Error(invalidSchedule);
    for (const repoId of draft.repoIds) ctx.repo(repoId);
    return {
      name,
      prompt,
      schedule: draft.schedule,
      repoIds: draft.repoIds,
      enabled: draft.enabled,
      unattended: draft.unattended ?? false,
      team: draft.team,
    };
  }

  function runsOf(automationId: string): AskChat[] {
    return ctx.store.state.askChats.filter(
      (ask) => ask.automationRun?.automationId === automationId,
    );
  }

  function isRunning(automation: Automation): boolean {
    return runsOf(automation.id).some((ask) => host.isRunning(ask.session.id));
  }

  function isDue(automation: Automation): boolean {
    if (!automation.enabled) return false;
    const next = nextAutomationRun(automation);
    return next !== null && next <= ctx.deps.now();
  }

  function allowedRepo(automation: Automation, name: string): Repo | null {
    return (
      ctx.store.state.repos.find(
        (repo) => automation.repoIds.includes(repo.id) && repo.name === name,
      ) ?? null
    );
  }

  function runPrompt(automation: Automation): string {
    const repos = ctx.store.state.repos
      .filter((repo) => automation.repoIds.includes(repo.id))
      .map((repo) => repo.name);
    const usedKeys = automation.usedKeys.length
      ? ` Keys already used: ${automation.usedKeys.join(', ')}.`
      : '';
    return [
      automation.prompt,
      '',
      '---',
      `Korev runs this prompt on a schedule: ${describeSchedule(automation.schedule)}. Nobody watches this chat while you work, so do not ask questions. Do the work, then say what you found.`,
      repos.length
        ? `Korev can open a workspace for each piece of work that needs code changes: a git worktree on a new branch, where a coding agent starts with the prompt you write. You can open workspaces in these repositories: ${repos.join(', ')}.`
        : `This automation has no repositories, so do not ask Korev to open workspaces.`,
      `Give each workspace a key that names what it handles, such as a ticket id. Korev never opens two workspaces with the same key.${usedKeys}`,
      `When the work is on an existing pull request, put its number in "pr". Korev then checks out the branch of that pull request instead of a new branch.`,
      `The agent in a workspace knows only the prompt you write, so put the details, the links and what done looks like in it.`,
      `End your reply with exactly one fenced block that starts with \`\`\`${AUTOMATION_FENCE} and holds JSON in this shape. Use an empty list when there is nothing to open:`,
      '',
      SHAPE,
    ].join('\n');
  }

  async function pruneRuns(automationId: string) {
    const stale = runsOf(automationId)
      .slice(0, -MAX_RUNS_KEPT)
      .filter((ask) => !host.isRunning(ask.session.id));
    for (const ask of stale) await host.deleteAskChat(ask.id);
  }

  async function start(automation: Automation): Promise<Result<string>> {
    const session: ChatSession = {
      ...newChatSession(ctx, ctx.store.state.settings.defaultAgent),
      title: automation.name,
    };
    const ask = host.addAskChat([], session);
    ask.automationRun = {
      automationId: automation.id,
      workspaceIds: [],
      notes: [],
      stage: 'working',
    };
    automation.lastRunAt = ctx.deps.now().toISOString();
    saveAndEmit();
    await pruneRuns(automation.id);
    const sent = await host.send(
      session.id,
      automationTask(runPrompt(automation), false),
    );
    if (sent.ok) return { ok: true, value: ask.id };
    endRun(ask.automationRun, sent.message);
    return sent;
  }

  function record(run: AutomationRun, note: string) {
    run.notes.push(note);
    saveAndEmit();
  }

  function endRun(run: AutomationRun, note: string) {
    delete run.stage;
    record(run, note);
  }

  async function pullRequestSource(
    repo: Repo,
    key: string,
    number: number,
  ): Promise<Result<PullRequestSource & { url: string }>> {
    const pr = await fetchPrByNumber(
      ctx.deps.run,
      ctx.deps.env,
      repo.path,
      number,
    );
    if (!pr)
      return {
        ok: false,
        message: `Could not find pull request #${number} in ${repo.name}.`,
      };
    if (pr.state !== 'OPEN')
      return {
        ok: false,
        message: `Skipped ${key}: pull request #${number} is ${pr.state.toLowerCase()}.`,
      };
    return {
      ok: true,
      value: {
        kind: 'pr',
        url: pr.url,
        number,
        branch: pr.headRefName,
        baseBranch: pr.baseRefName || repo.defaultBranch,
      },
    };
  }

  function useKey(automation: Automation, key: string) {
    automation.usedKeys = [...automation.usedKeys, key].slice(-MAX_USED_KEYS);
  }

  async function openWorkspace(
    automation: Automation,
    run: AutomationRun,
    entry: RequestedWorkspace,
  ): Promise<string | null> {
    if (!entry.repo || !entry.key || !entry.prompt) return INCOMPLETE_ENTRY;
    if (automation.usedKeys.includes(entry.key))
      return `Skipped ${entry.key}: it already has a workspace.`;
    const repo = allowedRepo(automation, entry.repo);
    if (!repo)
      return `Skipped ${entry.key}: ${entry.repo} is not one of this automation's repositories.`;
    const source = entry.pr
      ? await pullRequestSource(repo, entry.key, entry.pr)
      : null;
    if (source && !source.ok) return source.message;
    if (automation.unattended) {
      host.queueUnattended({
        repoId: repo.id,
        prompt: source
          ? `${entry.prompt}\n\n${pushTo(source.value)}`
          : entry.prompt,
        goal: false,
        source: 'automation',
        pullRequest: source?.value,
        team: automation.team,
      });
      useKey(automation, entry.key);
      run.queued = (run.queued ?? 0) + 1;
      return null;
    }
    const created = await host.createWorkspaces(
      [repo.id],
      automationTask(entry.prompt, ctx.store.state.settings.defaultPlanMode),
      source?.value,
      { team: automation.team, picksModel: false },
    );
    if (!created.ok)
      return `Could not open a workspace for ${entry.key}: ${created.message}`;
    useKey(automation, entry.key);
    run.workspaceIds.push(...created.value.map((workspace) => workspace.id));
    return null;
  }

  async function openWorkspaces(
    automation: Automation,
    run: AutomationRun,
    requested: RequestedWorkspace[],
  ) {
    for (const entry of requested) {
      const note = await openWorkspace(automation, run, entry);
      if (note) record(run, note);
    }
    delete run.stage;
    saveAndEmit();
    if (!run.workspaceIds.length) return;
    ctx.deps.notify({
      title: automation.name,
      body: openedMessage(run.workspaceIds.length),
      workspaceId: run.workspaceIds[0],
    });
  }

  function turnFinished(session: ChatSession, outcome: TurnOutcome) {
    const run = ctx.store.state.askChats.find(
      (ask) => ask.session.id === session.id,
    )?.automationRun;
    if (!run) return;
    const automation = automations().find(
      (entry) => entry.id === run.automationId,
    );
    if (!automation) return;
    if (outcome.stopped) return endRun(run, STOPPED);
    const parsed = parseAutomationReply(outcome.reply);
    if (!parsed.ok) return endRun(run, parsed.message);
    run.stage = 'opening';
    ctx.background(openWorkspaces(automation, run, parsed.value));
  }

  function tick() {
    for (const automation of automations()) {
      if (!isDue(automation) || isRunning(automation)) continue;
      ctx.background(start(automation).then(() => undefined));
    }
  }

  return {
    create(draft) {
      const automation: Automation = {
        ...cleaned(draft),
        id: ctx.deps.newId(),
        createdAt: ctx.deps.now().toISOString(),
        lastRunAt: null,
        usedKeys: [],
      };
      automations().push(automation);
      saveAndEmit();
      return automation;
    },
    update(automationId, patch) {
      const automation = find(automationId);
      Object.assign(automation, cleaned({ ...automation, ...patch }));
      saveAndEmit();
    },
    async remove(automationId) {
      find(automationId);
      for (const ask of runsOf(automationId)) await host.deleteAskChat(ask.id);
      ctx.store.state.automations = automations().filter(
        (entry) => entry.id !== automationId,
      );
      saveAndEmit();
    },
    async runNow(automationId) {
      const automation = find(automationId);
      if (isRunning(automation)) return { ok: false, message: STILL_RUNNING };
      return start(automation);
    },
    tick,
    turnFinished,
  };
}
