import { parseArgs } from 'node:util';
import {
  AGENT_KINDS,
  MAX_WAKES_PER_RUN,
  taskIsRunning,
  taskState,
  type AgentKind,
  type ChatItem,
  type ChatSession,
  type OrchestrationRun,
  type OrchestrationTask,
  type PlanLane,
  type PlannedTask,
  type Repo,
  type Result,
  type SendOptions,
  type TaskOutcome,
  type TaskStatus,
  type Workspace,
} from '../shared/model';
import { korevMessage } from '../shared/message';
import {
  approvePlannedTasks,
  hasMovedOn,
  nextTaskNumber,
  plannedTask,
  planProblem,
} from '../shared/mission-plan';
import { missionTeam } from '../shared/missions';
import { loadout, type Team } from '../shared/teams';
import { workspaceLabel } from '../shared/workspaces';
import type { CliCall, CliReply } from './agent-server';
import { errorMessage, type Context } from './context';
import { commitsBehind, hasOwnCommits } from './git';
import {
  needsApproval,
  roleOfTask,
  roleProblem,
  startProblem,
  tasksToApprove,
} from './team-workers';

export const MAX_RUN_DEPTH = 2;
export const STALE_COMMIT_LIMIT = 20;
const TASK_ID_PREFIX = 't';
const RUN_TARGET_PREFIX = '@';
const COORDINATOR = `${RUN_TARGET_PREFIX}coordinator`;
const MESSAGE_TYPES = ['status', 'escalation', 'handoff', 'merge_ready'];
const OUTCOMES: TaskOutcome[] = ['succeeded', 'failed'];
const UNCHECKED_STATUSES: TaskStatus[] = ['dispatched', 'interrupted'];
const SETTABLE_STATUSES = ['pending', 'completed', 'failed'] as const;
const LIST_SEPARATOR = ',';
const RESULT_SEPARATOR = ';';
const PLAN_TITLE = 'Plan to approve';
const PLAN_SHOWN =
  'Korev shows your tasks to the user, who can change them and has to approve them. No worker started. Tell the user in one or two sentences why the work splits this way, then end your turn. The answer arrives as a message. If the user asks you to change the plan, use `korev task create` and `korev task update`: Korev shows each change to the user.';
const NO_MORE_TASKS =
  'The user does not want these tasks. Do not add them again. Go on with the other tasks of the run.';
const PLAN_CHANGED =
  'The plan changed after you opened it. Look at the new plan, then answer again.';
const LEAD_WAITS =
  'The lead waits for your answer in its chat. Answer it first, then approve the plan.';
const WORK_ALONE =
  'The user wants one agent for this. Do all of the work yourself, in this workspace.';
const RUN_PAUSED_TITLE = 'Orchestration paused';
const RESUME_PLACES =
  "in the coordinator's chat, or on the Runs page in the left sidebar of Korev";
const RUN_PAUSED = `This run is paused. The user has to click Resume run ${RESUME_PLACES}.`;
const DECISION_NEEDED_TITLE = 'Decision needed';
const QUESTION_ID_PREFIX = 'q';
const GATE_ID_PREFIX = 'g';
const USER = 'user';
const CLOSED_BY_LEAD = 'The coordinator closed this task.';

export const GUIDE = `korev: coordinate other agents from inside a Korev workspace.

A coordinator splits work into tasks and starts a worker agent for each one.
Each worker gets its own linked workspace (a git worktree on its own branch).
Messages arrive in the other agent's chat, so nobody has to poll: after you
start workers or send a message, end your turn. Korev wakes you with the next
message.

Coordinator
  korev run create --objective "<what the whole run delivers>"
  korev run show [--json]
  korev task create --title "<short name>" --spec "<everything the worker needs>"
                    [--deps t1,t2] [--repo <repository name>]
                    [--role <role>] [--done-when "<result>; <result>"]
      A task waits until every task in --deps is completed. A task can only
      depend on tasks created before it. A mission with a team has roles,
      which decide the agent, the model and what the worker may do.
  korev task list [--ready] [--json]
  korev task update --id t1 [--title ...] [--spec ...] [--deps ...] [--role ...]
                    [--done-when ...] [--status pending|completed|failed]
      Changes a task, also on a plan that the user did not approve yet. To
      remove a task from that plan, set its status to failed, and give new
      --deps to the tasks that wait for it. A running worker does not see the
      change: tell it with korev send.
  korev worker start --task t1 [--agent ${AGENT_KINDS.join('|')}] [--model <id>]
                     [--effort <level>] [--workspace <name>] [--allow-stale]
      Starts a worker in a new linked workspace. --workspace reuses the
      workspace of a finished worker instead. Korev refuses a reused
      workspace that is more than ${STALE_COMMIT_LIMIT} commits behind its base unless you
      pass --allow-stale. In a mission with a team, the role of the task picks
      the agent, and Korev can show your tasks to the user first.
  korev worker list [--json]
  korev worker stop --task t1       Stop the worker. The task can be restarted.
  korev worker release --task t1    Archive a finished worker's workspace.
  korev reply --id q1 --body "<answer>"
      Answer a worker's question. The answer starts the worker's next turn.

Worker
  korev done --outcome succeeded|failed --summary "<what you did and what is left>"
             [--files a.ts,b.ts]
      Run exactly once, when the task is finished or you cannot finish it.
      Then end your turn. In a mission with a team, Korev runs the checks and
      the review before the task counts as completed. You get what fails.
  korev ask --question "<question>" [--options a,b]
      Ask the coordinator instead of asking the user. Then end your turn:
      the answer arrives as your next message.

Everyone
  korev send --to <target> --body "<text>" [--type status|escalation|handoff|merge_ready]
      Targets: @coordinator, @all (every worker in the run), @idle (workers
      that are not running), ${AGENT_KINDS.map((kind) => `@${kind}`).join(', ')}, a task id (t1), or the
      name of any open workspace. Sending to a workspace name works outside
      a run too.
  korev gate create --task t1 --question "<decision>" --options a,b
  korev gate list [--task t1]
      A decision gate blocks its task until the user picks an option in
      Korev. Agents cannot resolve gates. The choice goes to the task's
      worker and to the coordinator.

Rules
  - Korev tells the coordinator when a worker's turn ends without korev done.
  - In a mission with a team, a task is completed only after its checks and its
    review pass. The coordinator gets one message, at the end.
  - A run stops delivering messages after ${MAX_WAKES_PER_RUN} of them. The user then decides
    whether to resume it.
  - A worker can create its own run for sub-tasks, up to ${MAX_RUN_DEPTH} levels below the
    top coordinator.
`;

