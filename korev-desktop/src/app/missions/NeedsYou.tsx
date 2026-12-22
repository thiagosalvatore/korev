import { Fragment, type ReactNode } from 'react';
import { Button } from '../../design-system';
import { missionLine } from '../../shared/mission-labels';
import {
  builderChat,
  type Mission,
  type MissionNeed,
} from '../../shared/missions';
import {
  answerQuestions,
  type AppState,
  type ChatSession,
  type Workspace,
} from '../../shared/model';
import { workspaceLabel } from '../../shared/workspaces';
import { activeSessionId } from '../actions';
import { answerInShort } from '../BoardByTask';
import { api } from '../bridge';
import { PermissionCard, PlanReview } from '../chat/PermissionCard';
import { QuestionPanel } from '../chat/QuestionPanel';
import { usePendingAnswer } from '../chat/usePendingAnswer';
import { useTranscript } from '../hooks';
import { RunDecisions } from '../RunsPage';
import { reportFailure } from '../ui/toast';
import { setUi } from '../ui-store';
import { MissionIcon } from './MissionIcon';
import { MissionRepos } from './MissionRepos';
import { openMission } from './navigation';
import { MissionActions } from './review/MissionActions';
import { CostLimitQuestion } from './teams/CostLimit';

interface HomeItemProps {
  state: AppState;
  mission: Mission;
}

function ChatAnswer({
  state,
  workspace,
  session,
  text,
}: {
  state: AppState;
  workspace: Workspace | null;
  session: ChatSession;
  text: string;
}) {
  const items = useTranscript(session.id);
  const pending = usePendingAnswer(state, workspace, session, items);
  const { question, picks, textPlan, handoff } = pending;
  const openHandoff =
    workspace && handoff
      ? () => {
          handoff();
          openMission(workspace.id);
        }
      : undefined;
  if (question?.questions) {
    const { id, questions } = question;
    return (
      <QuestionPanel
        questions={questions}
        picks={picks}
        onPick={(asked, labels) => pending.pick(id, asked, labels)}
        onRespond={(response) => pending.respond(id, response)}
        onAnswer={() => {
          const answer = answerQuestions(questions, picks);
          if (answer) pending.respond(id, answer);
        }}
      />
    );
  }
  if (textPlan)
    return (
      <PlanReview
        key={textPlan.id}
        plan={textPlan.plan}
        showPlan
        awayFromChat
        laneRepos={pending.laneRepos}
        onApprove={pending.approvePlan}
        onHandoff={openHandoff}
      />
    );
  const requests = (items ?? []).filter(
    (item) => item.kind === 'permission' && item.status === 'pending',
  );
  if (!requests.length) return <NeedText text={answerInShort(items) ?? text} />;
  return requests.map((item) =>
    item.kind === 'permission' ? (
      <PermissionCard
        key={item.id}
        item={item}
        awayFromChat
        laneRepos={pending.laneRepos}
        onRespond={(response) => pending.respond(item.id, response)}
        onHandoff={openHandoff}
      />
    ) : null,
  );
}

function NeedText({ text }: { text: string }) {
  return <p className="m-0 line-clamp-3 text-sm text-fg-2">{text}</p>;
}

function OneAction({
  text,
  label,
  onClick,
}: {
  text: string;
  label: string;
  onClick(): void;
}) {
  return (
    <div className="flex items-center gap-2">
      <NeedText text={text} />
      <Button size="sm" onClick={onClick}>
        {label}
      </Button>
    </div>
  );
}

function sessionToShow(
  mission: Mission,
  need: MissionNeed,
  workspace: Workspace | null,
): ChatSession | undefined {
  if (!workspace) return mission.ask?.session;
  const id = need.sessionId ?? activeSessionId(workspace);
  return workspace.sessions.find((session) => session.id === id);
}

