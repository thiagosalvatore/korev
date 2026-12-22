import { useState } from 'react';
import {
  Button,
  cn,
  Dialog,
  Icon,
  LOADING_ICON,
  type IconName,
} from '../../design-system';
import { finishedTasks, isTaskDone } from '../../shared/mission-labels';
import type {
  Mission,
  MissionTask,
  MissionTaskStatus,
} from '../../shared/missions';
import {
  primaryPr,
  type AppState,
  type ChatSession,
  type OrchestrationTask,
  type Workspace,
} from '../../shared/model';
import { sendToChat } from '../actions';
import { api } from '../bridge';
import { reportFailure, reportSendError, toast } from '../ui/toast';
import { openWork } from './navigation';

const TASK_LOOKS: Record<
  MissionTaskStatus,
  { icon: IconName; tone: string; line: string }
> = {
  'needs-you': {
    icon: 'circle-question-mark',
    tone: 'text-warning-text',
    line: 'Needs you',
  },
  working: { icon: LOADING_ICON, tone: 'text-fg-3', line: 'Working' },
  paused: { icon: 'circle-pause', tone: 'text-fg-3', line: 'Paused' },
  'ready-to-merge': {
    icon: 'circle-check',
    tone: 'text-success-text',
    line: 'Ready to merge',
  },
  'in-review': { icon: 'eye', tone: 'text-fg-3', line: 'Waits for a review' },
  waiting: { icon: 'clock', tone: 'text-fg-3', line: 'Waits to start' },
  idle: { icon: 'circle', tone: 'text-fg-4', line: 'Nothing is running' },
  merged: { icon: 'git-merge', tone: 'text-success-text', line: 'Merged' },
  done: { icon: 'circle-check', tone: 'text-success-text', line: 'Done' },
  failed: { icon: 'triangle-alert', tone: 'text-danger-text', line: 'Failed' },
  stopped: { icon: 'circle-pause', tone: 'text-fg-3', line: 'Stopped' },
};
const MAX_INDENT = 3;
const INDENT_PX = 22;

export interface PlacedTask {
  task: MissionTask;
  depth: number;
}

export function tasksInOrder(tasks: MissionTask[]): PlacedTask[] {
  const placed = new Map<string, PlacedTask>();
  const place = (task: MissionTask, depth: number) => {
    if (placed.has(task.id)) return;
    placed.set(task.id, { task, depth });
    for (const next of tasks)
      if (next.after[0] === task.id) place(next, depth + 1);
  };
  const isKnown = (id: string | undefined) => tasks.some((t) => t.id === id);
  for (const task of tasks) if (!isKnown(task.after[0])) place(task, 0);
  for (const task of tasks) place(task, 0);
  return [...placed.values()];
}

function runOf(mission: Mission, task: MissionTask) {
  return mission.runs.find((run) => run.id === task.runId);
}

function runTask(mission: Mission, task: MissionTask) {
  return runOf(mission, task)?.tasks.find((entry) => entry.id === task.taskId);
}

function openQuestion(mission: Mission, task: MissionTask) {
  return runOf(mission, task)?.questions.find(
    (question) => question.taskId === task.taskId && question.answer === null,
  );
}

function openGate(mission: Mission, task: MissionTask) {
  return runOf(mission, task)?.gates.find(
    (gate) => gate.taskId === task.taskId && gate.resolution === null,
  );
}

function leadSession(mission: Mission, lead: Workspace) {
  const run = mission.runs.findLast(
    (entry) => entry.coordinatorWorkspaceId === lead.id,
  );
  return lead.sessions.find(({ id }) => id === run?.coordinatorSessionId);
}

function waitsFor(mission: Mission, task: MissionTask): string | null {
  const titles = mission.tasks
    .filter((other) => task.after.includes(other.id) && !isTaskDone(other))
    .map((other) => other.title);
  return titles.length ? `After ${titles.join(' and ')}` : null;
}

function taskLine(
  mission: Mission,
  task: MissionTask,
  source: OrchestrationTask | undefined,
): string {
  const need = mission.needs.find(
    ({ kind, workspaceId }) =>
      kind !== 'finished' && workspaceId && workspaceId === task.workspaceId,
  );
  if (task.status === 'needs-you')
    return (
      openGate(mission, task)?.question ??
      need?.text ??
      TASK_LOOKS['needs-you'].line
    );
  if (task.status === 'waiting')
    return waitsFor(mission, task) ?? TASK_LOOKS.waiting.line;
  if (task.status === 'done' || task.status === 'failed')
    return source?.result?.summary || TASK_LOOKS[task.status].line;
  return TASK_LOOKS[task.status].line;
}

