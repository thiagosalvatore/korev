import { useEffect, useId, useState, type ReactNode } from 'react';
import {
  Button,
  cn,
  Icon,
  LoadingRing,
  type IconName,
} from '../../../design-system';
import {
  ASK_FOR_BETTER_TEST,
  FAILS_WITHOUT_FIX,
  PASSES_WITHOUT_FIX,
} from '../../../shared/bug-fix';
import { modelLabel } from '../../../shared/format';
import { missionTeam, type Mission } from '../../../shared/missions';
import {
  MAX_REVIEW_ROUNDS,
  taskIsFinished,
  type AppState,
  type CheckRun,
  type CheckRunState,
  type Repo,
  type Result,
  type WorkflowReasonCode,
  type Workspace,
} from '../../../shared/model';
import {
  loopSteps,
  type TeamCheck,
  type TeamCheckTime,
  type TeamSteps,
} from '../../../shared/teams';
import { workflowReasonLabel } from '../../../shared/workspaces';
import { openSettings } from '../../actions';
import { api } from '../../bridge';
import { useRepoSettingsView } from '../../settings/useRepoSettingsView';
import { reportFailure } from '../../ui/toast';
import { settled } from './check-times';
import { OutputBox } from './OutputBox';

export interface MissionChecksProps {
  state: AppState;
  mission: Mission;
  workspace: Workspace;
}

type Mark = CheckRunState | 'waiting';

const MARKS: Record<Exclude<Mark, 'running'>, [IconName, string]> = {
  passed: ['check', 'text-success-text'],
  failed: ['x', 'text-danger-text'],
  warned: ['triangle-alert', 'text-warning-text'],
  cancelled: ['circle-stop', 'text-fg-3'],
  waiting: ['circle-dot', 'text-fg-3'],
};

const TASK_COMPLETED = 'the task is completed, but Korev does not check this';

const RUN_DETAILS: Record<CheckRunState, string> = {
  running: 'running',
  passed: 'passed',
  failed: 'failed',
  warned: 'warning',
  cancelled: 'stopped',
};

const WAITING_DETAILS: Record<TeamCheckTime, string> = {
  'each-task': 'runs when the agent is done',
  'before-pr': 'runs before the PR',
  'before-merge': 'runs before the merge',
};

const REVIEW_PROBLEMS: ReadonlySet<WorkflowReasonCode> = new Set([
  'review-stopped',
  'review-failed',
  'no-review-block',
  'start-failed',
]);

const CLEAN_REASONS: ReadonlySet<WorkflowReasonCode> = new Set([
  'clean',
  'pr-opened',
  'pr-not-opened',
]);

function RowMark({ mark }: { mark: Mark }) {
  if (mark === 'running')
    return <LoadingRing size={14} className="flex-none text-accent-text" />;
  const [icon, color] = MARKS[mark];
  return <Icon name={icon} size={14} className={cn('flex-none', color)} />;
}

function Row({
  mark,
  detail,
  children,
}: {
  mark: Mark;
  detail?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 border-b border-border-1 py-2 text-sm last:border-b-0">
      <RowMark mark={mark} />
      <span className="min-w-0 flex-1 text-fg-1">{children}</span>
      {detail ? (
        <span className="flex-none text-xs text-fg-3">{detail}</span>
      ) : null}
    </div>
  );
}

function Section({
  title,
  note,
  action,
  children,
}: {
  title: string;
  note?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="mb-6">
      <div className="mb-1 flex min-h-7 items-center gap-2">
        <h2 id={titleId} className="m-0 text-sm font-semibold text-fg-1">
          {title}
        </h2>
        {note ? <span className="text-xs text-fg-3">{note}</span> : null}
        <span className="ml-auto">{action}</span>
      </div>
      {children}
    </section>
  );
}

function CheckOutput({
  workspaceId,
  run,
}: {
  workspaceId: string;
  run: CheckRun;
}) {
  const [output, setOutput] = useState<string | null>(null);
  useEffect(() => {
    let closed = false;
    void api.checkOutput(workspaceId, run.id).then((text) => {
      if (!closed) setOutput(text);
    });
    return () => {
      closed = true;
    };
  }, [workspaceId, run.id]);
  return output ? <OutputBox name={run.name} output={output} /> : null;
}

function couldNotTell({ name, state }: CheckRun): boolean {
  return name === FAILS_WITHOUT_FIX && state === 'cancelled';
}