function unseenChange({ id }: OrchestrationTask): string {
  return `The worker of ${id} does not see this change. Tell it with \`korev send --to ${id} --body "..."\`, or stop it with \`korev worker stop --task ${id}\`.`;
}

export interface OrchestrationDeps {
  ctx: Context;
  send(sessionId: string, options: SendOptions): Promise<Result>;
  continueChat(sessionId: string, text: string): Promise<Result>;
  startWorker(
    origin: Workspace,
    lane: PlanLane,
    task: SendOptions,
    buildsOn: string[],
  ): Workspace;
  stopWorkspace(workspace: Workspace): void;
  archive(workspaceId: string): Promise<Result>;
  transcript(sessionId: string): Promise<ChatItem[]>;
  waitingSessions(): string[];
  taskChecks: TaskChecks;
}

export interface TaskChecks {
  required(workspaceId: string): Promise<boolean>;
  start(workspaceId: string): void;
  stop(workspaceId: string): void;
  wereInterrupted(workspaceId: string): boolean;
  messaged(sessionId: string): void;
  accept(workspaceId: string): void;
}

export interface Orchestration {
  runCli(call: CliCall): Promise<CliReply>;
  turnFinished(sessionId: string): Promise<void>;
  taskChecked(workspaceId: string, problem: string | null): Promise<void>;
  workspaceArchived(workspaceId: string): Promise<void>;
  interruptTasks(workspaceIds: string[]): void;
  resumeRun(runId: string): Promise<Result>;
  resumeTask(runId: string, taskId: string): Promise<Result>;
  answerQuestion(
    runId: string,
    questionId: string,
    answer: string,
  ): Promise<Result>;
  resolveGate(runId: string, gateId: string, choice: string): Promise<Result>;
  approvePlan(
    workspaceId: string,
    tasks: PlannedTask[],
    planId: string,
  ): Promise<Result>;
}

export type Command = (call: CliCall, args: string[]) => Promise<CliReply>;

export class CliError extends Error {}

export function done(output: string): CliReply {
  return { ok: true, output };
}

export function failed(output: string): CliReply {
  return { ok: false, output };
}

function ok(): Result {
  return { ok: true, value: undefined };
}

