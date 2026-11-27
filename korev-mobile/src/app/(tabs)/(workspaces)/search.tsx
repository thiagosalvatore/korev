import { router, Stack } from 'expo-router';
import {
  GitBranch,
  MessageCircleQuestion,
  MessageSquare,
} from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import type { ChatMatch } from '../../../../../korev-desktop/src/shared/model';
import { workspaceLabel } from '../../../../../korev-desktop/src/shared/workspaces';
import { useAppState } from '../../../hooks';
import { useConnection } from '../../../korev';
import { ListRow, ROW_ICON_SIZE } from '../../../ListRow';
import { Loading } from '../../../Offline';
import {
  CHAT_SEARCH_MIN_CHARS,
  chatResults,
  SEARCH_DELAY_MS,
  searchWorkspaces,
  type ChatResult,
} from '../../../search';
import { useTheme, type Theme } from '../../../theme';

type Api = ReturnType<typeof useConnection>['api'];

// `searched` stays false during the debounce, so "No results" waits for the Mac.
function useChatMatches(api: Api, query: string) {
  const [found, setFound] = useState<{
    needle: string;
    matches: ChatMatch[];
  }>({ needle: '', matches: [] });
  const needle = query.trim();
  const short = needle.length < CHAT_SEARCH_MIN_CHARS;
  useEffect(() => {
    if (short) return undefined;
    let current = true;
    const timer = setTimeout(() => {
      void api
        .searchChats(needle)
        .catch((): ChatMatch[] => [])
        .then((matches) => {
          if (current) setFound({ needle, matches });
        });
    }, SEARCH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [api, needle, short]);
  if (short) return { matches: [], searched: true };
  return {
    matches: found.needle === needle ? found.matches : [],
    searched: found.needle === needle,
  };
}

function openChat({ open, sessionId }: ChatResult) {
  if (open.kind === 'ask')
    router.push({ pathname: '/ask/[id]', params: { id: open.askChatId } });
  else
    router.push({
      pathname: '/workspace/[id]',
      params: { id: open.workspaceId, sessionId },
    });
}

export default function SearchScreen() {
  const { api } = useConnection();
  const state = useAppState();
  const theme = useTheme();
  const styles = makeStyles(theme);
  const [query, setQuery] = useState('');
  const { matches, searched } = useChatMatches(api, query);
  if (!state) return <Loading />;

  const workspaces = searchWorkspaces(state, query);
  const chats = chatResults(state, matches);
  const empty = query.trim() && searched && !workspaces.length && !chats.length;

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: 'Search workspaces and chats',
            autoFocus: true,
            autoCapitalize: 'none',
            hideWhenScrolling: false,
            onChangeText: (event) => setQuery(event.nativeEvent.text),
          },
        }}
      />
      {empty ? <Text style={styles.empty}>No results</Text> : null}
      {workspaces.length ? (
        <Text accessibilityRole="header" style={styles.groupTitle}>
          Workspaces
        </Text>
      ) : null}
      {workspaces.map(({ workspace, detail }) => (
        <ListRow
          key={workspace.id}
          accessibilityLabel={workspaceLabel(workspace)}
          icon={<GitBranch size={ROW_ICON_SIZE} color={theme.fg4} />}
          title={workspaceLabel(workspace)}
          subtitle={detail}
          onPress={() =>
            router.push({
              pathname: '/workspace/[id]',
              params: { id: workspace.id },
            })
          }
        />
      ))}
      {chats.length ? (
        <Text accessibilityRole="header" style={styles.groupTitle}>
          Chats
        </Text>
      ) : null}
      {chats.map((chat) => {
        const Icon =
          chat.open.kind === 'ask' ? MessageCircleQuestion : MessageSquare;
        return (
          <ListRow
            key={chat.sessionId}
            accessibilityLabel={chat.title}
            icon={<Icon size={ROW_ICON_SIZE} color={theme.fg4} />}
            title={chat.title}
            subtitle={chat.detail}
            onPress={() => openChat(chat)}
          />
        );
      })}
    </ScrollView>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    page: { padding: 8, paddingBottom: 32 },
    empty: { padding: 24, color: theme.fg3, textAlign: 'center' },
    groupTitle: {
      paddingHorizontal: 8,
      paddingTop: 8,
      paddingBottom: 4,
      color: theme.fg3,
      fontSize: 13,
      fontWeight: '600',
    },
  });
}