function runDetail(run: CheckRun): string {
  if (couldNotTell(run)) return 'could not tell';
  if (run.name === FAILS_WITHOUT_FIX && run.state === 'passed')
    return 'confirmed';
  return RUN_DETAILS[run.state];
}

async function askForBetterTest({
  sessions,
  workflow,
}: Workspace): Promise<Result> {
  const builder =
    sessions.find(({ id }) => id === workflow?.builderSessionId) ?? sessions[0];
  if (!builder) return { ok: false, message: 'This mission has no chat' };
  const { agent, model, effort, fast, claudeAccount } = builder;
  return api.send(builder.id, {
    text: ASK_FOR_BETTER_TEST,
    agent,
    model,
    effort,
    fast,
    claudeAccount,
    planMode: false,
  });
}

function WeakTest({ isBusy, onAsk }: { isBusy: boolean; onAsk: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 py-2">
      <p className="m-0 min-w-0 flex-1 basis-60 text-sm text-fg-2">
        It may not test this bug. This is only a warning, so you can still
        merge.
      </p>
      <Button size="sm" variant="secondary" disabled={isBusy} onClick={onAsk}>
        Ask for a better test
      </Button>
    </div>
  );
}

function whatHappensNext(workspace: Workspace, attempts: number) {
  const { workflow } = workspace;
  if (!workflow) return null;
  const { stage, checkFixes, reason } = workflow;
  if (stage === 'fixing' && checkFixes)
    return checkFixes < attempts
      ? `The agent has this output. It is on attempt ${checkFixes} of ${attempts}. After the last one, it asks you.`
      : `The agent has this output. It is on its last attempt. After that, it asks you.`;
  if (stage !== 'idle') return null;
  if (reason?.code === 'check-failed')
    return `The checks still fail after ${reason.fixes ?? attempts} attempts.`;
  if (reason?.code === 'check-blocked') return workflowReasonLabel(reason);
  return null;
}

function ChecksSection({
  state,
  workspace,
  steps,
  repoHasChecks,
}: {
  state: AppState;
  workspace: Workspace;
  steps: TeamSteps | null;
  repoHasChecks: boolean;
}) {
  const [pending, setPending] = useState(false);
  const { workflow, checkRuns: runs = [] } = workspace;
  const failed = runs.some((run) => run.state === 'failed');
  const isBusy =
    pending ||
    (workflow !== undefined && workflow.stage !== 'idle') ||
    workspace.sessions.some(({ id }) => state.runningSessions.includes(id));
  const hasRun = ({ name, run }: TeamCheck) =>
    runs.some((entry) => entry.name === name && entry.command === run);
  const waiting = (steps?.checks ?? []).filter((check) => !hasRun(check));
  const next = steps ? whatHappensNext(workspace, steps.attempts) : null;

  const start = async (call: Promise<Result>) => {
    setPending(true);
    reportFailure(await settled(call));
    setPending(false);
  };

  if (!runs.length && !waiting.length && repoHasChecks)
    return (
      <Section title="1. Checks">
        <p className="m-0 text-sm text-fg-2">
          {steps
            ? 'The team of this mission does not run checks.'
            : 'Korev does not run the checks here. The mission has no team, and agent review is off for this repository.'}
        </p>
      </Section>
    );

  if (!runs.length && !waiting.length)
    return (
      <Section title="1. Checks">
        <p className="mt-0 mb-2 text-sm text-fg-2">
          This repository has no checks. Korev can look for its test and lint
          commands.
        </p>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => openSettings(`repo:${workspace.repoId}`)}
        >
          Open the repository settings
        </Button>
      </Section>
    );

  return (
    <Section
      title="1. Checks"
      note="Korev runs these, not the agent"
      action={
        <Button
          size="sm"
          variant="ghost"
          disabled={isBusy}
          onClick={() => void start(api.runAgentReview(workspace.id))}
        >
          {runs.length ? 'Run again' : 'Run now'}
        </Button>
      }
    >
      {runs.map((run) => (
        <div key={run.id}>
          <Row mark={run.state} detail={runDetail(run)}>
            <span title={run.command}>{run.name}</span>
          </Row>
          {run.state === 'failed' || couldNotTell(run) ? (
            <CheckOutput workspaceId={workspace.id} run={run} />
          ) : null}
          {run.name === PASSES_WITHOUT_FIX ? (
            <WeakTest
              isBusy={isBusy}
              onAsk={() => void start(askForBetterTest(workspace))}
            />
          ) : null}
        </div>
      ))}
      {waiting.map((check) => (
        <Row
          key={`${check.when} ${check.name} ${check.run}`}
          mark="waiting"
          detail={WAITING_DETAILS[check.when]}
        >
          <span title={check.run}>{check.name}</span>
        </Row>
      ))}
      {next ? <p className="mt-2 mb-0 text-sm text-fg-2">{next}</p> : null}
      {workflow?.unchecked && runs.length ? (
        <p className="mt-2 mb-0 text-sm text-fg-2">
          The agent changed files after these checks ran.
        </p>
      ) : null}
      {failed && !isBusy ? (
        <Button
          size="sm"
          className="mt-3"
          onClick={() => void start(api.sendFailedChecks(workspace.id))}
        >
          Send back to the agent
        </Button>
      ) : null}
    </Section>
  );
}

