import { useMemo } from 'react';
import { cn } from '../../design-system';
import { findMission, missions, type Mission } from '../../shared/missions';
import type { AppState } from '../../shared/model';
import { api } from '../bridge';
import { CommandPalette } from '../CommandPalette';
import { NowPlaying } from '../explainer/NowPlaying';
import { useFocusNowAndOnReturn } from '../hooks';
import { useUi } from '../ui-store';
import { AllMissionsPage } from './AllMissionsPage';
import { ArchiveMissionDialog } from './ArchiveMissionDialog';
import { HomePage } from './HomePage';
import { MissionGone, MissionPage, QuestionPage } from './MissionPage';
import { OpenRenameDialog } from './MissionMenu';
import { MissionSidebar } from './MissionSidebar';
import { missionPaletteItems } from './palette';
import { PullRequestsPage } from './PullRequestsPage';
import { OpenMergeDialog } from './review/MergeDialog';
import { PullRequestPage } from './review/PullRequestPage';
import { ReviewPage } from './review/ReviewPage';
import { ScheduledPage } from './ScheduledPage';
import { SettingsPage } from './SettingsPage';
import { workspaceOnScreen } from './shown-workspace';

function CurrentPage({ state, all }: { state: AppState; all: Mission[] }) {
  const page = useUi((ui) => ui.missionPage);
  switch (page.kind) {
    case 'home':
      return <HomePage state={state} missions={all} start={page} />;
    case 'mission': {
      const ask = state.askChats.find((entry) => entry.id === page.id);
      if (ask) return <QuestionPage key={ask.id} state={state} ask={ask} />;
      const mission = findMission(all, page.id);
      if (!mission) return <MissionGone />;
      return (
        <MissionPage
          key={mission.id}
          state={state}
          mission={mission}
          route={page}
        />
      );
    }
    case 'review': {
      const mission = findMission(all, page.id);
      if (!mission) return <MissionGone />;
      return (
        <ReviewPage
          key={`${mission.id}:${page.briefingAt}`}
          state={state}
          mission={mission}
        />
      );
    }
    case 'pull-request':
      return (
        <PullRequestPage
          key={`${page.repoId}:${page.number}`}
          state={state}
          repoId={page.repoId}
          number={page.number}
        />
      );
    case 'missions':
      return (
        <AllMissionsPage state={state} missions={all} layout={page.layout} />
      );
    case 'pull-requests':
      return <PullRequestsPage state={state} missions={all} />;
    case 'scheduled':
      return <ScheduledPage state={state} />;
    case 'settings':
      return <SettingsPage state={state} section={page.section} />;
  }
}

function openWorkspaceIds(mission: Mission | undefined, shownId: string) {
  const ids = (mission?.workspaces ?? [])
    .filter((workspace) => !workspace.archivedAt)
    .map((workspace) => workspace.id);
  return [
    ...ids.filter((id) => id === shownId),
    ...ids.filter((id) => id !== shownId),
  ];
}

function useFocusOnOpenMission(state: AppState, all: Mission[]) {
  const page = useUi((ui) => ui.missionPage);
  const shownId = page.kind === 'mission' ? page.id : '';
  const mission = findMission(all, shownId);
  const panesSayWhatIsSeen =
    page.kind === 'missions' && page.layout === 'side-by-side';
  const workspaceIds = openWorkspaceIds(mission, shownId).join(',');
  const askChatId =
    state.askChats.find((ask) => ask.id === shownId)?.id ?? null;
  useFocusNowAndOnReturn(() => {
    if (panesSayWhatIsSeen) return;
    void api.focusWorkspaces(workspaceIds ? workspaceIds.split(',') : []);
  }, [page, workspaceIds]);
  useFocusNowAndOnReturn(() => void api.focusAsk(askChatId), [page, askChatId]);
}

function useFilesWorkspaceId(state: AppState): string | null {
  const route = useUi((ui) => ui.missionPage);
  const picksFile = useUi((ui) => ui.palette === 'files');
  const workspace = picksFile ? workspaceOnScreen(state, route) : null;
  return workspace && !workspace.archivedAt ? workspace.id : null;
}

function usePaletteItems(state: AppState, all: Mission[]) {
  const isOpen = useUi((ui) => ui.palette === 'all');
  const route = useUi((ui) => ui.missionPage);
  return useMemo(
    () => (isOpen ? missionPaletteItems(state, all, route) : []),
    [isOpen, state, all, route],
  );
}

export function MissionsApp({ state }: { state: AppState }) {
  const sidebar = useUi(
    (ui) => ui.sidebar && ui.missionPage.kind !== 'settings',
  );
  const all = useMemo(() => missions(state), [state]);
  const open = useMemo(
    () => all.filter((mission) => mission.status !== 'archived'),
    [all],
  );
  const items = usePaletteItems(state, all);
  const filesWorkspaceId = useFilesWorkspaceId(state);
  useFocusOnOpenMission(state, all);
  return (
    <div className="flex h-screen overflow-hidden bg-frame text-fg-1">
      {sidebar ? (
        <MissionSidebar state={state} missions={open}>
          <NowPlaying state={state} placement="sidebar" />
        </MissionSidebar>
      ) : (
        <NowPlaying state={state} placement="floating" />
      )}
      <main
        className={cn(
          'my-2 mr-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg bg-app ring-1 ring-border-1',
          !sidebar && 'ml-2',
        )}
      >
        <CurrentPage state={state} all={all} />
      </main>
      <CommandPalette
        state={state}
        missionItems={items}
        filesWorkspaceId={filesWorkspaceId}
      />
      <OpenMergeDialog state={state} missions={open} />
      <ArchiveMissionDialog state={state} missions={open} />
      <OpenRenameDialog missions={all} />
    </div>
  );
}
