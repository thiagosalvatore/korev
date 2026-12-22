import { useState } from 'react';
import { Button, Switch } from '../../design-system';
import { AUTOMATION_EXAMPLES } from '../../shared/automationExamples';
import { timeAgo } from '../../shared/format';
import type {
  AppState,
  AskChat,
  Automation,
  AutomationDraft,
} from '../../shared/model';
import {
  describeSchedule,
  formatNextRun,
  nextAutomationRun,
} from '../../shared/schedule';
import {
  automationRunsNewestFirst,
  pickerRepos,
} from '../../shared/workspaces';
import { openAsk } from '../actions';
import { DEFAULT_SCHEDULE, repoNames } from '../AutomationsPage';
import { api } from '../bridge';
import { NO_DRAG } from '../layout';
import { reportFailure, reportSendError } from '../ui/toast';
import { Page } from './Page';
import { ScheduleDialog, type EditedSchedule } from './ScheduleDialog';

const NEW_SCHEDULE: AutomationDraft = {
  name: '',
  prompt: '',
  schedule: DEFAULT_SCHEDULE,
  repoIds: [],
  enabled: true,
};
const COLUMNS =
  'grid grid-cols-[minmax(0,1fr)_170px_140px] items-center gap-4 px-2 lg:grid-cols-[minmax(0,1fr)_170px_260px_140px]';

function runResult({ automationRun: run }: AskChat): string {
  if (run!.stage === 'opening') return 'Starting missions';
  if (run!.stage) return 'Did not finish';
  const started = run!.workspaceIds.length + (run!.queued ?? 0);
  if (started === 1) return 'Started 1 mission';
  if (started) return `Started ${started} missions`;
  return run!.notes[0] ?? 'Found nothing to do';
}

// A question in the chat of an old run does not make it the last run.
function lastRunOf(state: AppState, automation: Automation) {
  return automationRunsNewestFirst(state, automation.id).toSorted((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  )[0] as AskChat | undefined;
}

function nextRunText(automation: Automation, running: boolean): string {
  if (running) return 'Running now';
  if (!automation.enabled) return 'Off';
  const next = nextAutomationRun(automation);
  return next ? formatNextRun(next, new Date()) : '';
}

function LastRun({ run, running }: { run: AskChat; running: boolean }) {
  const text = running ? 'Running now' : runResult(run);
  return (
    <button
      type="button"
      title={`${text}. Open the chat of this run.`}
      className="max-w-full cursor-pointer truncate rounded-sm border-0 bg-transparent p-0 text-left text-sm text-fg-2 hover:text-fg-1 hover:underline"
      onClick={() => openAsk(run.id)}
    >
      {timeAgo(run.createdAt)} · {text}
    </button>
  );
}

function ScheduledRow({
  state,
  automation,
  onEdit,
}: {
  state: AppState;
  automation: Automation;
  onEdit: () => void;
}) {
  const lastRun = lastRunOf(state, automation);
  const running = Boolean(
    lastRun && state.runningSessions.includes(lastRun.session.id),
  );
  return (
    <li
      aria-label={automation.name}
      className={`${COLUMNS} border-b border-border-1 py-2.5 text-sm text-fg-2`}
    >
      <button
        type="button"
        aria-label={`Edit ${automation.name}`}
        className="min-w-0 cursor-pointer rounded-sm border-0 bg-transparent p-0 text-left"
        onClick={onEdit}
      >
        <span className="block truncate font-medium text-fg-1">
          {automation.name}
        </span>
        <span className="block truncate text-xs text-fg-3">
          {describeSchedule(automation.schedule)} ·{' '}
          {repoNames(state, automation)}
        </span>
      </button>
      <span className="block truncate first-letter:uppercase">
        {nextRunText(automation, running)}
      </span>
      <span className="min-w-0 max-lg:hidden">
        {lastRun ? (
          <LastRun run={lastRun} running={running} />
        ) : (
          'Has not run yet'
        )}
      </span>
      <span className="flex items-center justify-end gap-3">
        <Button
          size="sm"
          variant="ghost"
          disabled={running}
          onClick={() =>
            api
              .runAutomation(automation.id)
              .then(reportFailure, reportSendError)
          }
        >
          Run now
        </Button>
        <Switch
          ariaLabel={`${automation.name} is on`}
          checked={automation.enabled}
          onChange={(enabled) =>
            void api
              .updateAutomation(automation.id, { enabled })
              .catch(reportSendError)
          }
        />
      </span>
    </li>
  );
}

function Examples({ onPick }: { onPick: (draft: AutomationDraft) => void }) {
  return (
    <section aria-labelledby="schedule-examples">
      <h2 id="schedule-examples" className="m-0 type-label text-fg-2">
        Start from an example
      </h2>
      <ul className="m-0 mt-2 list-none p-0">
        {AUTOMATION_EXAMPLES.map((example) => (
          <li key={example.name} className="border-b border-border-1">
            <button
              type="button"
              className="w-full cursor-pointer rounded-md border-0 bg-transparent px-2 py-2.5 text-left hover:bg-hover"
              onClick={() => onPick(example)}
            >
              <span className="block text-sm font-medium text-fg-1">
                {example.name}
              </span>
              <span className="block text-xs text-fg-3">
                {describeSchedule(example.schedule)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ScheduledList({
  state,
  onEdit,
}: {
  state: AppState;
  onEdit: (automation: Automation) => void;
}) {
  return (
    <div>
      <div
        className={`${COLUMNS} border-b border-border-1 py-2 text-xs text-fg-3`}
      >
        <span>Mission</span>
        <span>Next run</span>
        <span className="max-lg:hidden">Last run</span>
      </div>
      <ul className="m-0 list-none p-0">
        {state.automations.map((automation) => (
          <ScheduledRow
            key={automation.id}
            state={state}
            automation={automation}
            onEdit={() => onEdit(automation)}
          />
        ))}
      </ul>
    </div>
  );
}

export function ScheduledPage({ state }: { state: AppState }) {
  const [edited, setEdited] = useState<EditedSchedule | null>(null);
  const recentRepoIds = pickerRepos(state)
    .slice(0, 1)
    .map(({ repo }) => repo.id);
  const startNew = (draft: AutomationDraft) =>
    setEdited({
      automationId: null,
      draft: { ...draft, repoIds: recentRepoIds },
    });
  return (
    <Page
      title="Scheduled"
      actions={
        <Button
          size="sm"
          variant="primary"
          icon="plus"
          className={NO_DRAG}
          onClick={() => startNew(NEW_SCHEDULE)}
        >
          New scheduled mission
        </Button>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
        <p className="m-0 text-sm text-fg-2">
          Missions that start by themselves while Korev is open. They work alone
          and open a draft pull request. You decide what to merge.
        </p>
        {state.automations.length ? (
          <ScheduledList
            state={state}
            onEdit={(automation) =>
              setEdited({ automationId: automation.id, draft: automation })
            }
          />
        ) : (
          <Examples onPick={startNew} />
        )}
      </div>
      {edited ? (
        <ScheduleDialog
          state={state}
          edited={edited}
          onClose={() => setEdited(null)}
        />
      ) : null}
    </Page>
  );
}
