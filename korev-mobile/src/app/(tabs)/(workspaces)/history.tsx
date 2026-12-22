import { router } from 'expo-router';
import { Archive } from 'lucide-react-native';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { timeAgo } from '../../../../../korev-desktop/src/shared/format';
import {
  findMission,
  missions,
} from '../../../../../korev-desktop/src/shared/missions';
import type { AppState } from '../../../../../korev-desktop/src/shared/model';
import { chooseOption } from '../../../chooseOption';
import { confirm } from '../../../confirm';
import { useAppState, usePendingAction } from '../../../hooks';
import { useConnection } from '../../../korev';
import { Loading } from '../../../Offline';
import { history, type HistoryEntry } from '../../../history';
import { openTarget } from '../../../home';
import { deleteForever, reopen } from '../../../missionActions';
import { TYPE, useTheme, type Theme } from '../../../theme';
import { MIN_TOUCH_TARGET } from '../../../ui';

const ICON_SIZE = 18;

type Action = 'reopen' | 'delete';

const ACTIONS: readonly Action[] = ['reopen', 'delete'];

const LABELS: Record<Action, string> = {
  reopen: 'Reopen',
  delete: 'Delete',
};

function confirmDelete({ title, workspaces }: HistoryEntry): Promise<boolean> {
  const removed = workspaces.length
    ? `Korev removes ${workspaces.length === 1 ? 'the workspace' : `its ${workspaces.length} workspaces`} and the chats.`
    : 'Korev removes the chat.';
  return confirm(
    `Delete ${title}?`,
    `${removed} You cannot undo this.`,
    'Delete',
    {
      destructive: true,
    },
  );
}

function repoNames(state: AppState, entry: HistoryEntry): string[] {
  return state.repos
    .filter((repo) => entry.repoIds.includes(repo.id))
    .map((repo) => repo.name);
}

export default function HistoryScreen() {
  const { api } = useConnection();
  const state = useAppState();
  const theme = useTheme();
  const styles = makeStyles(theme);
  const { pending, run } = usePendingAction();
  if (!state) return <Loading />;
  const entries = history(state);

  async function restore(entry: HistoryEntry) {
    if (!(await reopen(api, entry))) return;
    const mission = findMission(missions(await api.getState()), entry.id);
    const target = mission && openTarget(mission);
    if (target) router.push(target);
  }

  async function remove(entry: HistoryEntry) {
    if (await confirmDelete(entry)) await deleteForever(api, entry);
  }

  async function choose(entry: HistoryEntry) {
    const action = await chooseOption(entry.title, ACTIONS, LABELS);
    if (action === 'reopen') await run(entry.id, () => restore(entry));
    if (action === 'delete') await run(entry.id, () => remove(entry));
  }

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
    >
      {entries.length ? (
        <View style={styles.group}>
          {entries.map((entry, index) => (
            <Pressable
              key={entry.id}
              accessibilityRole="button"
              accessibilityLabel={`${entry.title}, archived`}
              accessibilityState={{ busy: pending === entry.id }}
              disabled={pending !== null}
              style={({ pressed }) => [
                styles.row,
                index > 0 && styles.divided,
                pressed && styles.pressed,
              ]}
              onPress={() => void choose(entry)}
            >
              {pending === entry.id ? (
                <ActivityIndicator size="small" color={theme.accentText} />
              ) : (
                <Archive size={ICON_SIZE} color={theme.fg3} />
              )}
              <View style={styles.text}>
                <Text style={styles.title} numberOfLines={2}>
                  {entry.title}
                </Text>
                <Text style={styles.detail} numberOfLines={1}>
                  {[
                    ...repoNames(state, entry),
                    `archived ${timeAgo(entry.archivedAt)}`,
                  ].join(' · ')}
                </Text>
              </View>
            </Pressable>
          ))}
        </View>
      ) : (
        <Text style={styles.empty}>Nothing is archived.</Text>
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
