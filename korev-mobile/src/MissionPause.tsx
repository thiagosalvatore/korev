import { StyleSheet, Text, View } from 'react-native';
import {
  agentsWork,
  type Mission,
} from '../../korev-desktop/src/shared/missions';
import type { AppState } from '../../korev-desktop/src/shared/model';
import { attempt } from './attempt';
import type { ChatMenuEntry } from './chat/ChatHeader';
import { succeeded } from './haptics';
import { usePendingAction } from './hooks';
import { useConnection } from './korev';
import { pauseMissionProbe, useMacAnswers } from './newerMac';
import { TYPE, useTheme, type Theme } from './theme';
import { Button } from './ui';

export function usePauseItems(
  state: AppState,
  mission: Mission,
): ChatMenuEntry[] {
  const { api } = useConnection();
  const canPause = useMacAnswers(pauseMissionProbe);
  const { pending, run } = usePendingAction();
  if (!canPause || mission.pause || !agentsWork(state, mission)) return [];
  return [
    {
      label: 'Pause mission',
      icon: 'pause.circle',
      disabled: pending !== null,
      onPress: () =>
        void run('pause', async () =>
          succeeded(
            await attempt('Korev could not pause the mission', () =>
              api.pauseMission(mission.id),
            ),
          ),
        ),
    },
  ];
}

export function PausedCard({ mission }: { mission: Mission }) {
  const styles = makeStyles(useTheme());
  const { api } = useConnection();
  const { pending, run } = usePendingAction({ holdOnSuccess: true });
  return (
    <View style={styles.card}>
      <Text style={styles.text}>
        This mission is paused. Messages wait until it continues.
      </Text>
      <Button
        label="Resume"
        pending={pending !== null}
        onPress={() =>
          void run('resume', async () =>
            succeeded(
              await attempt('Korev could not resume the mission', () =>
                api.resumeMission(mission.id),
              ),
            ),
          )
        }
      />
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      marginHorizontal: 12,
      marginVertical: 8,
      padding: 12,
      borderRadius: 10,
      backgroundColor: theme.bgRaised,
    },
    text: { ...TYPE.subhead, flex: 1, color: theme.fg2 },
  });
}
