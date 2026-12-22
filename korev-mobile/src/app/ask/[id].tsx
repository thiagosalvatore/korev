import { router, useLocalSearchParams } from 'expo-router';
import { Alert, StyleSheet, Text } from 'react-native';
import {
  findMission,
  missions,
  type Mission,
} from '../../../../korev-desktop/src/shared/missions';
import type {
  AppState,
  AskChat,
} from '../../../../korev-desktop/src/shared/model';
import { DEFAULT_TEAM_ID } from '../../../../korev-desktop/src/shared/teams';
import { attempt } from '../../attempt';
import { Chat } from '../../chat/Chat';
import {
  Capsule,
  ChatAccessory,
  type ChatMenuEntry,
} from '../../chat/ChatHeader';
import { succeeded } from '../../haptics';
import { useAppState, useMarkRead, usePendingAction } from '../../hooks';
import { Loading } from '../../Offline';
import { useConnection } from '../../korev';
import { FolderCapsule, useMoveMissionItems } from '../../MissionFolder';
import { archiveMission, reopenQuestion } from '../../missionActions';
import {
  archiveAskProbe,
  startFromAskProbe,
  useMacAnswers,
} from '../../newerMac';
import { useTheme, type Theme } from '../../theme';
import { Button } from '../../ui';

const START_LABEL = 'Start building from this';

function repoNames(state: AppState, ask: AskChat): string {
  return ask.repoIds
    .map((id) => state.repos.find((repo) => repo.id === id)?.name)
    .filter(Boolean)
    .join(', ');
}

function useAskActions(state: AppState, ask: AskChat) {
  const { api } = useConnection();
  const canStart = useMacAnswers(startFromAskProbe) && ask.repoIds.length > 0;
  const canArchive = useMacAnswers(archiveAskProbe);
  const { pending, run } = usePendingAction();
  const starting = usePendingAction({ holdOnSuccess: true });
  const question = findMission(missions(state), ask.id);
  const moveItems = useMoveMissionItems(state, question);
  const busy = pending !== null || starting.pending !== null;
  const answering = [...state.runningSessions, ...state.waitingSessions];
  const finished = !answering.includes(ask.session.id);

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

  const startBuilding = () =>
    void starting.run('start', async () => {
      let first: string | undefined;
      const started = succeeded(
        await attempt('Korev could not start the mission', async () => {
          const created = await api.startFromAsk(ask.id, DEFAULT_TEAM_ID);
          if (created.ok) first = created.value[0]?.id;
          return created;
        }),
      );
      if (first)
        router.replace({ pathname: '/workspace/[id]', params: { id: first } });
      return started;
    });

  const archive = (mission: Mission) =>
    void run('archive', async () => {
      if (await archiveMission(api, state, mission)) router.back();
    });

  const menu: ChatMenuEntry[] = [
    ...(canStart && !question
      ? [
          {
            label: START_LABEL,
            icon: 'arrow.triangle.branch' as const,
            disabled: busy || !finished,
            onPress: startBuilding,
          },
        ]
      : []),
    ...moveItems,
    ...(canArchive && question && !ask.archivedAt
      ? [
          {
            label: 'Archive',
            icon: 'archivebox' as const,
            disabled: busy,
            onPress: () => archive(question),
          },
        ]
      : []),
    {
      label: 'Delete chat',
      icon: 'trash',
      destructive: true,
      onPress: confirmDelete,
    },
  ];

  const buttonFor = (label: string, onPress: () => void) => (
    <Button large label={label} pending={busy} onPress={onPress} />
  );
  if (ask.archivedAt)
    return {
      menu,
      question,
      floatingAction: buttonFor(
        'Reopen',
        () => void run('reopen', () => reopenQuestion(api, ask.id)),
      ),
    };
  const canStartNow = canStart && question && finished;
  return {
    menu,
    question,
    floatingAction: canStartNow ? buttonFor(START_LABEL, startBuilding) : null,
  };
}

function AskChatView({ state, ask }: { state: AppState; ask: AskChat }) {
  const { menu, floatingAction, question } = useAskActions(state, ask);
  const repos = repoNames(state, ask);
  return (
    <Chat
      state={state}
      session={ask.session}
      repoId={ask.repoIds[0] ?? null}
      title={ask.session.title}
      menu={menu}
      floatingAction={floatingAction}
      accessory={
        repos || question?.folderId ? (
          <ChatAccessory>
            {question ? (
              <FolderCapsule state={state} mission={question} />
            ) : null}
            {repos ? <Capsule label={repos} /> : null}
          </ChatAccessory>
        ) : null
      }
    />
  );
}

export default function AskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const state = useAppState();
  const styles = makeStyles(useTheme());
  const ask = state?.askChats.find((entry) => entry.id === id);
  useMarkRead(id, Boolean(ask?.unread));

  if (!state) return <Loading />;
  if (!ask) return <Text style={styles.empty}>This chat was deleted.</Text>;
  return <AskChatView state={state} ask={ask} />;
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    empty: { padding: 24, color: theme.fg3, textAlign: 'center' },
  });
}
