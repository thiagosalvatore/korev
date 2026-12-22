import { useState } from 'react';
import { Button, Dialog, IconButton, Input } from '../../design-system';
import { findMission, type Mission } from '../../shared/missions';
import {
  keepsPrReady,
  type AppState,
  type Workspace,
} from '../../shared/model';
import {
  activeSessionId,
  newChatInMission,
  openIn,
  openSettings,
  reopenMission,
  requestArchiveMission,
} from '../actions';
import { api } from '../bridge';
import { shareConversation } from '../chat/exportConversation';
import { NO_DRAG } from '../layout';
import { useWorkspaceConfig } from '../TerminalPanel';
import { Menu, type MenuItem } from '../ui/Menu';
import { toast } from '../ui/toast';
import { setUi, useUi, type MissionRoute } from '../ui-store';
import { workspaceOnScreen } from './shown-workspace';

const MENU_WIDTH = 250;

function openItems(state: AppState, shown: Workspace): MenuItem[] {
  if (shown.archivedAt) return [];
  const editor =
    state.editors.find((entry) => entry.id === state.settings.editor) ??
    state.editors[0];
  if (!editor) return [];
  return [
    {
      id: 'open-in',
      label: `Open in ${editor.label}`,
      icon: 'code',
      hint: '⌘O',
      onSelect: () => void openIn(shown, editor.id),
    },
  ];
}

function copyBranchItem(shown: Workspace): MenuItem {
  return {
    id: 'copy-branch',
    label: 'Copy branch name',
    icon: 'git-branch',
    onSelect: () => {
      void navigator.clipboard.writeText(shown.branch);
      toast(`Copied ${shown.branch}`);
    },
  };
}

function shareItem(state: AppState, shown: Workspace): MenuItem {
  const repo = state.repos.find((entry) => entry.id === shown.repoId);
  return {
    id: 'share-chat',
    label: 'Share chat',
    icon: 'share',
    onSelect: () => {
      const session = shown.sessions.find(
        (entry) => entry.id === activeSessionId(shown),
      )!;
      void shareConversation(session, {
        repo: repo?.name ?? '',
        branch: shown.branch,
      });
    },
  };
}

function renameItem(mission: Mission): MenuItem {
  return {
    id: 'rename',
    label: 'Rename',
    icon: 'pencil',
    onSelect: () => setUi({ renamingMission: mission.id }),
  };
}

function archiveItem(mission: Mission): MenuItem {
  return {
    id: 'archive',
    label: 'Archive',
    icon: 'archive',
    onSelect: () => requestArchiveMission(mission),
  };
}

function toggleItem(
  item: Pick<MenuItem, 'id' | 'label' | 'icon'>,
  on: boolean,
  toggle: (on: boolean) => Promise<unknown>,
): MenuItem {
  return {
    ...item,
    checked: on,
    keepOpen: true,
    onSelect: () => void toggle(!on),
  };
}

function switchItems(
  state: AppState,
  open: Workspace[],
  archivesOnMerge: boolean,
): MenuItem[] {
  const withPr = open.filter((workspace) =>
    state.runtime[workspace.id]?.prs.some((pr) => pr.state === 'OPEN'),
  );
  const alone = open.filter((workspace) => workspace.unattended);
  return [
    ...(archivesOnMerge
      ? [
          toggleItem(
            {
              id: 'keep-after-merge',
              label: 'Keep after merge',
              icon: 'pin',
            },
            open.every((workspace) => workspace.keepAfterMerge),
            (keep) =>
              Promise.all(
                open.map(({ id }) => api.setKeepAfterMerge(id, keep)),
              ),
          ),
        ]
      : []),
    ...(withPr.length
      ? [
          toggleItem(
            {
              id: 'keep-pr-ready',
              label:
                withPr.length > 1
                  ? 'Keep pull requests ready'
                  : 'Keep this pull request ready',
              icon: 'shield-check',
            },
            withPr.every((workspace) =>
              keepsPrReady(workspace, state.settings),
            ),
            (keep) =>
              Promise.all(withPr.map(({ id }) => api.setKeepPrReady(id, keep))),
          ),
        ]
      : []),
    ...(alone.length
      ? [
          {
            id: 'ask-me',
            label: 'Ask me questions again',
            icon: 'eye' as const,
            onSelect: () =>
              void Promise.all(
                alone.map(({ id }) => api.setUnattended(id, false)),
              ),
          },
        ]
      : []),
  ];
}

