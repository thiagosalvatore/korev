import { useState } from 'react';
import { Button, IconButton } from '../../design-system';
import { missionFolders, type Mission } from '../../shared/missions';
import type { AppState, WorkspaceFolder } from '../../shared/model';
import { api } from '../bridge';
import { NO_DRAG } from '../layout';
import { NameDialog } from '../Sidebar';
import { Menu, type MenuItem } from '../ui/Menu';

export interface FolderMenuProps {
  state: AppState;
  mission: Pick<Mission, 'id' | 'folderId'>;
}

const MENU_WIDTH = 230;

function oneForEachName(folders: WorkspaceFolder[], current: string | null) {
  const byName = new Map<string, WorkspaceFolder>();
  for (const folder of folders)
    if (folder.id === current || !byName.has(folder.name))
      byName.set(folder.name, folder);
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function FolderMenu({ state, mission }: FolderMenuProps) {
  const [naming, setNaming] = useState<'new' | 'rename' | null>(null);
  const all = missionFolders(state);
  const folders = oneForEachName(all, mission.folderId);
  const current = folders.find(({ id }) => id === mission.folderId);
  const withThisName = all.filter(({ name }) => name === current?.name);
  const moveTo = (folderId: string | null) =>
    api.moveMission(mission.id, folderId);

  const items: MenuItem[] = [
    {
      id: 'no-folder',
      label: 'No folder',
      checked: !current,
      onSelect: () => void moveTo(null),
    },
    ...folders.map((folder) => ({
      id: folder.id,
      label: folder.name,
      icon: 'folder' as const,
      checked: folder === current,
      onSelect: () => void moveTo(folder.id),
    })),
    {
      id: 'new-folder',
      label: 'New folder…',
      icon: 'folder-plus',
      onSelect: () => setNaming('new'),
    },
    ...(current
      ? [
          {
            id: 'rename-folder',
            label: 'Rename this folder…',
            icon: 'pencil' as const,
            onSelect: () => setNaming('rename'),
          },
          {
            id: 'delete-folder',
            label: 'Delete this folder',
            icon: 'trash-2' as const,
            onSelect: () =>
              withThisName.forEach(
                ({ id }) => void api.deleteWorkspaceFolder(id),
              ),
          },
        ]
      : []),
  ];

  return (
    <div className={NO_DRAG}>
      <Menu
        label="Folder"
        align="right"
        width={MENU_WIDTH}
        items={items}
        trigger={({ toggle }) =>
          current ? (
            <Button
              size="sm"
              variant="ghost"
              icon="folder"
              aria-label={`Folder: ${current.name}`}
              onClick={toggle}
            >
              <span className="max-w-32 truncate">{current.name}</span>
            </Button>
          ) : (
            <IconButton
              icon="folder"
              label="Move to a folder"
              size="sm"
              onClick={toggle}
            />
          )
        }
      />
      {naming === 'new' ? (
        <NameDialog
          title="New folder"
          submitLabel="Create"
          onClose={() => setNaming(null)}
          onSubmit={async (name) => {
            const created = await api.createWorkspaceFolder(null, name);
            await moveTo(created.id);
          }}
        />
      ) : null}
      {naming === 'rename' && current ? (
        <NameDialog
          title="Rename folder"
          initialName={current.name}
          submitLabel="Rename"
          onClose={() => setNaming(null)}
          onSubmit={(name) =>
            Promise.all(
              withThisName.map(({ id }) => api.renameWorkspaceFolder(id, name)),
            )
          }
        />
      ) : null}
    </div>
  );
}
