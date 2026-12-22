import { router } from 'expo-router';
import type {
  AppState,
  Workspace,
  WorkspaceFolder,
} from '../../korev-desktop/src/shared/model';
import type { KorevApi } from '../../korev-desktop/src/shared/api';
import { folderTakes } from '../../korev-desktop/src/shared/workspaces';
import { attempt } from './attempt';
import { chooseOption } from './chooseOption';
import { succeeded } from './haptics';

export const NO_FOLDER = 'no-folder';
export const NEW_FOLDER = 'new-folder';

export function folderMoves(state: AppState, workspace: Workspace) {
  const current = workspace.folderId ?? null;
  const folders = state.workspaceFolders.filter(
    (folder) => folderTakes(folder, workspace) && folder.id !== current,
  );
  const keys = [
    ...folders.map((folder) => folder.id),
    ...(current ? [NO_FOLDER] : []),
    NEW_FOLDER,
  ];
  const labels: Record<string, string> = {
    ...Object.fromEntries(folders.map((folder) => [folder.id, folder.name])),
    [NO_FOLDER]: 'No folder',
    [NEW_FOLDER]: 'New folder…',
  };
  return { keys, labels };
}

export async function moveToFolder(
  api: KorevApi,
  state: AppState,
  workspace: Workspace,
) {
  const { keys, labels } = folderMoves(state, workspace);
  const target = await chooseOption('Move to folder', keys, labels);
  if (target === NEW_FOLDER)
    router.push({
      pathname: '/folder',
      params: { repoId: workspace.repoId, workspaceId: workspace.id },
    });
  else if (target)
    succeeded(
      await attempt('Korev could not move the workspace', () =>
        api.moveWorkspace(workspace.id, target === NO_FOLDER ? null : target),
      ),
    );
}

type FolderAction = 'rename' | 'delete';

const FOLDER_ACTIONS: readonly FolderAction[] = ['rename', 'delete'];

const FOLDER_LABELS: Record<FolderAction, string> = {
  rename: 'Rename',
  delete: 'Delete folder',
};

export async function folderMenu(api: KorevApi, folder: WorkspaceFolder) {
  const action = await chooseOption(folder.name, FOLDER_ACTIONS, FOLDER_LABELS);
  if (action === 'rename')
    router.push({ pathname: '/folder', params: { folderId: folder.id } });
  if (action === 'delete')
    succeeded(
      await attempt('Korev could not delete the folder', () =>
        api.deleteWorkspaceFolder(folder.id),
      ),
    );
}