function list(value: string | undefined, separator = LIST_SEPARATOR): string[] {
  if (!value) return [];
  return value
    .split(separator)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function required(value: string | undefined, flag: string): string {
  if (!value?.trim()) throw new CliError(`Missing --${flag}.`);
  return value.trim();
}

function oneOf<T extends string>(
  value: string | undefined,
  allowed: readonly T[],
  flag: string,
): T {
  if (allowed.includes(value as T)) return value as T;
  throw new CliError(`--${flag} must be one of: ${allowed.join(', ')}.`);
}

export function flags<T extends Record<string, 'string' | 'boolean'>>(
  args: string[],
  spec: T,
): { [K in keyof T]?: T[K] extends 'boolean' ? boolean : string } {
  const options = Object.fromEntries(
    Object.entries(spec).map(([name, type]) => [name, { type }]),
  );
  try {
    return parseArgs({ args, options, strict: true }).values as never;
  } catch (error) {
    throw new CliError(errorMessage(error));
  }
}

export function repoNamed(
  ctx: Context,
  name: string | undefined,
): string | null {
  if (!name) return null;
  const repo = ctx.store.state.repos.find((entry) => entry.name === name);
  if (!repo) throw new CliError(`There is no repository named ${name}.`);
  return repo.id;
}

export async function runCommand(
  commands: Record<string, Command>,
  call: CliCall,
): Promise<CliReply> {
  const [first = 'help', second = ''] = call.argv;
  const pair = `${first} ${second}`;
  const [name, args] = commands[pair]
    ? [pair, call.argv.slice(2)]
    : [first, call.argv.slice(1)];
  const command = commands[name];
  if (!command)
    return failed(`Unknown command "${pair.trim()}". Run \`korev help\`.`);
  try {
    return await command(call, args);
  } catch (error) {
    if (error instanceof CliError) return failed(error.message);
    throw error;
  }
}

function taskLine(run: OrchestrationRun, task: OrchestrationTask): string {
  const deps = task.deps.length ? ` (after ${task.deps.join(', ')})` : '';
  const summary = task.checkProblem ?? task.result?.summary;
  const result = summary ? ` - ${summary}` : '';
  return `${task.id} [${taskState(run, task)}] ${task.title}${deps}${result}`;
}

function taskJson(run: OrchestrationRun, task: OrchestrationTask) {
  return { ...task, state: taskState(run, task) };
}

function decisionLines(run: OrchestrationRun, task: OrchestrationTask) {
  const decided = run.gates.filter(
    (gate) => gate.taskId === task.id && gate.resolution !== null,
  );
  if (!decided.length) return null;
  return [
    'The user already made these decisions for this task:',
    ...decided.map((gate) => `- ${gate.question} ${gate.resolution}`),
  ].join('\n');
}

function doneWhenLines(task: OrchestrationTask) {
  if (!task.doneWhen?.length) return null;
  return ['Done when:', ...task.doneWhen.map((item) => `- ${item}`)].join('\n');
}

function earlierWorkLines(branches: string[], canEdit: boolean) {
  if (!branches.length) return null;
  const start = `Your branch starts from the work of earlier tasks, on these branches: ${branches.join(', ')}. Korev merged them in where it could.`;
  const next = canEdit
    ? 'Before you start, run `git merge <branch>` for each one. It only does something after a conflict: then resolve it and commit.'
    : 'Before you start, run `git merge-base --is-ancestor <branch> HEAD` for each one. If one fails, its work is missing because of a conflict: report that with `korev done --outcome failed`.';
  return `${start} ${next}`;
}

export function workerPreamble(
  run: OrchestrationRun,
  task: OrchestrationTask,
  buildsOn: string[] = [],
  canEdit = true,
): string {
  return [
    `You are a worker in a Korev orchestration run. Another agent, the coordinator, gave you this task.`,
    `Task ${task.id}: ${task.title}`,
    run.objective ? `Objective of the whole run: ${run.objective}` : null,
    task.spec,
    doneWhenLines(task),
    earlierWorkLines(buildsOn, canEdit),
    decisionLines(run, task),
    [
      `Work only in this workspace and commit on its branch.`,
      `When you finish, or cannot finish, run exactly once: korev done --outcome succeeded|failed --summary "<what you did, what changed, what is left>" [--files a,b]. Then end your turn.`,
      `To tell the coordinator something earlier: korev send --to ${COORDINATOR} --type status|escalation --body "<text>".`,
      `If you need an answer to continue, run korev ask --question "<question>" instead of asking the user, then end your turn.`,
      `Run korev help to see every command.`,
    ].join('\n'),
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function createOrchestration(deps: OrchestrationDeps): Orchestration {
  const { ctx } = deps;
  const runs = () => ctx.store.state.runs;

  function saveAndEmit() {
    ctx.store.save();
    ctx.emitState();
  }

  function workspaceChat(sessionId: string) {
    for (const workspace of ctx.store.state.workspaces) {
      const session = workspace.sessions.find(
        (entry) => entry.id === sessionId,
      );
      if (session) return { workspace, session };
    }
    throw new CliError('Only agents in a workspace can run korev commands.');
  }

  function coordinatedRun(sessionId: string) {
    return runs().findLast((run) => run.coordinatorSessionId === sessionId);
  }

  function workerTask(sessionId: string) {
    for (const run of runs().toReversed()) {
      const task = run.tasks.find((entry) => entry.sessionId === sessionId);
      if (task) return { run, task };
    }
    return null;
  }

  function activeTask(sessionId: string) {
    const found = workerTask(sessionId);
    return found?.task.status === 'dispatched' ? found : null;
  }

  function runningTask(sessionId: string) {
    const found = workerTask(sessionId);
    return found && taskIsRunning(found.task) ? found : null;
  }

  function reopen(task: OrchestrationTask) {
    if (task.status !== 'checking' || !task.workspaceId) return;
    Object.assign(task, { status: 'dispatched', result: null });
    deps.taskChecks.stop(task.workspaceId);
  }

  function needsChecks(task: OrchestrationTask): Promise<boolean> {
    return task.workspaceId
      ? deps.taskChecks.required(task.workspaceId)
      : Promise.resolve(false);
  }

  function requireRun(sessionId: string) {
    const run = coordinatedRun(sessionId);
    if (!run)
      throw new CliError(
        'You do not coordinate a run yet. Run `korev run create` first.',
      );
    return run;
  }

  function findTask(run: OrchestrationRun, id: string | undefined) {
    const task = run.tasks.find((entry) => entry.id === required(id, 'task'));
    if (!task) throw new CliError(`There is no task ${id} in this run.`);
    return task;
  }

  function createRun(sessionId: string, objective: string): OrchestrationRun {
    const { workspace, session } = workspaceChat(sessionId);
    if (teamOf(workspace) && (!workspace.teamCopy || session.role))
      throw new CliError(
        'Only the lead adds agents in this mission. Do this work yourself.',
      );
    const parent = workerTask(sessionId)?.run ?? null;
    const depth = parent ? parent.depth + 1 : 0;
    if (depth > MAX_RUN_DEPTH)
      throw new CliError(
        `Runs can nest only ${MAX_RUN_DEPTH} levels deep. Do this task yourself.`,
      );
    const existing = coordinatedRun(sessionId);
    if (existing?.tasks.some(taskIsRunning))
      throw new CliError(
        'Your current run still has workers running. Finish or stop them first.',
      );
    const run: OrchestrationRun = {
      id: ctx.deps.newId(),
      coordinatorSessionId: sessionId,
      coordinatorWorkspaceId: workspace.id,
      objective,
      depth,
      parentRunId: parent?.id ?? null,
      tasks: [],
      questions: [],
      gates: [],
      wakes: 0,
      paused: false,
      heldMessages: [],
      createdAt: ctx.deps.now().toISOString(),
    };
    if (workspace.plan?.approvedAt === null) delete workspace.plan;
    runs().push(run);
    saveAndEmit();
    return run;
  }

  function checkedDeps(run: OrchestrationRun, ids: string[], before: number) {
    const earlier = new Set(run.tasks.slice(0, before).map((task) => task.id));
    const unknown = ids.filter((id) => !earlier.has(id));
    if (unknown.length)
      throw new CliError(
        `A task can only depend on tasks created before it. Not allowed: ${unknown.join(', ')}.`,
      );
    return ids;
  }

  function messageLimit(run: OrchestrationRun): number {
    const lead = ctx.workspace(run.coordinatorWorkspaceId);
    return teamOf(lead)?.limits.messages ?? MAX_WAKES_PER_RUN;
  }

  function countWake(run: OrchestrationRun) {
    if (run.paused) return;
    run.wakes += 1;
    if (run.wakes <= messageLimit(run)) return;
    run.paused = true;
    const coordinator = ctx.workspace(run.coordinatorWorkspaceId);
    ctx.deps.notify({
      title: RUN_PAUSED_TITLE,
      body: `${workspaceLabel(coordinator)} reached ${messageLimit(run)} messages. Click Resume run ${RESUME_PLACES}.`,
      workspaceId: coordinator.id,
      sessionId: run.coordinatorSessionId,
    });
  }

  function wake(run: OrchestrationRun, text: string): Promise<Result> {
    countWake(run);
    if (run.paused) run.heldMessages.push(text);
    saveAndEmit();
    if (run.paused) return Promise.resolve(ok());
    return deps.continueChat(run.coordinatorSessionId, text);
  }

  function deliver(
    run: OrchestrationRun,
    sessionId: string,
    text: string,
  ): Promise<Result> {
    if (sessionId === run.coordinatorSessionId) return wake(run, text);
    countWake(run);
    saveAndEmit();
    if (run.paused)
      return Promise.resolve({
        ok: false,
        message: RUN_PAUSED,
      });
    return message(sessionId, text);
  }

  async function message(sessionId: string, text: string): Promise<Result> {
    const sent = await deps.continueChat(sessionId, text);
    if (sent.ok) deps.taskChecks.messaged(sessionId);
    return sent;
  }

  function senderName(sessionId: string): string {
    const task = workerTask(sessionId)?.task;
    if (task) return `worker of ${task.id}`;
    if (coordinatedRun(sessionId)) return 'coordinator';
    return `workspace ${workspaceLabel(workspaceChat(sessionId).workspace)}`;
  }

  function withReplyHint(sessionId: string, body: string): string {
    const { workspace } = workspaceChat(sessionId);
    return `${body}\n\nReply with \`korev send --to ${workspace.name} --body "..."\`.`;
  }

  function agentOptions(
    coordinator: ChatSession,
    values: { agent?: string; model?: string; effort?: string },
    text: string,
  ): SendOptions {
    const agent = values.agent
      ? oneOf(values.agent, AGENT_KINDS, 'agent')
      : coordinator.agent;
    const sameAgent = agent === coordinator.agent;
    const { settings } = ctx.store.state;
    return {
      text,
      agent,
      model:
        values.model ??
        (sameAgent ? coordinator.model : settings.defaultModels[agent]),
      effort:
        values.effort ??
        (sameAgent ? coordinator.effort : settings.defaultEffort[agent]),
      planMode: false,
      fast: sameAgent && coordinator.fast,
      fromKorev: true,
    };
  }

  function teamOf(workspace: Workspace): Team | null {
    return missionTeam(ctx.store.state, workspace.id);
  }

  function checkedRole(sessionId: string, id: string | undefined) {
    if (!id) return undefined;
    const problem = roleProblem(teamOf(workspaceChat(sessionId).workspace), id);
    if (problem) throw new CliError(problem);
    return id;
  }

  function teamOptions(
    team: Team,
    task: OrchestrationTask,
    values: { agent?: string; model?: string; effort?: string },
    text: string,
  ): SendOptions {
    if (values.agent || values.model || values.effort)
      throw new CliError(
        "This mission's team picks the agent and the model. Set the role of the task instead.",
      );
    return {
      text,
      ...loadout(roleOfTask(team, task) ?? team.lead, ctx.store.state.settings),
      planMode: false,
      fast: false,
      fromKorev: true,
    };
  }

  function replacePlan(
    lead: Workspace,
    run: OrchestrationRun,
    tasks: PlannedTask[],
  ): boolean {
    const isShown =
      lead.plan?.approvedAt === null &&
      lead.plan.runId === run.id &&
      JSON.stringify(lead.plan.tasks) === JSON.stringify(tasks);
    if (isShown) return false;
    lead.plan = {
      id: ctx.deps.newId(),
      runId: run.id,
      tasks,
      approvedAt: null,
    };
    saveAndEmit();
    return true;
  }

  function showPlan(
    lead: Workspace,
    run: OrchestrationRun,
    tasks: PlannedTask[],
  ): CliReply {
    if (replacePlan(lead, run, tasks))
      ctx.deps.notify({
        title: PLAN_TITLE,
        body: tasks.map(({ title }) => title).join(', '),
        workspaceId: lead.id,
        sessionId: run.coordinatorSessionId,
      });
    return done(PLAN_SHOWN);
  }

  function refreshPlan(run: OrchestrationRun) {
    const lead = ctx.workspace(run.coordinatorWorkspaceId);
    const team = teamOf(lead);
    if (!team || lead.plan?.approvedAt !== null || lead.plan.runId !== run.id)
      return;
    const shownIds = lead.plan.tasks.map(({ id }) => id);
    replacePlan(lead, run, tasksToApprove(team, run, shownIds));
  }

  async function openBranch(
    repo: Repo,
    task: OrchestrationTask,
  ): Promise<string | null> {
    const workspace = ctx.store.state.workspaces.find(
      ({ id }) => id === task.workspaceId,
    );
    if (workspace?.repoId !== repo.id) return null;
    const { branch, baseBranch } = workspace;
    const isMerged = ctx
      .runtime(workspace.id)
      .prs.some((pr) => pr.state === 'MERGED' && pr.headRefName === branch);
    if (isMerged) return null;
    return (await hasOwnCommits(ctx.git, repo.path, branch, baseBranch))
      ? branch
      : null;
  }

  async function earlierBranches(
    repo: Repo,
    run: OrchestrationRun,
    task: OrchestrationTask,
  ): Promise<string[]> {
    const earlier = run.tasks.filter(({ id }) => task.deps.includes(id));
    const branches = await Promise.all(
      earlier.map(async (needed) => {
        const branch = await openBranch(repo, needed);
        return branch ? [branch] : earlierBranches(repo, run, needed);
      }),
    );
    return [...new Set(branches.flat())];
  }

  function refuseUnlessReady(run: OrchestrationRun, task: OrchestrationTask) {
    const state = taskState(run, task);
    if (state === 'pending')
      throw new CliError(`${task.id} waits for ${task.deps.join(', ')}.`);
    if (state === 'blocked')
      throw new CliError(
        `${task.id} waits for the user to resolve a decision gate.`,
      );
    if (taskIsRunning(task) || state === 'completed')
      throw new CliError(`${task.id} is already ${state}.`);
  }

  function needsNewAnswer(task: OrchestrationTask, before: PlannedTask) {
    if (task.workspaceId) return (task.role ?? null) !== before.role;
    return JSON.stringify(plannedTask(task)) !== JSON.stringify(before);
  }

  function changesTheWork(task: OrchestrationTask, before: PlannedTask) {
    const { title, spec, doneWhen } = plannedTask(task);
    return (
      title !== before.title ||
      spec !== before.spec ||
      doneWhen.join() !== before.doneWhen.join()
    );
  }

  function closePlanOf(lead: Workspace, task: OrchestrationTask) {
    if (lead.plan?.approvedAt !== null) return;
    if (!lead.plan.tasks.some(({ id }) => id === task.id)) return;
    const tasks = lead.plan.tasks
      .filter(({ id }) => id !== task.id)
      .map((planned) => ({
        ...planned,
        after: planned.after.filter((id) => id !== task.id),
      }));
    if (tasks.length) lead.plan = { ...lead.plan, id: ctx.deps.newId(), tasks };
    else delete lead.plan;
  }

  function linkedWorkspace(origin: Workspace, name: string) {
    const workspace = ctx.store.state.workspaces.find(
      (entry) =>
        (entry.id === name || entry.name === name) &&
        entry.groupId !== null &&
        entry.groupId === origin.groupId &&
        !entry.archivedAt,
    );
    if (!workspace)
      throw new CliError(`There is no linked workspace named ${name}.`);
    return workspace;
  }

  function openWorkspaceNamed(sender: Workspace, name: string) {
    const open = ctx.store.state.workspaces.filter(
      (entry) => !entry.archivedAt && entry.id !== sender.id,
    );
    const matches = open.filter(
      (entry) =>
        entry.id === name || entry.name === name || entry.label === name,
    );
    const sameRepo = matches.filter((entry) => entry.repoId === sender.repoId);
    const [target, ...others] = sameRepo.length ? sameRepo : matches;
    if (!target)
      throw new CliError(
        `There is no open workspace named ${name}. Open workspaces: ${open.map((entry) => entry.name).join(', ') || 'none'}.`,
      );
    if (others.length)
      throw new CliError(
        `Several workspaces are named ${name}. Send to one by its id: ${matches.map((entry) => entry.id).join(', ')}.`,
      );
    return target;
  }

  function workspaceRecipient(sessionId: string, name: string): string {
    const { workspace } = workspaceChat(sessionId);
    return openWorkspaceNamed(workspace, name).sessions[0].id;
  }

  async function reuseWorkspace(
    origin: Workspace,
    name: string,
    allowStale: boolean,
  ) {
    const workspace = linkedWorkspace(origin, name);
    const isInUse = runs().some((run) =>
      run.tasks.some(
        (task) => task.workspaceId === workspace.id && taskIsRunning(task),
      ),
    );
    const { stage = 'idle' } = workspace.workflow ?? {};
    if (
      isInUse ||
      stage !== 'idle' ||
      workspace.sessions.some((s) => ctx.runningSessions.has(s.id))
    )
      throw new CliError(`${workspace.name} is still running.`);
    const behind = await commitsBehind(
      ctx.git,
      workspace.path,
      workspace.baseBranch,
    );
    if (behind > STALE_COMMIT_LIMIT && !allowStale)
      throw new CliError(
        `${workspace.name} is ${behind} commits behind origin/${workspace.baseBranch}. Start the worker in a new workspace, or pass --allow-stale.`,
      );
    return workspace;
  }

  const commands: Record<string, Command> = {
    help: async () => done(GUIDE),

    'run create': async (call, args) => {
      const values = flags(args, { objective: 'string' });
      createRun(call.sessionId, required(values.objective, 'objective'));
      return done(
        'Created a run. Add tasks with `korev task create`, then start workers with `korev worker start`.',
      );
    },

    'run show': async (call, args) => {
      const values = flags(args, { json: 'boolean' });
      const run = requireRun(call.sessionId);
      if (values.json)
        return done(
          JSON.stringify({
            ...run,
            tasks: run.tasks.map((task) => taskJson(run, task)),
          }),
        );
      return done(
        [
          `Objective: ${run.objective || '(none)'}`,
          run.paused ? RUN_PAUSED : null,
          ...run.tasks.map((task) => taskLine(run, task)),
        ]
          .filter(Boolean)
          .join('\n'),
      );
    },

    'task create': async (call, args) => {
      const values = flags(args, {
        title: 'string',
        spec: 'string',
        deps: 'string',
        repo: 'string',
        role: 'string',
        'done-when': 'string',
      });
      const role = checkedRole(call.sessionId, values.role);
      const run =
        coordinatedRun(call.sessionId) ?? createRun(call.sessionId, '');
      const task: OrchestrationTask = {
        id: `${TASK_ID_PREFIX}${nextTaskNumber(run)}`,
        title: required(values.title, 'title'),
        spec: required(values.spec, 'spec'),
        deps: checkedDeps(run, list(values.deps), run.tasks.length),
        repoId: repoNamed(ctx, values.repo),
        status: 'pending',
        workspaceId: null,
        sessionId: null,
        result: null,
        role,
        doneWhen: list(values['done-when'], RESULT_SEPARATOR),
      };
      run.tasks.push(task);
      saveAndEmit();
      refreshPlan(run);
      return done(`Created ${task.id} [${taskState(run, task)}].`);
    },

    'task list': async (call, args) => {
      const values = flags(args, { ready: 'boolean', json: 'boolean' });
      const run = requireRun(call.sessionId);
      const tasks = run.tasks.filter(
        (task) => !values.ready || taskState(run, task) === 'ready',
      );
      if (values.json)
        return done(JSON.stringify(tasks.map((task) => taskJson(run, task))));
      if (!tasks.length) return done('No tasks.');
      return done(tasks.map((task) => taskLine(run, task)).join('\n'));
    },

    'task update': async (call, args) => {
      const values = flags(args, {
        id: 'string',
        title: 'string',
        spec: 'string',
        deps: 'string',
        status: 'string',
        role: 'string',
        'done-when': 'string',
      });
      const run = requireRun(call.sessionId);
      const task = findTask(run, values.id);
      const role = checkedRole(call.sessionId, values.role);
      const before = plannedTask(task);
      if (role) task.role = role;
      if (values.title) task.title = values.title.trim();
      if (values.spec) task.spec = values.spec.trim();
      if (values.deps !== undefined)
        task.deps = checkedDeps(
          run,
          list(values.deps),
          run.tasks.indexOf(task),
        );
      if (values['done-when'] !== undefined)
        task.doneWhen = list(values['done-when'], RESULT_SEPARATOR);
      if (needsNewAnswer(task, before)) task.approved = false;
      if (values.status) {
        const status = oneOf(values.status, SETTABLE_STATUSES, 'status');
        await refuseWhileBusy(task);
        const mustPass =
          status === 'completed' &&
          UNCHECKED_STATUSES.includes(task.status) &&
          (await needsChecks(task));
        if (mustPass) return closeAfterChecks(task);
        if (status === 'completed' && task.checkProblem) acceptWork(task);
        task.status = status;
        delete task.checkProblem;
        if (status !== 'pending')
          closePlanOf(ctx.workspace(run.coordinatorWorkspaceId), task);
      }
      saveAndEmit();
      refreshPlan(run);
      const workerMissesIt =
        taskIsRunning(task) && changesTheWork(task, before);
      return done(
        [taskLine(run, task), workerMissesIt && unseenChange(task)]
          .filter(Boolean)
          .join('\n'),
      );
    },

    'worker start': async (call, args) => {
      const values = flags(args, {
        task: 'string',
        agent: 'string',
        model: 'string',
        effort: 'string',
        workspace: 'string',
        'allow-stale': 'boolean',
      });
      const run = requireRun(call.sessionId);
      if (run.paused) throw new CliError(RUN_PAUSED);
      const task = findTask(run, values.task);
      const coordinator = workspaceChat(call.sessionId);
      const team = teamOf(coordinator.workspace);
      refuseUnlessReady(run, task);
      const buildsOn = team
        ? await earlierBranches(
            ctx.repo(task.repoId ?? coordinator.workspace.repoId),
            run,
            task,
          )
        : [];
      const reused = values.workspace
        ? await reuseWorkspace(
            coordinator.workspace,
            values.workspace,
            values['allow-stale'] ?? false,
          )
        : null;
      refuseUnlessReady(run, task);
      if (team) {
        const mission = { team, lead: coordinator.workspace, runs: runs() };
        const problem = startProblem(mission, task);
        if (problem) throw new CliError(problem);
        if (needsApproval(mission, task))
          return showPlan(
            coordinator.workspace,
            run,
            tasksToApprove(team, run, [task.id]),
          );
      }
      const preamble = workerPreamble(
        run,
        task,
        buildsOn,
        team ? (roleOfTask(team, task)?.canEdit ?? true) : true,
      );
      const options = team
        ? teamOptions(team, task, values, preamble)
        : agentOptions(coordinator.session, values, preamble);
      const workspace =
        reused ??
        deps.startWorker(
          coordinator.workspace,
          {
            name: task.title,
            body: task.spec,
            repoId: task.repoId ?? undefined,
          },
          options,
          buildsOn,
        );
      if (team) {
        workspace.sessions[0].role = roleOfTask(team, task)?.id;
        closePlanOf(coordinator.workspace, task);
      }
      for (const earlier of runs().flatMap((entry) => entry.tasks))
        if (earlier.workspaceId === workspace.id) delete earlier.checkProblem;
      Object.assign(task, {
        status: 'dispatched',
        result: null,
        checkProblem: undefined,
        workspaceId: workspace.id,
        sessionId: workspace.sessions[0].id,
      });
      saveAndEmit();
      if (reused) {
        const sent = await deps.send(workspace.sessions[0].id, options);
        if (!sent.ok) {
          task.status = 'failed';
          saveAndEmit();
          throw new CliError(sent.message);
        }
      }
      return done(
        `Started a worker for ${task.id} in workspace ${workspace.name}. Its report arrives as a message in this chat. End your turn unless you have other work.`,
      );
    },

    'worker list': async (call, args) => {
      const values = flags(args, { json: 'boolean' });
      const run = requireRun(call.sessionId);
      const workers = run.tasks
        .filter((task) => task.workspaceId)
        .map((task) => {
          const workspace = ctx.store.state.workspaces.find(
            (entry) => entry.id === task.workspaceId,
          );
          return {
            task: task.id,
            state: taskState(run, task),
            workspace: workspace?.name ?? null,
            status: workspace?.archivedAt
              ? 'archived'
              : ctx.runtime(task.workspaceId ?? '').status,
          };
        });
      if (values.json) return done(JSON.stringify(workers));
      if (!workers.length) return done('No workers yet.');
      return done(
        workers
          .map(
            (worker) =>
              `${worker.task} [${worker.state}] ${worker.workspace}: ${worker.status}`,
          )
          .join('\n'),
      );
    },

    'worker stop': async (call, args) => {
      const run = requireRun(call.sessionId);
      const task = findTask(run, flags(args, { task: 'string' }).task);
      if (!taskIsRunning(task) || !task.workspaceId)
        throw new CliError(`${task.id} has no running worker.`);
      task.status = 'interrupted';
      saveAndEmit();
      deps.stopWorkspace(ctx.workspace(task.workspaceId));
      return done(
        `Stopped the worker of ${task.id}. Start it again with \`korev worker start --task ${task.id} --workspace <name>\`.`,
      );
    },

    'worker release': async (call, args) => {
      const run = requireRun(call.sessionId);
      const task = findTask(run, flags(args, { task: 'string' }).task);
      if (!task.workspaceId) throw new CliError(`${task.id} has no worker.`);
      if (taskIsRunning(task))
        throw new CliError(
          `${task.id} is still running. Stop it with \`korev worker stop\` first.`,
        );
      const archived = await deps.archive(task.workspaceId);
      if (!archived.ok) throw new CliError(archived.message);
      return done(`Archived the workspace of ${task.id}.`);
    },

    done: async (call, args) => {
      const values = flags(args, {
        outcome: 'string',
        summary: 'string',
        files: 'string',
      });
      const found = runningTask(call.sessionId);
      if (!found) throw new CliError('You have no running task to report on.');
      const { run, task } = found;
      const outcome = oneOf(values.outcome, OUTCOMES, 'outcome');
      const summary = required(values.summary, 'summary');
      const result = { outcome, summary, files: list(values.files) };
      if (outcome === 'succeeded' && (await needsChecks(task))) {
        Object.assign(task, { status: 'checking', result });
        saveAndEmit();
        return done(
          'Korev checks your work after this turn. You get a message if something fails. End your turn now.',
        );
      }
      deps.taskChecks.stop(task.workspaceId!);
      task.status = outcome === 'succeeded' ? 'completed' : 'failed';
      task.result = result;
      const sent = await wake(run, doneMessage(run, task));
      if (!sent.ok) return failed(`Recorded, but ${sent.message}.`);
      return done('Reported to the coordinator. End your turn now.');
    },

    ask: async (call, args) => {
      const values = flags(args, { question: 'string', options: 'string' });
      const found = runningTask(call.sessionId);
      if (!found) throw new CliError('Only a running worker can ask.');
      const { run, task } = found;
      reopen(task);
      const question = {
        id: `${QUESTION_ID_PREFIX}${run.questions.length + 1}`,
        taskId: task.id,
        askerSessionId: call.sessionId,
        question: required(values.question, 'question'),
        options: list(values.options),
        answer: null,
      };
      run.questions.push(question);
      const options = question.options.length
        ? `\nOptions: ${question.options.join(', ')}`
        : '';
      await wake(
        run,
        korevMessage(
          `worker of ${task.id}`,
          'question',
          `${question.id}: ${question.question}${options}\n\nAnswer with \`korev reply --id ${question.id} --body "..."\`.`,
        ),
      );
      return done(
        `Asked the coordinator (${question.id}). End your turn now. The answer arrives as your next message.`,
      );
    },

    reply: async (call, args) => {
      const values = flags(args, { id: 'string', body: 'string' });
      const run = requireRun(call.sessionId);
      const sent = await answer(
        run,
        required(values.id, 'id'),
        required(values.body, 'body'),
        'coordinator',
      );
      if (!sent.ok) throw new CliError(sent.message);
      return done('Answered.');
    },

    'gate create': async (call, args) => {
      const values = flags(args, {
        task: 'string',
        question: 'string',
        options: 'string',
      });
      const run = gateRun(call.sessionId, required(values.task, 'task'));
      const task = findTask(run, values.task);
      const options = list(values.options);
      if (options.length < 2)
        throw new CliError('A gate needs at least two --options.');
      const gate = {
        id: `${GATE_ID_PREFIX}${run.gates.length + 1}`,
        taskId: task.id,
        question: required(values.question, 'question'),
        options,
        resolution: null,
      };
      reopen(task);
      run.gates.push(gate);
      saveAndEmit();
      ctx.deps.notify({
        title: DECISION_NEEDED_TITLE,
        body: gate.question,
        workspaceId: run.coordinatorWorkspaceId,
        sessionId: run.coordinatorSessionId,
      });
      return done(
        `Created ${gate.id}. ${task.id} is blocked until the user picks an option in Korev. End your turn: the choice arrives as a message.`,
      );
    },

    'gate list': async (call, args) => {
      const values = flags(args, { task: 'string' });
      const run =
        coordinatedRun(call.sessionId) ?? workerTask(call.sessionId)?.run;
      if (!run) throw new CliError('You are not part of any run.');
      const gates = run.gates.filter(
        (gate) => !values.task || gate.taskId === values.task,
      );
      if (!gates.length) return done('No gates.');
      return done(
        gates
          .map(
            (gate) =>
              `${gate.id} (${gate.taskId}) ${gate.question} [${gate.options.join(' | ')}] -> ${gate.resolution ?? 'waiting for the user'}`,
          )
          .join('\n'),
      );
    },

    send: async (call, args) => {
      const values = flags(args, {
        to: 'string',
        body: 'string',
        type: 'string',
      });
      const type = values.type
        ? oneOf(values.type, MESSAGE_TYPES, 'type')
        : MESSAGE_TYPES[0];
      const body = required(values.body, 'body');
      const { run, sessionIds } = recipients(
        call.sessionId,
        required(values.to, 'to'),
      );
      if (!sessionIds.length) return done('Nobody matched that target.');
      const text = korevMessage(
        senderName(call.sessionId),
        type,
        run ? body : withReplyHint(call.sessionId, body),
      );
      const results = await Promise.all(
        sessionIds.map((sessionId) =>
          run ? deliver(run, sessionId, text) : message(sessionId, text),
        ),
      );
      const problems = results.flatMap((result) =>
        result.ok ? [] : [result.message],
      );
      if (problems.length) return failed(problems.join('\n'));
      return done(`Sent to ${sessionIds.length} agent(s).`);
    },
  };

  function doneMessage(run: OrchestrationRun, task: OrchestrationTask) {
    const result = task.result!;
    const ready = run.tasks.filter(
      (other) =>
        other.deps.includes(task.id) && taskState(run, other) === 'ready',
    );
    const allDone = run.tasks.every((entry) => entry.status === 'completed');
    return korevMessage(
      `worker of ${task.id}`,
      'worker_done',
      [
        `${task.id} (${task.title}) ${result.outcome}.`,
        task.checkProblem ?? null,
        task.checkProblem
          ? `The worker reported: ${result.summary}`
          : result.summary,
        result.files.length ? `Files: ${result.files.join(', ')}` : null,
        ready.length
          ? `Now ready: ${ready.map((entry) => entry.id).join(', ')}.`
          : null,
        allDone ? 'Every task in the run is completed.' : null,
        task.checkProblem ? afterFailedChecks(task.id) : null,
      ]
        .filter(Boolean)
        .join('\n\n'),
    );
  }

  async function hasFinishedATurn(task: OrchestrationTask) {
    const items = task.sessionId ? await deps.transcript(task.sessionId) : [];
    return items.some((item) => item.kind === 'result');
  }

  async function refuseWhileBusy(task: OrchestrationTask) {
    if (task.status === 'checking')
      throw new CliError(
        `Korev is checking ${task.id}. The result arrives as a message.`,
      );
    if (!taskIsRunning(task)) return;
    if (isRunning(task) || !(await hasFinishedATurn(task)))
      throw new CliError(
        `${task.id} has a running worker. Stop it with \`korev worker stop\` first.`,
      );
  }

  function closeAfterChecks(task: OrchestrationTask): CliReply {
    Object.assign(task, {
      status: 'checking',
      result: { outcome: 'succeeded', summary: CLOSED_BY_LEAD, files: [] },
    });
    saveAndEmit();
    deps.taskChecks.start(task.workspaceId!);
    return done(
      `Korev checks ${task.id} before it is completed. The result arrives as a message in this chat. End your turn.`,
    );
  }

  function acceptWork(task: OrchestrationTask) {
    task.result = { ...task.result!, outcome: 'succeeded' };
    deps.taskChecks.accept(task.workspaceId!);
  }

  function failChecks(task: OrchestrationTask, problem: string) {
    Object.assign(task, {
      status: 'failed',
      checkProblem: problem,
      result: { ...task.result!, outcome: 'failed' },
    });
  }

  function afterFailedChecks(taskId: string): string {
    return `To continue, tell the worker what to do with \`korev send --to ${taskId} --body "..."\`. Korev then checks the work again. To accept the work as it is, run \`korev task update --id ${taskId} --status completed\`.`;
  }

  function gateRun(sessionId: string, taskId: string) {
    const own = coordinatedRun(sessionId);
    if (own?.tasks.some((task) => task.id === taskId)) return own;
    const worker = runningTask(sessionId);
    if (worker?.task.id === taskId) return worker.run;
    throw new CliError(
      `Only the coordinator or the worker of ${taskId} can gate it.`,
    );
  }

  async function answer(
    run: OrchestrationRun,
    questionId: string,
    body: string,
    from: string,
  ): Promise<Result> {
    const question = run.questions.find((entry) => entry.id === questionId);
    if (!question)
      return { ok: false, message: `There is no question ${questionId}.` };
    if (question.answer !== null)
      return { ok: false, message: `${questionId} is already answered.` };
    question.answer = body;
    return deliver(
      run,
      question.askerSessionId,
      korevMessage(
        from,
        'answer',
        `Answer to ${question.id} (${question.question}):\n\n${body}`,
      ),
    );
  }

  function waitsForAnswer(run: OrchestrationRun, task: OrchestrationTask) {
    return (
      run.questions.some(
        (question) => question.taskId === task.id && question.answer === null,
      ) || taskState(run, task) === 'blocked'
    );
  }

  function unknownPlace(lead: Workspace, tasks: PlannedTask[]): string | null {
    const team = teamOf(lead);
    const { repos } = ctx.store.state;
    for (const { repoId, role } of tasks) {
      if (repoId && !repos.some(({ id }) => id === repoId))
        return 'A task is in a repository that Korev does not know';
      const problem = role ? roleProblem(team, role) : null;
      if (problem) return problem;
    }
    return null;
  }

  function findRun(runId: string) {
    return runs().find((entry) => entry.id === runId);
  }

  function recipients(
    sessionId: string,
    to: string,
  ): { run: OrchestrationRun | null; sessionIds: string[] } {
    const ownRun = coordinatedRun(sessionId);
    const workerRun = workerTask(sessionId)?.run;
    if (to === COORDINATOR) {
      if (!workerRun) throw new CliError('You are not a worker in any run.');
      return { run: workerRun, sessionIds: [workerRun.coordinatorSessionId] };
    }
    const run = ownRun ?? workerRun;
    if (!run) {
      if (to.startsWith(RUN_TARGET_PREFIX))
        throw new CliError('You are not part of any run.');
      return { run: null, sessionIds: [workspaceRecipient(sessionId, to)] };
    }
    const live = run.tasks.filter(
      (task) =>
        taskIsRunning(task) && task.sessionId && task.sessionId !== sessionId,
    );
    const sessions = (tasks: OrchestrationTask[]) => ({
      run,
      sessionIds: tasks.map((task) => task.sessionId!),
    });
    if (to === '@all') return sessions(live);
    if (to === '@idle')
      return sessions(live.filter((task) => !isRunning(task)));
    const agent = AGENT_KINDS.find((kind) => to === `@${kind}`);
    if (agent)
      return sessions(live.filter((task) => taskAgent(task) === agent));
    const task = run.tasks.find((entry) => entry.id === to);
    if (task?.sessionId) return { run, sessionIds: [task.sessionId] };
    return { run, sessionIds: [workspaceRecipient(sessionId, to)] };
  }

  function isRunning(task: OrchestrationTask) {
    return ctx.runningSessions.has(task.sessionId ?? '');
  }

  function taskAgent(task: OrchestrationTask): AgentKind | null {
    const workspace = ctx.store.state.workspaces.find(
      (entry) => entry.id === task.workspaceId,
    );
    return (
      workspace?.sessions.find((entry) => entry.id === task.sessionId)?.agent ??
      null
    );
  }

  async function reportUnfinished(
    run: OrchestrationRun,
    task: OrchestrationTask,
    items: ChatItem[],
  ) {
    const result = items.findLast((item) => item.kind === 'result');
    const reply = items.findLast((item) => item.kind === 'assistant');
    const lastReply = reply?.kind === 'assistant' ? reply.text : '(no reply)';
    if (result?.kind === 'result' && result.ok) {
      await wake(
        run,
        korevMessage(
          `worker of ${task.id}`,
          'worker_idle',
          `${task.id} (${task.title}) finished a turn without running korev done. Its last reply:\n\n${lastReply}\n\nAnswer it with \`korev send --to ${task.id} --body "..."\`, or close the task with \`korev task update --id ${task.id} --status completed\`.`,
        ),
      );
      return;
    }
    const reason = result?.kind === 'result' ? result.text : 'It stopped.';
    task.status = 'failed';
    task.result = { outcome: 'failed', summary: reason, files: [] };
    await wake(run, doneMessage(run, task));
  }

  return {
    runCli: (call) => runCommand(commands, call),
    async turnFinished(sessionId) {
      const found = activeTask(sessionId);
      if (!found || waitsForAnswer(found.run, found.task)) return;
      await reportUnfinished(
        found.run,
        found.task,
        await deps.transcript(sessionId),
      );
    },
    async taskChecked(workspaceId, problem) {
      for (const run of runs()) {
        for (const task of run.tasks) {
          if (task.workspaceId !== workspaceId || task.status !== 'checking')
            continue;
          if (problem === null) task.status = 'completed';
          else failChecks(task, problem);
          await wake(run, doneMessage(run, task));
        }
      }
    },
    async workspaceArchived(workspaceId) {
      for (const run of runs()) {
        for (const task of run.tasks) {
          if (task.workspaceId !== workspaceId) continue;
          if (!taskIsRunning(task)) continue;
          task.status = 'failed';
          task.result = {
            outcome: 'failed',
            summary: 'Its workspace was archived.',
            files: [],
          };
          await wake(run, doneMessage(run, task));
        }
      }
    },
    interruptTasks(workspaceIds) {
      for (const task of runs().flatMap((run) => run.tasks)) {
        if (!taskIsRunning(task) || !task.workspaceId) continue;
        if (workspaceIds.includes(task.workspaceId))
          task.status = 'interrupted';
      }
      saveAndEmit();
    },
    async answerQuestion(runId, questionId, text) {
      const run = findRun(runId);
      if (!run) return { ok: false, message: 'Run not found' };
      return answer(run, questionId, text.trim(), USER);
    },
    async resolveGate(runId, gateId, choice) {
      const run = findRun(runId);
      const gate = run?.gates.find((entry) => entry.id === gateId);
      if (!run || !gate) return { ok: false, message: 'Gate not found' };
      if (gate.resolution !== null)
        return { ok: false, message: 'This gate is already resolved' };
      if (!gate.options.includes(choice))
        return { ok: false, message: 'Pick one of the options' };
      gate.resolution = choice;
      const task = run.tasks.find((entry) => entry.id === gate.taskId);
      const text = korevMessage(
        USER,
        'decision',
        `${gate.id} for ${gate.taskId}: ${gate.question}\nThe user chose: ${choice}`,
      );
      const toWorker =
        task && taskIsRunning(task) && task.sessionId
          ? deliver(run, task.sessionId, text)
          : null;
      const results = await Promise.all([wake(run, text), toWorker]);
      return results.find((result) => result && !result.ok) ?? ok();
    },
    async approvePlan(workspaceId, tasks, planId) {
      const lead = ctx.workspace(workspaceId);
      const { plan } = lead;
      const run = findRun(plan?.runId ?? '');
      if (!plan || plan.approvedAt !== null || !run)
        return { ok: false, message: 'There is no plan to approve' };
      if (plan.id !== planId) return { ok: false, message: PLAN_CHANGED };
      if (deps.waitingSessions().includes(run.coordinatorSessionId))
        return { ok: false, message: LEAD_WAITS };
      const problem = planProblem(tasks) ?? unknownPlace(lead, tasks);
      if (problem) return { ok: false, message: problem };
      approvePlannedTasks(run, plan.tasks, tasks);
      lead.plan = {
        ...plan,
        tasks,
        approvedAt: ctx.deps.now().toISOString(),
      };
      const approved = run.tasks.filter(
        (task) => task.approved && !hasMovedOn(task),
      );
      const text = tasks.length
        ? [
            'The user approved the plan and may have changed it. These are the tasks now:',
            ...approved.map((task) => `${taskLine(run, task)}\n${task.spec}`),
            'Start the ready ones with `korev worker start`.',
          ].join('\n\n')
        : run.tasks.length
          ? NO_MORE_TASKS
          : WORK_ALONE;
      return wake(run, korevMessage(USER, 'decision', text));
    },
    async resumeTask(runId, taskId) {
      const run = findRun(runId);
      const task = run?.tasks.find((entry) => entry.id === taskId);
      if (!run || task?.status !== 'interrupted' || !task.sessionId)
        return { ok: false, message: 'This task is not interrupted' };
      const workspace = ctx.store.state.workspaces.find(
        (entry) => entry.id === task.workspaceId,
      );
      if (!workspace || workspace.archivedAt)
        return { ok: false, message: 'The workspace of this task is archived' };
      if (
        task.result &&
        task.workspaceId &&
        deps.taskChecks.wereInterrupted(task.workspaceId)
      ) {
        task.status = 'checking';
        saveAndEmit();
        deps.taskChecks.start(task.workspaceId);
        return ok();
      }
      Object.assign(task, { status: 'dispatched', result: null });
      return deliver(
        run,
        task.sessionId,
        korevMessage(
          USER,
          'resume',
          `Korev stopped while you worked on ${task.id}. Continue the task, then run korev done.`,
        ),
      );
    },
    async resumeRun(runId) {
      const run = findRun(runId);
      if (!run) return { ok: false, message: 'Run not found' };
      const held = run.heldMessages;
      Object.assign(run, { paused: false, wakes: 0, heldMessages: [] });
      saveAndEmit();
      if (!held.length) return ok();
      return deps.continueChat(run.coordinatorSessionId, held.join('\n\n'));
    },
  };
}
