import { router } from 'expo-router';
import type {
  AppState,
  Workspace,
  WorkspaceFolder,
} from '../../korev-desktop/src/shared/model';
import type { KorevApi } from '../../korev-desktop/src/shared/api';
import {
  missionFolders,
  type Mission,
} from '../../korev-desktop/src/shared/missions';
import { folderTakes } from '../../korev-desktop/src/shared/workspaces';
import { attempt } from './attempt';
import { chooseOption } from './chooseOption';
import { succeeded } from './haptics';

export const NO_FOLDER = 'no-folder';
export const NEW_FOLDER = 'new-folder';

function movesTo(offered: WorkspaceFolder[], current: string | null) {
  const folders = offered.filter(({ id }) => id !== current);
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

export function folderMoves(state: AppState, workspace: Workspace) {
  return movesTo(
    state.workspaceFolders.filter((folder) => folderTakes(folder, workspace)),
    workspace.folderId ?? null,
  );
}

export function missionFolderMoves(state: AppState, mission: Mission) {
  return movesTo(missionFolders(state), mission.folderId);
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

export async function moveMissionToFolder(
  api: KorevApi,
  state: AppState,
  mission: Mission,
) {
  const { keys, labels } = missionFolderMoves(state, mission);
  const target = await chooseOption('Move to folder', keys, labels);
  if (target === NEW_FOLDER)
    router.push({ pathname: '/folder', params: { missionId: mission.id } });
  else if (target)
    succeeded(
      await attempt('Korev could not move the mission', () =>
        api.moveMission(mission.id, target === NO_FOLDER ? null : target),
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