function RenameDialog({
  mission,
  onClose,
}: {
  mission: Mission;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(mission.title);
  return (
    <Dialog open onClose={onClose} title="Rename mission">
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!title.trim()) return;
          void api.renameWorkspace(mission.workspaces[0].id, title.trim());
          onClose();
        }}
      >
        <Input
          autoFocus
          aria-label="Mission name"
          value={title}
          className="flex-1"
          onChange={(event) => setTitle(event.target.value)}
        />
        <Button type="submit" variant="primary" disabled={!title.trim()}>
          Rename
        </Button>
      </form>
    </Dialog>
  );
}

const closeRenameDialog = () => setUi({ renamingMission: null });

export function OpenRenameDialog({ missions }: { missions: Mission[] }) {
  const missionId = useUi((ui) => ui.renamingMission);
  const mission = missionId ? findMission(missions, missionId) : undefined;
  if (!mission) return null;
  return <RenameDialog mission={mission} onClose={closeRenameDialog} />;
}

export function MissionMenu({
  state,
  mission,
  route,
  lead,
}: {
  state: AppState;
  mission: Mission;
  route: MissionRoute;
  lead: Workspace;
}) {
  const [shownId, setShownId] = useState(lead.id);
  const shown =
    mission.workspaces.find((workspace) => workspace.id === shownId) ?? lead;
  const config = useWorkspaceConfig(shown);
  const open = mission.workspaces.filter((workspace) => !workspace.archivedAt);
  const stillArchived = mission.workspaces.some(
    (workspace) => workspace.archivedAt && workspace.archivedWithMission,
  );
  const items: MenuItem[] = [
    ...openItems(state, shown),
    copyBranchItem(shown),
    shareItem(state, shown),
    {
      id: 'phone',
      label: 'Continue on your phone',
      icon: 'smartphone',
      onSelect: () => openSettings('remote'),
    },
    renameItem(mission),
    ...switchItems(state, open, Boolean(config?.archiveOnMerge)),
    ...(shown.archivedAt
      ? []
      : [
          {
            id: 'new-chat',
            label: 'New chat in this mission',
            icon: 'message-square-plus' as const,
            hint: '⌘T',
            onSelect: () => void newChatInMission(state, shown),
          },
        ]),
    ...(open.length && stillArchived
      ? [
          {
            id: 'reopen-rest',
            label: 'Reopen the archived part',
            icon: 'undo-2' as const,
            onSelect: () => void reopenMission(mission),
          },
        ]
      : []),
    ...(open.length ? [{ ...archiveItem(mission), hint: '⌘⇧A' }] : []),
  ];
  return (
    <div className={NO_DRAG}>
      <Menu
        label="More"
        align="right"
        width={MENU_WIDTH}
        items={items}
        trigger={({ toggle }) => (
          <IconButton
            icon="ellipsis"
            label="More"
            size="sm"
            onClick={() => {
              setShownId(workspaceOnScreen(state, route)?.id ?? lead.id);
              toggle();
            }}
          />
        )}
      />
    </div>
  );
}

export function MissionRowMenu({
  mission,
  className,
}: {
  mission: Mission;
  className?: string;
}) {
  const isQueued = !mission.ask && !mission.workspaces.length;
  if (isQueued) return null;
  return (
    <span className={className}>
      <Menu
        label={`${mission.title} actions`}
        align="right"
        items={[
          ...(mission.ask ? [] : [renameItem(mission)]),
          archiveItem(mission),
        ]}
        trigger={({ toggle }) => (
          <IconButton
            icon="ellipsis"
            label="Mission actions"
            size="sm"
            className="bg-raised"
            onClick={toggle}
          />
        )}
      />
    </span>
  );
}
