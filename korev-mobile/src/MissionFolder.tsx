import { Folder } from 'lucide-react-native';
import {
  missionFolders,
  type Mission,
} from '../../korev-desktop/src/shared/missions';
import type { AppState } from '../../korev-desktop/src/shared/model';
import { Capsule, type ChatMenuEntry } from './chat/ChatHeader';
import { useConnection } from './korev';
import { moveMissionProbe, useMacAnswers } from './newerMac';
import { useTheme } from './theme';
import { moveMissionToFolder } from './workspaceFolders';

const ICON_SIZE = 13;

export function useMoveMissionItems(
  state: AppState,
  mission: Mission | undefined,
): ChatMenuEntry[] {
  const { api } = useConnection();
  const canMove = useMacAnswers(moveMissionProbe);
  if (!canMove || !mission) return [];
  return [
    {
      label: 'Move to folder',
      icon: 'folder',
      onPress: () => void moveMissionToFolder(api, state, mission),
    },
  ];
}

export function FolderCapsule({
  state,
  mission,
}: {
  state: AppState;
  mission: Mission;
}) {
  const theme = useTheme();
  const folder = missionFolders(state).find(
    ({ id }) => id === mission.folderId,
  );
  if (!folder) return null;
  return (
    <Capsule
      icon={<Folder size={ICON_SIZE} color={theme.fg3} />}
      label={folder.name}
      accessibilityLabel={`In the folder ${folder.name}`}
    />
  );
}
