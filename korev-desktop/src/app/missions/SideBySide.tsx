import { useState } from 'react';
import { Button, cn } from '../../design-system';
import { missionLine } from '../../shared/mission-labels';
import type { Mission } from '../../shared/missions';
import { hasWorktree, type AppState, type AskChat } from '../../shared/model';
import { explainerOfReview } from '../../shared/workspaces';
import { api } from '../bridge';
import { ChatView } from '../chat/ChatView';
import { useFocusNowAndOnReturn } from '../hooks';
import { getUi, setUi, useUi } from '../ui-store';
import { WorktreePending } from '../WorkspaceView';
import { MissionIcon } from './MissionIcon';
import { openMission } from './navigation';
import {
  chatInPane,
  missionsInPanes,
  missionsWithAChat,
  withPick,
} from './panes';

const PANES_IN_A_ROW = 2;
const REPLY = 'Reply';

function MissionChat({
  state,
  mission,
}: {
  state: AppState;
  mission: Mission;
}) {
  useUi(() => chatInPane(mission)?.session.id);
  const shown = chatInPane(mission);
  if (!shown) return null;
  const { workspace, session } = shown;
  const runtime = state.runtime[workspace.id];
  if (runtime && !hasWorktree(runtime))
    return (
      <WorktreePending state={state} workspace={workspace} runtime={runtime} />
    );
  return (
    <ChatView
      key={session.id}
      state={state}
      workspace={workspace}
      session={session}
      placeholder={REPLY}
      autoFocus={false}
    />
  );
}

function QuestionChat({ state, ask }: { state: AppState; ask: AskChat }) {
  useFocusNowAndOnReturn(() => {
    if (ask.unread && document.hasFocus()) void api.markRead(ask.id);
  }, [ask.id, ask.unread]);
  return (
    <ChatView
      key={ask.session.id}
      state={state}
      workspace={null}
      repoId={ask.repoIds[0] ?? null}
      session={ask.session}
      placeholder={REPLY}
      autoFocus={false}
      linkedExplainer={explainerOfReview(state, ask)}
    />
  );
}

function Pane({
  state,
  mission,
  choices,
  wide,
  onPick,
}: {
  state: AppState;
  mission: Mission;
  choices: Mission[];
  wide: boolean;
  onPick(id: string): void;
}) {
  return (
    <section
      aria-label={mission.title}
      className={cn(
        'flex min-h-0 min-w-0 flex-col bg-app [container-type:size]',
        wide && 'col-span-2',
      )}
    >
      <div className="flex h-9 flex-none items-center gap-2 border-b border-border-1 pr-1.5 pl-3">
        <MissionIcon mission={mission} />
        <select
          aria-label="Mission in this pane"
          className="min-w-0 flex-1 cursor-pointer truncate rounded-sm border-0 bg-transparent text-sm font-medium text-fg-1"
          value={mission.id}
          onChange={(event) => onPick(event.target.value)}
        >
          {choices.map(({ id, title }) => (
            <option key={id} value={id}>
              {title}
            </option>
          ))}
        </select>
        <span className="max-w-2/5 truncate text-xs text-fg-3">
          {missionLine(mission)}
        </span>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => openMission(mission.id)}
        >
          Open
        </Button>
      </div>
      {mission.ask ? (
        <QuestionChat state={state} ask={mission.ask} />
      ) : (
        <MissionChat state={state} mission={mission} />
      )}
    </section>
  );
}

export function SideBySide({
  state,
  missions,
}: {
  state: AppState;
  missions: Mission[];
}) {
  const [slots, setSlots] = useState<(string | null)[]>(
    () => getUi().sideBySide,
  );
  const shown = missionsInPanes(missions, slots);
  const choices = missionsWithAChat(missions);
  const ids = shown.map(({ id }) => id);
  if (ids.join() !== slots.join()) setSlots(ids);
  const workspaceIds = useUi(() =>
    shown.flatMap((mission) => chatInPane(mission)?.workspace.id ?? []).join(),
  );
  useFocusNowAndOnReturn(() => {
    if (document.hasFocus())
      void api.focusWorkspaces(workspaceIds ? workspaceIds.split(',') : []);
  }, [workspaceIds]);
  const pick = (index: number, id: string) => {
    const next = withPick(ids, index, id);
    setSlots(next);
    setUi(({ sideBySide }) => ({
      sideBySide: next.map((shownId) =>
        shownId === id || sideBySide.includes(shownId) ? shownId : null,
      ),
    }));
  };
  if (!shown.length)
    return (
      <p className="m-0 p-5 text-sm text-fg-2">
        There is no open mission to show.
      </p>
    );
  return (
    <div
      className={cn(
        'grid min-h-0 flex-1 auto-rows-[minmax(340px,1fr)] gap-px overflow-y-auto bg-border-1',
        shown.length > 1 && 'grid-cols-2',
      )}
    >
      {shown.map((mission, index) => (
        <Pane
          key={mission.id}
          state={state}
          mission={mission}
          choices={choices}
          wide={
            index === shown.length - 1 &&
            index > 0 &&
            index % PANES_IN_A_ROW === 0
          }
          onPick={(id) => pick(index, id)}
        />
      ))}
    </div>
  );
}
