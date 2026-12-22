import { router } from 'expo-router';
import { MessageCircleQuestion, MessageSquare } from 'lucide-react-native';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
} from 'react-native';
import { timeAgo } from '../../../../../korev-desktop/src/shared/format';
import type {
  AppState,
  AskChat,
} from '../../../../../korev-desktop/src/shared/model';
import { otherChats } from '../../../home';
import { useAppState, useReconnect } from '../../../hooks';
import { Loading } from '../../../Offline';
import { ListRow, ROW_ICON_SIZE } from '../../../ListRow';
import { useTheme, type Theme } from '../../../theme';

function repoNames(state: AppState, ask: AskChat): string {
  return ask.repoIds
    .map((id) => state.repos.find((repo) => repo.id === id)?.name)
    .filter(Boolean)
    .join(', ');
}

function openAskChat(ask: AskChat) {
  router.push({ pathname: '/ask/[id]', params: { id: ask.id } });
}

function AskChatIcon({ state, ask }: { state: AppState; ask: AskChat }) {
  const theme = useTheme();
  if (state.waitingSessions.includes(ask.session.id))
    return (
      <MessageCircleQuestion size={ROW_ICON_SIZE} color={theme.warningText} />
    );
  if (state.runningSessions.includes(ask.session.id))
    return <ActivityIndicator size="small" color={theme.accentText} />;
  return <MessageSquare size={ROW_ICON_SIZE} color={theme.fg4} />;
}

function AskChatRow({ state, ask }: { state: AppState; ask: AskChat }) {
  const styles = makeStyles(useTheme());
  return (
    <ListRow
      accessibilityLabel={ask.session.title}
      icon={<AskChatIcon state={state} ask={ask} />}
      title={ask.session.title}
      highlighted={state.waitingSessions.includes(ask.session.id)}
      subtitle={repoNames(state, ask)}
      end={<Text style={styles.age}>{timeAgo(ask.lastMessageAt)}</Text>}
      onPress={() => openAskChat(ask)}
    />
  );
}

export default function ChatsScreen() {
  const state = useAppState();
  const styles = makeStyles(useTheme());
  const { refreshing, refresh } = useReconnect();
  if (!state) return <Loading />;
  const chats = otherChats(state);
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={refresh} />
      }
    >
      {chats.map((ask) => (
        <AskChatRow key={ask.id} state={state} ask={ask} />
      ))}
      {chats.length ? null : (
        <Text style={styles.empty}>No reviews or explanations yet.</Text>
      )}
    </ScrollView>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    page: { padding: 8, paddingBottom: 32 },
    age: { color: theme.fg4, fontSize: 11 },
    empty: { padding: 24, color: theme.fg3, textAlign: 'center' },
  });
}
