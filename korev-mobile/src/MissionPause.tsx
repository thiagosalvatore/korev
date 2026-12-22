import { StyleSheet, Text, View } from 'react-native';
import {
  COST_LIMIT_STEP,
  costText,
  limitText,
  missionCost,
  type CostLimitAnswer,
} from '../../korev-desktop/src/shared/mission-cost';
import { STOPPED_AT_LIMIT } from '../../korev-desktop/src/shared/mission-labels';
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

const ANSWER_LABELS: Record<CostLimitAnswer, string> = {
  add: `Add ${limitText(COST_LIMIT_STEP)} and continue`,
  'no-limit': 'Continue without a limit',
  stop: 'Stop here',
};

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

function CostLimitCard({ mission }: { mission: Mission }) {
  const styles = makeStyles(useTheme());
  const { api } = useConnection();
  const { pending, run } = usePendingAction();
  const isStopped = mission.pause?.by === 'stopped-at-limit';
  const cost = missionCost(mission.workspaces);
  const answers: CostLimitAnswer[] = isStopped
    ? ['add', 'no-limit']
    : ['add', 'no-limit', 'stop'];
  return (
    <View style={[styles.card, styles.question]}>
      <Text style={styles.title}>
        {isStopped
          ? STOPPED_AT_LIMIT
          : `This mission reached the ${limitText(mission.costLimit ?? 0)} limit you set`}
      </Text>
      <Text style={styles.detail}>
        All agents are paused and their work is saved. Cost until now:{' '}
        {costText(cost)}. One turn can go over the limit.
        {cost.isPartial
          ? ' Some turns did not report a cost. Codex and Antigravity never do.'
          : ''}
      </Text>
      {answers.map((answer) => (
        <Button
          key={answer}
          label={ANSWER_LABELS[answer]}
          variant={answer === 'add' ? 'primary' : 'secondary'}
          pending={pending === answer}
          disabled={pending !== null}
          onPress={() =>
            void run(answer, async () =>
              succeeded(
                await attempt('Korev could not send your answer', () =>
                  api.answerCostLimit(mission.id, answer),
                ),
              ),
            )
          }
        />
      ))}
    </View>
  );
}

export function PausedCard({ mission }: { mission: Mission }) {
  if (!mission.pause) return null;
  return mission.pause.by === 'you' ? (
    <ResumeCard mission={mission} />
  ) : (
    <CostLimitCard mission={mission} />
  );
}

function ResumeCard({ mission }: { mission: Mission }) {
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
    question: { flexDirection: 'column', alignItems: 'stretch', gap: 8 },
    title: { ...TYPE.headline, color: theme.fg1 },
    detail: { ...TYPE.subhead, color: theme.fg2 },
    text: { ...TYPE.subhead, flex: 1, color: theme.fg2 },
  });
}