function TaskRow({
  state,
  mission,
  placed: { task, depth },
}: {
  state: AppState;
  mission: Mission;
  placed: PlacedTask;
}) {
  const workspace = mission.workspaces.find(
    (entry) => entry.id === task.workspaceId,
  );
  const repo = state.repos.find((entry) => entry.id === task.repoId);
  const pr = workspace && primaryPr(workspace, state.runtime[workspace.id]);
  const question = openQuestion(mission, task);
  const { icon, tone } = TASK_LOOKS[task.status];
  const { runId, taskId } = task;
  return (
    <li
      className="flex items-center border-b border-border-1 pr-3 hover:bg-hover"
      style={{ paddingLeft: Math.min(depth, MAX_INDENT) * INDENT_PX }}
    >
      <button
        type="button"
        disabled={!workspace}
        className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 border-0 bg-transparent px-4 py-3 text-left disabled:cursor-default"
        onClick={() => workspace && openWork(workspace.id)}
      >
        <Icon name={icon} size={15} className={cn('mt-0.5 flex-none', tone)} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-fg-1">
              {task.title}
            </span>
            <span className="flex-none text-xs text-fg-3">
              {[repo?.name, pr && `#${pr.number}`].filter(Boolean).join(' ')}
            </span>
          </span>
          <span className="line-clamp-2 text-xs text-fg-2">
            {taskLine(mission, task, runTask(mission, task))}
          </span>
          {question ? (
            <span className="line-clamp-2 text-xs text-fg-2">
              Asked the lead: {question.question}
            </span>
          ) : null}
        </span>
      </button>
      {task.status === 'stopped' && runId && taskId ? (
        <Button
          size="sm"
          onClick={() => api.resumeTask(runId, taskId).then(reportFailure)}
        >
          Resume
        </Button>
      ) : null}
    </li>
  );
}

function AddTaskDialog({
  session,
  leadWaits,
  onClose,
}: {
  session: ChatSession;
  leadWaits: boolean;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const canSend = Boolean(text.trim()) && !sending && !leadWaits;
  async function send() {
    if (!canSend) return;
    setSending(true);
    const sent = await sendToChat(session, `Add a task: ${text.trim()}`).catch(
      reportSendError,
    );
    setSending(false);
    if (!sent) return;
    toast('Sent to the lead');
    onClose();
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title="Add a task"
      description={
        leadWaits
          ? 'The lead waits for your answer. Answer it in the chat first.'
          : 'The lead decides where it fits and which agent does it.'
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!canSend} onClick={send}>
            Send to the lead
          </Button>
        </>
      }
    >
      <textarea
        autoFocus
        aria-label="Task"
        value={text}
        placeholder="What else should this mission do?"
        className="min-h-20 w-full resize-y rounded-md border border-border-2 bg-raised p-2 font-sans text-sm text-fg-1 outline-none focus:border-accent-border"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && event.metaKey) void send();
        }}
      />
    </Dialog>
  );
}

export function TaskRows({
  state,
  mission,
  tasks,
}: {
  state: AppState;
  mission: Mission;
  tasks: MissionTask[];
}) {
  return (
    <ul aria-label="Tasks" className="m-0 list-none p-0">
      {tasksInOrder(tasks).map((placed) => (
        <TaskRow
          key={placed.task.id}
          state={state}
          mission={mission}
          placed={placed}
        />
      ))}
    </ul>
  );
}

export function TaskList({
  state,
  mission,
  lead,
}: {
  state: AppState;
  mission: Mission;
  lead: Workspace;
}) {
  const [adding, setAdding] = useState(false);
  const done = finishedTasks(mission).length;
  const session = leadSession(mission, lead);
  const leadHasOwnWork = !mission.tasks.some(
    (task) => task.workspaceId === lead.id,
  );
  return (
    <>
      <div className="flex h-11 flex-none items-center gap-2 border-b border-border-1 pr-3 pl-4">
        <h2 className="m-0 text-sm font-semibold text-fg-1">Tasks</h2>
        <span className="text-xs text-fg-3">
          {done} of {mission.tasks.length} done
        </span>
        <span className="flex-1" />
        {leadHasOwnWork ? (
          <Button size="sm" variant="ghost" onClick={() => openWork(lead.id)}>
            Work of the lead
          </Button>
        ) : null}
        {session ? (
          <Button
            size="sm"
            variant="ghost"
            icon="plus"
            onClick={() => setAdding(true)}
          >
            Add a task
          </Button>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <TaskRows state={state} mission={mission} tasks={mission.tasks} />
      </div>
      {adding && session ? (
        <AddTaskDialog
          session={session}
          leadWaits={state.waitingSessions.includes(session.id)}
          onClose={() => setAdding(false)}
        />
      ) : null}
    </>
  );
}