function NeedAnswer({
  state,
  mission,
  need,
}: HomeItemProps & { need: MissionNeed }) {
  const { runId, taskId } = need;
  if (need.kind === 'cost-limit' && mission.pause)
    return (
      <CostLimitQuestion
        pause={mission.pause}
        workspaces={mission.workspaces}
      />
    );
  if (need.kind === 'approval')
    return (
      <OneAction
        text={need.text}
        label="Review commands"
        onClick={() => setUi({ approvalsLater: [] })}
      />
    );
  if (runId && taskId)
    return (
      <OneAction
        text={need.text}
        label="Resume"
        onClick={() => void api.resumeTask(runId, taskId).then(reportFailure)}
      />
    );
  const run = mission.runs.find(({ id }) => id === runId);
  if (run) return <RunDecisions run={run} />;
  const workspace =
    mission.workspaces.find(({ id }) => id === need.workspaceId) ?? null;
  const session = sessionToShow(mission, need, workspace);
  const answers = need.kind === 'answer' || need.kind === 'finished';
  if (!answers || !session) return <NeedText text={need.text} />;
  return (
    <ChatAnswer
      state={state}
      workspace={workspace}
      session={session}
      text={need.text}
    />
  );
}

function needKey({ kind, runId, taskId, workspaceId }: MissionNeed): string {
  if (runId && !taskId) return runId;
  return [kind, runId, taskId, workspaceId].join(':');
}

function MissionItem({
  state,
  mission,
  line,
  children,
}: HomeItemProps & { line?: string; children?: ReactNode }) {
  return (
    <article className="flex gap-3 border-b border-border-1 py-3.5 last:border-b-0">
      <MissionIcon mission={mission} />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
        <div className="flex w-full items-center gap-2">
          <button
            type="button"
            className="min-w-0 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-sm font-medium text-fg-1 hover:underline"
            onClick={() => openMission(mission.id)}
          >
            {mission.title}
          </button>
          <MissionRepos mission={mission} repos={state.repos} />
        </div>
        {line ? <NeedText text={line} /> : null}
        {children}
      </div>
    </article>
  );
}

export function NeedsYouItem({ state, mission }: HomeItemProps) {
  const needs = new Map(mission.needs.map((need) => [needKey(need), need]));
  const inSeveral = mission.workspaces.length > 1;
  const nameOf = (need: MissionNeed) =>
    mission.workspaces.find(({ id }) => id === need.workspaceId);
  const finished = mission.needs.filter(({ kind }) => kind === 'finished');
  const canShip = mission.needs.every(
    ({ kind }) => kind === 'finished' || kind === 'pull-request',
  );
  return (
    <MissionItem state={state} mission={mission}>
      {[...needs].map(([key, need]) => {
        const workspace = need.runId ? undefined : nameOf(need);
        return (
          <Fragment key={key}>
            {inSeveral && workspace ? (
              <span className="text-xs text-fg-3">
                {workspaceLabel(workspace)}
              </span>
            ) : null}
            <div className="flex w-full max-w-[820px] flex-col gap-2">
              <NeedAnswer state={state} mission={mission} need={need} />
            </div>
          </Fragment>
        );
      })}
      <div className="flex items-center gap-1.5 empty:hidden">
        {canShip ? <MissionActions state={state} mission={mission} /> : null}
        {finished.length ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              void Promise.all(
                finished.map(
                  ({ workspaceId }) => workspaceId && api.markRead(workspaceId),
                ),
              )
            }
          >
            Mark as read
          </Button>
        ) : null}
      </div>
    </MissionItem>
  );
}

function LastAnswer({ sessionId }: { sessionId: string }) {
  const answer = answerInShort(useTranscript(sessionId));
  return answer ? <NeedText text={answer} /> : null;
}

function unreadChat({ runtime }: AppState, lead: Workspace) {
  const { unread, lastTurn } = runtime[lead.id] ?? {};
  return unread ? builderChat(lead, lastTurn?.sessionId) : undefined;
}

export function ReadyItem({ state, mission }: HomeItemProps) {
  const sessionId = unreadChat(state, mission.workspaces[0]);
  return (
    <MissionItem state={state} mission={mission} line={missionLine(mission)}>
      {sessionId ? <LastAnswer sessionId={sessionId} /> : null}
      <MissionActions state={state} mission={mission} />
    </MissionItem>
  );
}
