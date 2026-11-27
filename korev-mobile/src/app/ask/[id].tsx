import { router, useLocalSearchParams } from 'expo-router';
import { Alert, StyleSheet, Text } from 'react-native';
import type {
  AppState,
  AskChat,
} from '../../../../korev-desktop/src/shared/model';
import { attempt } from '../../attempt';
import { Chat } from '../../chat/Chat';
import { Capsule, ChatAccessory } from '../../chat/ChatHeader';
import { succeeded } from '../../haptics';
import { useAppState, usePendingAction } from '../../hooks';
import { Loading } from '../../Offline';
import { useConnection } from '../../korev';
import { startFromAskProbe, useMacAnswers } from '../../newerMac';
import { useTheme, type Theme } from '../../theme';

function repoNames(state: AppState, ask: AskChat): string {
  return ask.repoIds
    .map((id) => state.repos.find((repo) => repo.id === id)?.name)
    .filter(Boolean)
    .join(', ');
}

export default function AskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api } = useConnection();
  const state = useAppState();
  const styles = makeStyles(useTheme());
  const canStart = useMacAnswers(startFromAskProbe);
  const { pending, run } = usePendingAction({ holdOnSuccess: true });

  if (!state) return <Loading />;
  const ask = state.askChats.find((entry) => entry.id === id);
  if (!ask) return <Text style={styles.empty}>This Ask chat was deleted.</Text>;

  const confirmDelete = () =>
    Alert.alert(`Delete ${ask.session.title}?`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          void attempt('Korev could not delete the chat', () =>
            api.deleteAskChat(ask.id),
          ).then((deleted) => deleted && router.back()),
      },
    ]);

  // Continues the conversation in one linked workspace per repository.
  const startWorkspaces = () =>
    void run('start', async () => {
      let first: string | undefined;
      const started = succeeded(
        await attempt('Korev could not start the workspaces', async () => {
          const created = await api.startFromAsk(ask.id);
          if (created.ok) first = created.value[0]?.id;
          return created;
        }),
      );
      if (first)
        router.replace({ pathname: '/workspace/[id]', params: { id: first } });
      return started;
    });

  const repos = repoNames(state, ask);
  return (
    <Chat
      state={state}
      session={ask.session}
      repoId={ask.repoIds[0] ?? null}
      title={ask.session.title}
      menu={[
        ...(canStart && ask.repoIds.length
          ? [
              {
                label:
                  ask.repoIds.length > 1
                    ? 'Start workspaces'
                    : 'Start workspace',
                icon: 'arrow.triangle.branch' as const,
                disabled:
                  pending !== null ||
                  state.runningSessions.includes(ask.session.id),
                onPress: startWorkspaces,
              },
            ]
          : []),
        {
          label: 'Delete chat',
          icon: 'trash',
          destructive: true,
          onPress: confirmDelete,
        },
      ]}
      accessory={
        repos ? (
          <ChatAccessory>
            <Capsule label={repos} />
          </ChatAccessory>
        ) : null
      }
    />
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    empty: { padding: 24, color: theme.fg3, textAlign: 'center' },
  });
}
