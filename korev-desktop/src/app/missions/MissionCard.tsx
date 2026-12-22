import {
  Badge,
  Button,
  cn,
  DiffStat,
  Icon,
  type BadgeTone,
} from '../../design-system';
import { timeAgo } from '../../shared/format';
import { finishedTasks, needLabel } from '../../shared/mission-labels';
import {
  finishedAt,
  type Mission,
  type MissionStatus,
  type MissionTask,
} from '../../shared/missions';
import { primaryPr, type AppState, type ChatItem } from '../../shared/model';
import { activeSessionId } from '../actions';
import { currentActivity, lastLine } from '../BoardByTask';
import { useTranscript } from '../hooks';
import { MissionProgress } from './MissionProgress';
import { MissionRepos } from './MissionRepos';
import { openMission, openMissionPage } from './navigation';
import { MissionActions } from './review/MissionActions';

interface MissionCardProps {
  state: AppState;
  mission: Mission;
}

const BADGES: Partial<
  Record<MissionStatus, { label: string; tone?: BadgeTone }>
> = {
  answered: { label: 'New answer', tone: 'accent' },
  'in-review': { label: 'In review' },
  waiting: { label: 'Waiting to start' },
  merged: { label: 'Merged', tone: 'success' },
  archived: { label: 'Archived' },
};

const PROBLEMS = ['failed', 'stuck'];

function missionBadge({ kind, status, needs }: Mission) {
  if (needs.length)
    return {
      label: needLabel(needs[0]),
      tone: PROBLEMS.includes(needs[0].kind)
        ? ('danger' as const)
        : ('warning' as const),
    };
  if (status === 'idle')
    return { label: kind === 'question' ? 'Answered' : 'Nothing is running' };
  return BADGES[status];
}

function pendingRequest(items: ChatItem[] | null): string | null {
  const request = items?.find(
    (item) => item.kind === 'permission' && item.status === 'pending',
  );
  if (request?.kind !== 'permission') return null;
  return request.questions?.[0]?.question || request.summary || request.tool;
}

function peekSessionId(
  { runningSessions }: AppState,
  { needs, workspaces, ask }: Mission,
) {
  const [need] = needs;
  if (need?.sessionId) return need.sessionId;
  const open = workspaces.filter(({ archivedAt }) => !archivedAt);
  const workspace =
    open.find(({ id }) => id === need?.workspaceId) ?? open[0] ?? workspaces[0];
  if (!workspace) return ask?.session.id;
  const running = open
    .flatMap(({ sessions }) => sessions)
    .find(({ id }) => runningSessions.includes(id));
  return !need && running ? running.id : activeSessionId(workspace);
}

function Peek({ text }: { text: string | null }) {
  if (!text) return null;
  return <p className="m-0 line-clamp-2 text-sm text-fg-2">{text}</p>;
}

function ChatPeek({
  mission,
  sessionId,
  running,
}: {
  mission: Mission;
  sessionId: string;
  running: boolean;
}) {
  const items = useTranscript(sessionId);
  if (mission.status === 'needs-you')
    return (
      <Peek
        text={pendingRequest(items) || lastLine(items) || mission.needs[0].text}
      />
    );
  return <Peek text={(running && currentActivity(items)) || lastLine(items)} />;
}

const SPOKEN_NEEDS = ['answer', 'finished'];

function MissionPeek({ state, mission }: MissionCardProps) {
  const [need] = mission.needs;
  if (need && !SPOKEN_NEEDS.includes(need.kind))
    return <Peek text={need.text} />;
  if (mission.status === 'working' && mission.tasks.length)
    return <TaskRows tasks={mission.tasks} />;
  const sessionId = peekSessionId(state, mission);
  if (!sessionId) return null;
  return (
    <ChatPeek
      key={sessionId}
      mission={mission}
      sessionId={sessionId}
      running={state.runningSessions.includes(sessionId)}
    />
  );
}

const TASK_LINES: Record<MissionTask['status'], string> = {
  'needs-you': 'Needs you',
  working: 'Working',
  'ready-to-merge': 'Ready to merge',
  'in-review': 'In review',
  waiting: 'Waiting',
  idle: '',
  merged: 'Merged',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
};

function TaskRows({ tasks }: { tasks: MissionTask[] }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0 text-xs">
      {tasks.map((task) => (
        <li key={task.id} className="flex gap-2">
          <span className="min-w-0 flex-1 truncate text-fg-2">
            {task.title}
          </span>
          <span className="flex-none text-fg-3">{TASK_LINES[task.status]}</span>
        </li>
      ))}
    </ul>
  );
}

function Facts({ state, mission }: MissionCardProps) {
  const { tasks, workspaces, status, startedAt } = mission;
  const [only] = workspaces;
  const runtime = only && state.runtime[only.id];
  const pr =
    workspaces.length === 1 && runtime ? primaryPr(only, runtime) : null;
  const stats = status === 'working' && !tasks.length ? runtime?.stats : null;
  const at = finishedAt(state, mission) ?? startedAt;
  return (
    <>
      {pr ? <span>#{pr.number}</span> : null}
      {stats ? (
        <DiffStat
          additions={stats.additions}
          deletions={stats.deletions}
          showBar={false}
        />
      ) : null}
      {tasks.length ? (
        <span>
          {finishedTasks(mission).length} of {tasks.length} done
        </span>
      ) : null}
      {at ? <span className="truncate">{timeAgo(at)}</span> : null}
    </>
  );
}

function MissionKindIcon({ mission }: { mission: Mission }) {
  if (mission.kind === 'question')
    return <Icon name="message-square" size={13} className="text-fg-3" />;
  if (!mission.tasks.length) return null;
  return <Icon name="network" size={13} className="text-fg-3" />;
}

export function MissionCard({ state, mission }: MissionCardProps) {
  const badge = missionBadge(mission);
  const isReady = mission.status === 'ready-to-merge';
  return (
    <article
      className={cn(
        'relative flex flex-none flex-col gap-2 rounded-lg border bg-surface px-3.5 py-3 hover:bg-raised',
        mission.status === 'needs-you'
          ? 'border-warning/50'
          : 'border-transparent',
      )}
    >
      <div className="flex items-center gap-2">
        <MissionKindIcon mission={mission} />
        <button
          type="button"
          className="min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-sm font-semibold text-fg-1 after:absolute after:inset-0 after:rounded-lg focus-visible:shadow-none focus-visible:after:shadow-focus"
          onClick={() => openMission(mission.id)}
        >
          {mission.title}
        </button>
        <MissionRepos mission={mission} repos={state.repos} />
      </div>
      <MissionPeek state={state} mission={mission} />
      <MissionProgress tasks={mission.tasks} />
      <div className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-fg-3">
        {badge ? <Badge tone={badge.tone}>{badge.label}</Badge> : null}
        <Facts state={state} mission={mission} />
        <div className="relative z-1 ml-auto flex items-center gap-1.5">
          {isReady ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                openMissionPage({ kind: 'review', id: mission.id })
              }
            >
              Review
            </Button>
          ) : null}
          <MissionActions state={state} mission={mission} />
        </div>
      </div>
    </article>
  );
}
