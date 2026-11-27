import { router } from 'expo-router';
import { Archive } from 'lucide-react-native';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { timeAgo } from '../../../../../korev-desktop/src/shared/format';
import type {
  AppState,
  Workspace,
} from '../../../../../korev-desktop/src/shared/model';
import { workspaceLabel } from '../../../../../korev-desktop/src/shared/workspaces';
import { attempt } from '../../../attempt';
import { chooseOption } from '../../../chooseOption';
import { succeeded } from '../../../haptics';
import { useAppState, usePendingAction } from '../../../hooks';
import { useConnection } from '../../../korev';
import { Loading } from '../../../Offline';
import { archivedWorkspaces } from '../../../history';
import { TYPE, useTheme, type Theme } from '../../../theme';
import { MIN_TOUCH_TARGET } from '../../../ui';

const ICON_SIZE = 18;

type Action = 'restore' | 'delete';

const ACTIONS: readonly Action[] = ['restore', 'delete'];

const LABELS: Record<Action, string> = {
  restore: 'Unarchive',
  delete: 'Delete',
};

function confirmDelete(workspace: Workspace): Promise<boolean> {
  return new Promise((resolve) =>
    Alert.alert(
      `Delete ${workspaceLabel(workspace)}?`,
      'Korev removes the workspace and its chats. You cannot undo this.',
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Delete', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  );
}

function repoName(state: AppState, workspace: Workspace): string {
  return state.repos.find((repo) => repo.id === workspace.repoId)?.name ?? '';
}

export default function HistoryScreen() {
  const { api } = useConnection();
  const state = useAppState();
  const theme = useTheme();
  const styles = makeStyles(theme);
  const { pending, run } = usePendingAction();
  if (!state) return <Loading />;
  const archived = archivedWorkspaces(state);

  async function restore(workspace: Workspace) {
    const restored = succeeded(
      await attempt('Korev could not unarchive the workspace', () =>
        api.restoreWorkspace(workspace.id),
      ),
    );
    if (restored)
      router.push({
        pathname: '/workspace/[id]',
        params: { id: workspace.id },
      });
  }

  async function remove(workspace: Workspace) {
    if (!(await confirmDelete(workspace))) return;
    succeeded(
      await attempt('Korev could not delete the workspace', () =>
        api.deleteWorkspace(workspace.id),
      ),
    );
  }

  async function choose(workspace: Workspace) {
    const action = await chooseOption(
      workspaceLabel(workspace),
      ACTIONS,
      LABELS,
    );
    if (action === 'restore') await run(workspace.id, () => restore(workspace));
    if (action === 'delete') await run(workspace.id, () => remove(workspace));
  }

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
    >
      {archived.length ? (
        <View style={styles.group}>
          {archived.map((workspace, index) => (
            <Pressable
              key={workspace.id}
              accessibilityRole="button"
              accessibilityLabel={`Archived workspace ${workspaceLabel(workspace)}`}
              accessibilityState={{ busy: pending === workspace.id }}
              disabled={pending !== null}
              style={({ pressed }) => [
                styles.row,
                index > 0 && styles.divided,
                pressed && styles.pressed,
              ]}
              onPress={() => void choose(workspace)}
            >
              {pending === workspace.id ? (
                <ActivityIndicator size="small" color={theme.accentText} />
              ) : (
                <Archive size={ICON_SIZE} color={theme.fg3} />
              )}
              <View style={styles.text}>
                <Text style={styles.title} numberOfLines={2}>
                  {workspaceLabel(workspace)}
                </Text>
                <Text style={styles.detail} numberOfLines={1}>
                  {repoName(state, workspace)} · archived{' '}
                  {timeAgo(workspace.archivedAt ?? workspace.createdAt)}
                </Text>
              </View>
            </Pressable>
          ))}
        </View>
      ) : (
        <Text style={styles.empty}>No archived workspaces.</Text>
      )}
    </ScrollView>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    page: { padding: 16, paddingBottom: 32 },
    group: {
      overflow: 'hidden',
      borderRadius: 14,
      backgroundColor: theme.bgSurface,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: MIN_TOUCH_TARGET + 12,
      paddingHorizontal: 16,
      paddingVertical: 10,
    },
    divided: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border2,
    },
    pressed: { backgroundColor: theme.bgHover },
    text: { flex: 1, gap: 2 },
    title: { ...TYPE.headline, fontWeight: '500', color: theme.fg1 },
    detail: { ...TYPE.subhead, color: theme.fg2 },
    empty: { ...TYPE.body, padding: 24, color: theme.fg3, textAlign: 'center' },
  });
}
