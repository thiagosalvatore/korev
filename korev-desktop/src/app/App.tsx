import { useEffect } from 'react';
import { cn, LoadingRing, Logo } from '../design-system';
import type { AppState } from '../shared/model';
import { activeWorkspaces } from '../shared/workspaces';
import { openNewWorkspace, selectWorkspace } from './actions';
import { applyAppearance } from './appearance';
import { AskPage } from './AskPage';
import { AutomationsPage } from './AutomationsPage';
import { QueuePage } from './QueuePage';
import { BoardView } from './BoardView';
import { api } from './bridge';
import { CommandApprovalDialog, CommandsWaiting } from './CommandApprovals';
import { CommandPalette } from './CommandPalette';
import { NowPlaying } from './explainer/NowPlaying';
import { PrPickerDialog } from './PrPickerDialog';
import { PullRequestsPage } from './PullRequestsPage';
import { paneCount, paneWorkspaceId } from './grid';
import { GridView } from './GridView';
import { HandsFree } from './HandsFree';
import { useAppState, useFocusNowAndOnReturn, useMediaQuery } from './hooks';
import { DRAG_REGION } from './layout';
import { MissionsApp } from './missions/MissionsApp';
import { NewWorkspacePage } from './NewWorkspacePage';
import { QuitDialog, QuitPending } from './QuitDialog';
import { ReleaseNotesDialog } from './ReleaseNotesDialog';
import { RunsPage } from './RunsPage';
import { SettingsPage } from './SettingsPage';
import { Sidebar } from './Sidebar';
import { Toaster } from './ui/toast';
import { useUi, type UiState } from './ui-store';
import { useCommands } from './useCommands';
import { Welcome } from './Welcome';
import { WorkspaceView } from './WorkspaceView';

const LIGHT_SCHEME_QUERY = '(prefers-color-scheme: light)';

function useTheme(state: AppState | null) {
  const systemLight = useMediaQuery(LIGHT_SCHEME_QUERY);
  const preference = state?.settings.theme ?? 'system';
  const light =
    preference === 'light' || (preference === 'system' && systemLight);
  const palette =
    (light ? state?.settings.lightTheme : state?.settings.darkTheme) ?? 'korev';
  const accent = state?.settings.accentColor ?? '';
  const newUi = useUi((ui) => ui.newUi);
  useEffect(() => {
    applyAppearance(document.documentElement, {
      light,
      palette,
      accent,
      newUi,
    });
  }, [light, palette, accent, newUi]);
}

function visibleWorkspaceIds(ui: UiState): string {
  if (ui.page.kind === 'workspace') return ui.workspaceId ?? '';
  if (ui.page.kind !== 'grid') return '';
  return ui.grid.panes
    .slice(0, paneCount(ui.grid.layout))
    .flatMap((pane) => paneWorkspaceId(pane) ?? [])
    .join(',');
}

function Shell({ state }: { state: AppState }) {
  const page = useUi((ui) => ui.page);
  const workspaceId = useUi((ui) => ui.workspaceId);
  const sidebar = useUi((ui) => ui.sidebar);
  const visibleIds = useUi(visibleWorkspaceIds);
  const workspace = state.workspaces.find((ws) => ws.id === workspaceId);
  const fallback = activeWorkspaces(state)[0];

  useEffect(() => {
    if (page.kind !== 'workspace' || workspace) return;
    if (fallback) selectWorkspace(fallback.id);
    else openNewWorkspace(null);
  }, [page.kind, workspace, fallback]);

  useEffect(() => {
    void api.focusWorkspaces(visibleIds ? visibleIds.split(',') : []);
  }, [visibleIds]);

  const askChatId = page.kind === 'ask' ? page.askChatId : null;
  useFocusNowAndOnReturn(() => void api.focusAsk(askChatId), [askChatId]);

  return (
    <div className="flex h-screen overflow-hidden bg-app text-fg-1">
      {sidebar ? (
        <Sidebar state={state} />
      ) : (
        <NowPlaying state={state} placement="floating" />
      )}
      {page.kind === 'settings' ? (
        <SettingsPage state={state} section={page.section} />
      ) : null}
      {page.kind === 'new-workspace' ? (
        <NewWorkspacePage
          key={`${page.repoId ?? 'any'}:${page.linkId ?? ''}:${page.unattended ?? ''}`}
          state={state}
          repoId={page.repoId}
          filled={page.linkId !== undefined}
          unattended={page.unattended}
        />
      ) : null}
      {page.kind === 'ask' ? (
        <AskPage
          key={
            page.askChatId ??
            `new:${page.repoIds.join(',')}:${page.prefill ?? ''}`
          }
          state={state}
          askChatId={page.askChatId}
          repoIds={page.repoIds}
        />
      ) : null}
      {page.kind === 'grid' ? <GridView state={state} /> : null}
      {page.kind === 'runs' ? <RunsPage state={state} /> : null}
      {page.kind === 'board' ? <BoardView state={state} /> : null}
      {page.kind === 'automations' ? <AutomationsPage state={state} /> : null}
      {page.kind === 'queue' ? <QueuePage state={state} /> : null}
      {page.kind === 'pull-requests' ? (
        <PullRequestsPage state={state} />
      ) : null}
      {page.kind === 'workspace' && workspace ? (
        <WorkspaceView key={workspace.id} state={state} workspace={workspace} />
      ) : null}
      <CommandPalette state={state} />
      <PrPickerDialog state={state} />
    </div>
  );
}

function Loading() {
  return (
    <div className="flex h-screen flex-col bg-app">
      <div className={cn('h-11 flex-none', DRAG_REGION)} />
      <div className="flex flex-1 flex-col items-center justify-center gap-6 pb-20">
        <Logo
          size={36}
          className="animate-breathe motion-reduce:animate-none"
        />
        <div
          role="status"
          aria-label="Loading"
          className="animate-appear text-fg-4"
        >
          <LoadingRing size={18} />
        </div>
      </div>
    </div>
  );
}

export function App() {
  const state = useAppState();
  const newUi = useUi((ui) => ui.newUi);
  useTheme(state);
  useCommands(state);
  if (!state) return <Loading />;
  const Main = newUi ? MissionsApp : Shell;
  return (
    <>
      {state.repos.length ? <Main state={state} /> : <Welcome state={state} />}
      <ReleaseNotesDialog state={state} />
      <HandsFree status={state.dictation} />
      <CommandApprovalDialog state={state} />
      <QuitDialog state={state} />
      <Toaster>
        <QuitPending state={state} />
        <CommandsWaiting state={state} />
      </Toaster>
    </>
  );
}
