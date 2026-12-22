import { useState } from 'react';
import {
  Badge,
  Button,
  cn,
  IconButton,
  type BadgeTone,
} from '../../design-system';
import { askRepoNames, timeAgo } from '../../shared/format';
import { costText, missionCost } from '../../shared/mission-cost';
import { MISSION_GROUPS } from '../../shared/mission-labels';
import {
  agentsWork,
  isQuestion,
  type Mission,
  type MissionStatus,
} from '../../shared/missions';
import type { AppState, AskChat, Workspace } from '../../shared/model';
import { explainerOfReview } from '../../shared/workspaces';
import {
  archiveQuestion,
  pauseMission,
  reopenMission,
  restoreAsk,
  resumeMission,
  startFromAsk,
} from '../actions';
import { api } from '../bridge';
import { ChatView } from '../chat/ChatView';
import { ShareChatButton } from '../chat/exportConversation';
import { NO_DRAG } from '../layout';
import type { MissionRoute } from '../ui-store';
import { ChatAndWork } from './ChatAndWork';
import { FolderMenu } from './FolderMenu';
import { MissionChat } from './MissionChat';
import { MissionMenu } from './MissionMenu';
import { MissionWork } from './MissionWork';
import { openMissionPage, openWork, showWork } from './navigation';
import { Page } from './Page';
import { PlanEditor } from './PlanEditor';
import { MissionActions } from './review/MissionActions';
import {
  hasOpenPlan,
  hideWorkOnScreen,
  shownWorkspaces,
  showsTasks,
  useOpensWork,
  useWorkBesideChat,
} from './shown-workspace';
import { SourcesPane } from './SourcesPane';
import { TaskList } from './TaskList';

export interface MissionPageProps {
  state: AppState;
  mission: Mission;
  route: Extract<MissionRoute, { kind: 'mission' }>;
}

const STATUS_TONES: Partial<Record<MissionStatus, BadgeTone>> = {
  'needs-you': 'warning',
  'ready-to-merge': 'success',
  merged: 'success',
};

const IN_HISTORY = 'In history';

function statusLabel(status: MissionStatus): string {
  return (
    MISSION_GROUPS.find((group) => group.status === status)?.label ?? IN_HISTORY
  );
}

function MissionFacts({
  state,
  mission,
}: {
  state: AppState;
  mission: Mission;
}) {
  const repos = state.repos.filter((repo) => mission.repoIds.includes(repo.id));
  const facts = [
    ...repos.map((repo) => repo.name),
    mission.workspaces[0]?.teamCopy?.name,
    mission.startedAt && timeAgo(mission.startedAt),
    costText(missionCost(mission.workspaces)),
  ].filter(Boolean);
  return (
    <>
      <Badge tone={STATUS_TONES[mission.status]}>
        {statusLabel(mission.status)}
      </Badge>
      {mission.worksAlone ? <Badge outline>Works alone</Badge> : null}
      <span className="min-w-0 truncate text-xs text-fg-3">
        {facts.join(' · ')}
      </span>
    </>
  );
}

function WorkToggle({
  state,
  opensWork = true,
  what = 'work',
}: {
  state: AppState;
  opensWork?: boolean;
  what?: string;
}) {
  const shown = useWorkBesideChat(opensWork);
  return (
    <IconButton
      icon={shown ? 'panel-right-close' : 'panel-right-open'}
      label={shown ? `Hide the ${what}` : `Show the ${what}`}
      size="sm"
      className={cn(NO_DRAG, 'hidden @4xl:inline-flex')}
      onClick={shown ? () => hideWorkOnScreen(state) : showWork}
    />
  );
}

function PauseButton({
  state,
  mission,
}: {
  state: AppState;
  mission: Mission;
}) {
  if (mission.status === 'archived') return null;
  if (mission.pause ? mission.pause.by !== 'you' : !agentsWork(state, mission))
    return null;
  const [icon, label, onClick] = mission.pause
    ? (['play', 'Resume', resumeMission] as const)
    : (['pause', 'Pause', pauseMission] as const);
  return (
    <Button
      size="sm"
      variant="ghost"
      icon={icon}
      className={NO_DRAG}
      onClick={() => void onClick(mission.id)}
    >
      {label}
    </Button>
  );
}

function InHistory({ what, onReopen }: { what: string; onReopen: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-lg bg-raised px-3.5 py-3 text-sm text-fg-2">
      <span className="flex-1">This {what} is in history.</span>
      <Button size="sm" onClick={onReopen}>
        Reopen
      </Button>
    </div>
  );
}

function leadPlaceholder(mission: Mission): string {
  return mission.tasks.length ? 'Message the lead' : 'Message the agent';
}

export function MissionPage(props: MissionPageProps) {
  const { lead, focused } = shownWorkspaces(props.mission, props.route);
  if (!lead) return <WaitingMission {...props} />;
  return <StartedMission {...props} lead={lead} focused={focused} />;
}

function Work({
  state,
  mission,
  lead,
  focused,
}: {
  state: AppState;
  mission: Mission;
  lead: Workspace;
  focused: Workspace | null;
}) {
  if (!focused && hasOpenPlan(lead))
    return (
      <PlanEditor
        state={state}
        mission={mission}
        workspace={lead}
        actions={
          <Button size="sm" variant="ghost" onClick={() => openWork(lead.id)}>
            Work of the lead
          </Button>
        }
      />
    );
  if (showsTasks(mission, focused))
    return <TaskList state={state} mission={mission} lead={lead} />;
  const workspace = focused ?? lead;
  return (
    <MissionWork
      key={workspace.id}
      state={state}
      mission={mission}
      workspace={workspace}
      isWorker={workspace !== lead}
    />
  );
}