function reviewProgress(
  state: AppState,
  workspace: Workspace,
): { mark: Mark; text: string } {
  const { workflow, sessions } = workspace;
  const session = sessions.find(({ id }) => id === workflow?.reviewSessionId);
  const reviewer = session ? modelLabel(state, session) : 'Another agent';
  const reason = workflow?.reason;
  if (workflow?.stage === 'reviewing')
    return { mark: 'running', text: `${reviewer} is reading the change.` };
  if (workflow?.stage === 'fixing' && !workflow.checkFixes)
    return {
      mark: 'failed',
      text: `${reviewer} found something that must be fixed. The agent is on it.`,
    };
  if (reason?.code === 'findings-left')
    return {
      mark: 'failed',
      text: `${reviewer} still finds something that must be fixed after ${MAX_REVIEW_ROUNDS} rounds: ${reason.detail}.`,
    };
  if (reason && REVIEW_PROBLEMS.has(reason.code))
    return { mark: 'warned', text: workflowReasonLabel(reason) };
  const isClean =
    workflow?.stage === 'opening-pr' ||
    (reason && CLEAN_REASONS.has(reason.code));
  if (isClean && session)
    return {
      mark: 'passed',
      text: `${reviewer} read the change and found nothing that must be fixed.`,
    };
  return {
    mark: 'waiting',
    text: 'Another agent reads the change after the checks pass.',
  };
}

function ReviewSection({
  state,
  workspace,
}: {
  state: AppState;
  workspace: Workspace;
}) {
  const { mark, text } = reviewProgress(state, workspace);
  return (
    <Section title="2. Review">
      <Row mark={mark}>{text}</Row>
    </Section>
  );
}

function DoneWhenSection({
  state,
  workspace,
}: {
  state: AppState;
  workspace: Workspace;
}) {
  const tasks = state.runs
    .flatMap((run) => run.tasks)
    .filter(({ workspaceId }) => workspaceId === workspace.id);
  const task = tasks.find((one) => !taskIsFinished(one)) ?? tasks.at(-1);
  if (!task?.doneWhen?.length) return null;
  const isDone = task.status === 'completed';
  return (
    <Section title="3. Done when" note="from the plan">
      {task.doneWhen.map((item) => (
        <Row
          key={item}
          mark={isDone ? 'passed' : 'waiting'}
          detail={isDone ? TASK_COMPLETED : undefined}
        >
          {item}
        </Row>
      ))}
    </Section>
  );
}

function WorkspaceChecks({
  state,
  workspace,
  repo,
}: {
  state: AppState;
  workspace: Workspace;
  repo: Repo;
}) {
  const [view] = useRepoSettingsView(repo);
  if (!view) return null;
  const steps = loopSteps(
    missionTeam(state, workspace.id),
    view,
    Boolean(workspace.unattended),
  );
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-5">
      <ChecksSection
        state={state}
        workspace={workspace}
        steps={steps}
        repoHasChecks={view.checks.length > 0}
      />
      {steps?.review ? (
        <ReviewSection state={state} workspace={workspace} />
      ) : null}
      <DoneWhenSection state={state} workspace={workspace} />
    </div>
  );
}

export function MissionChecks({ state, workspace }: MissionChecksProps) {
  const repo = state.repos.find(({ id }) => id === workspace.repoId);
  if (!repo) return null;
  return (
    <WorkspaceChecks
      key={workspace.id}
      state={state}
      workspace={workspace}
      repo={repo}
    />
  );
}