function StartedMission({
  state,
  mission,
  route,
  lead,
  focused,
}: MissionPageProps & { lead: Workspace; focused: Workspace | null }) {
  const archived = mission.status === 'archived';
  const opensWork = useOpensWork(state, mission, lead, focused);
  return (
    <Page
      title={mission.title}
      beside={<MissionFacts state={state} mission={mission} />}
      actions={
        <>
          <PauseButton state={state} mission={mission} />
          <MissionActions state={state} mission={mission} />
          {archived ? null : <WorkToggle state={state} opensWork={opensWork} />}
          <FolderMenu state={state} mission={mission} />
          <MissionMenu
            state={state}
            mission={mission}
            route={route}
            lead={lead}
          />
        </>
      }
    >
      <ChatAndWork
        chat={
          <MissionChat
            state={state}
            workspace={archived ? (focused ?? lead) : lead}
            placeholder={leadPlaceholder(mission)}
            answersByKey={!archived && focused === null}
            closed={
              archived ? (
                <InHistory
                  what="mission"
                  onReopen={() => void reopenMission(mission)}
                />
              ) : undefined
            }
          />
        }
        work={
          archived ? null : (
            <Work
              state={state}
              mission={mission}
              lead={lead}
              focused={focused}
            />
          )
        }
        opensWork={opensWork}
        workFirst={focused !== null || hasOpenPlan(lead)}
      />
    </Page>
  );
}

function WaitingMission({ state, mission }: MissionPageProps) {
  const queued = state.unattendedQueue.find((task) => task.id === mission.id);
  return (
    <Page
      title={mission.title}
      beside={<MissionFacts state={state} mission={mission} />}
      actions={<FolderMenu state={state} mission={mission} />}
    >
      <div className="flex max-w-[720px] flex-col items-start gap-3 p-6">
        <p className="m-0 text-sm whitespace-pre-wrap text-fg-1 select-text">
          {queued?.prompt}
        </p>
        <p className="m-0 text-sm text-fg-3">
          {mission.needs[0]?.text ??
            'It starts when another mission that works alone stops.'}
        </p>
        <Button
          size="sm"
          onClick={async () => {
            await api.removeQueuedTask(mission.id);
            openMissionPage({ kind: 'home' });
          }}
        >
          Remove
        </Button>
      </div>
    </Page>
  );
}

function StartBuildingButton({
  state,
  ask,
}: {
  state: AppState;
  ask: AskChat;
}) {
  const [starting, setStarting] = useState(false);
  const running = state.runningSessions.includes(ask.session.id);
  return (
    <Button
      size="sm"
      variant="primary"
      className={NO_DRAG}
      disabled={running}
      loading={starting}
      title="Continue this conversation in a new mission"
      onClick={async () => {
        setStarting(true);
        await startFromAsk(ask).finally(() => setStarting(false));
      }}
    >
      Start building from this
    </Button>
  );
}

export function QuestionPage({
  state,
  ask,
}: {
  state: AppState;
  ask: AskChat;
}) {
  const aboutCode = ask.repoIds.length > 0;
  const showsFiles = aboutCode && !ask.reviewOf;
  return (
    <Page
      title={ask.session.title}
      beside={
        <>
          <Badge>Read-only</Badge>
          <span className="min-w-0 truncate text-xs text-fg-3">
            {askRepoNames(state, ask)} · {timeAgo(ask.createdAt)}
          </span>
        </>
      }
      actions={
        <>
          {aboutCode && !ask.archivedAt ? (
            <StartBuildingButton state={state} ask={ask} />
          ) : null}
          {showsFiles ? <WorkToggle state={state} what="files" /> : null}
          {isQuestion(ask) ? (
            <FolderMenu
              state={state}
              mission={{ id: ask.id, folderId: ask.folderId ?? null }}
            />
          ) : null}
          <ShareChatButton
            session={ask.session}
            context={{ repo: askRepoNames(state, ask), branch: null }}
            className={NO_DRAG}
          />
          {ask.archivedAt ? null : (
            <IconButton
              icon="archive"
              label="Archive"
              size="sm"
              className={NO_DRAG}
              onClick={() => void archiveQuestion(ask)}
            />
          )}
        </>
      }
    >
      <ChatAndWork
        chat={
          <ChatView
            key={ask.session.id}
            state={state}
            workspace={null}
            repoId={ask.repoIds[0] ?? null}
            session={ask.session}
            placeholder="Ask a follow-up"
            linkedExplainer={explainerOfReview(state, ask)}
            closed={
              ask.archivedAt ? (
                <InHistory
                  what="question"
                  onReopen={() => void restoreAsk(ask)}
                />
              ) : undefined
            }
          />
        }
        work={showsFiles ? <SourcesPane state={state} ask={ask} /> : null}
        workLabel="Files"
      />
    </Page>
  );
}

export function MissionGone() {
  return (
    <Page title="Mission">
      <p className="m-0 p-5 text-sm text-fg-3">This mission is gone.</p>
    </Page>
  );
}
