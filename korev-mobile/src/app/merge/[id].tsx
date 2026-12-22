import {
  router,
  Stack,
  useFocusEffect,
  useLocalSearchParams,
} from 'expo-router';
import {
  GitMerge,
  GitPullRequest,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react-native';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  canMergeMission,
  mergePlan,
  missionMergeHolder,
  type MergePlan,
} from '../../../../korev-desktop/src/shared/merge-order';
import {
  findMission,
  missions,
  type Mission,
} from '../../../../korev-desktop/src/shared/missions';
import type {
  AppState,
  MergingPr,
} from '../../../../korev-desktop/src/shared/model';
import { attempt } from '../../attempt';
import { succeeded } from '../../haptics';
import { useAppState, usePendingAction } from '../../hooks';
import { useConnection } from '../../korev';
import { ROW_ICON_SIZE } from '../../ListRow';
import { Loading } from '../../Offline';
import { TYPE, useTheme, type Theme } from '../../theme';
import { Button } from '../../ui';

const STATE_LABELS: Record<MergingPr['state'], string | null> = {
  waiting: null,
  merging: 'Merging',
  queued: 'In the merge queue',
  merged: 'Merged',
};

function StateIcon({ state }: { state: MergingPr['state'] }) {
  const theme = useTheme();
  if (state === 'merging' || state === 'queued')
    return <ActivityIndicator size="small" color={theme.accentText} />;
  const merged = state === 'merged';
  const Icon: LucideIcon = merged ? GitMerge : GitPullRequest;
  return (
    <Icon size={ROW_ICON_SIZE} color={merged ? theme.merged : theme.fg3} />
  );
}

function PrRow({
  number,
  title,
  details,
  state,
}: {
  number: number;
  title: string;
  details: (string | null | undefined)[];
  state: MergingPr['state'];
}) {
  const styles = makeStyles(useTheme());
  const detail = [`#${number}`, ...details].filter(Boolean).join(' · ');
  return (
    <View
      accessible
      accessibilityLabel={`${title}, ${detail}`}
      style={styles.row}
    >
      <View style={styles.icon}>
        <StateIcon state={state} />
      </View>
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={2}>
          {title}
        </Text>
        <Text style={styles.detail}>{detail}</Text>
      </View>
    </View>
  );
}

function warningNames(mission: Mission): string[] {
  return mission.workspaces
    .filter(({ archivedAt }) => !archivedAt)
    .flatMap(({ checkRuns }) => checkRuns ?? [])
    .filter(({ state }) => state === 'warned')
    .map(({ name }) => name);
}

function description(count: number, stopped: boolean): string {
  if (stopped)
    return 'What already merged stays merged. Korev goes on only when you say so.';
  if (count > 1)
    return 'Korev merges them in this order. If one fails, it stops there and tells you.';
  return 'Korev checks it once more before it merges.';
}

function screenTitle(running: boolean, stopped: boolean): string {
  if (running) return 'Merging';
  return stopped ? 'The merge stopped' : 'Merge';
}

// What you read is what you confirm, so the plan stays the same until Korev refuses it.
function useFrozenPlan(state: AppState, mission: Mission) {
  const [frozen, setFrozen] = useState<MergePlan | null>(null);
  const plan = frozen ?? mergePlan(state, mission);
  if (!frozen && plan.ready.length) setFrozen(plan);
  return { plan, refreshPlan: () => setFrozen(null) };
}

function MergeView({
  state,
  mission,
  onLeave,
}: {
  state: AppState;
  mission: Mission;
  onLeave: () => void;
}) {
  const { api } = useConnection();
  const theme = useTheme();
  const styles = makeStyles(theme);
  const { pending, run } = usePendingAction();
  const stopping = usePendingAction({ holdOnSuccess: true });
  const { plan, refreshPlan } = useFrozenPlan(state, mission);
  const merge = missionMergeHolder(mission)?.merge ?? null;
  const running = merge !== null && !merge.stoppedAt;
  const stopped = Boolean(merge?.stoppedAt);
  const merged = merge?.prs.filter((pr) => pr.state === 'merged') ?? [];
  const shown = merge && running ? merge.prs : [...merged, ...plan.ready];
  const warnings = warningNames(mission);
  const busy = pending !== null;
  const repoName = (repoId: string) =>
    state.repos.find(({ id }) => id === repoId)?.name;

  const start = () =>
    void run('merge', async () => {
      const started = succeeded(
        await attempt('Korev could not merge the mission', () =>
          api.mergeMission(mission.id, plan.ready),
        ),
      );
      if (!started) refreshPlan();
      return started;
    });

  const stop = () =>
    attempt('Korev could not stop the merge', () =>
      api.stopMissionMerge(mission.id),
    );

  const leaveTheRest = () =>
    void run('leave', async () => {
      if (await stop()) onLeave();
    });

  const startLabel = stopped ? 'Merge the rest' : 'Merge';
  return (
    <>
      <Stack.Screen options={{ title: screenTitle(running, stopped) }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.page}
      >
        {stopped && merge?.error ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {merge.error}
          </Text>
        ) : null}
        <Text style={styles.description}>
          {description(shown.length, stopped)}
        </Text>
        <View style={styles.group}>
          {shown.map((pr) => (
            <PrRow
              key={pr.url}
              number={pr.number}
              title={pr.title}
              details={[repoName(pr.repoId), STATE_LABELS[pr.state]]}
              state={pr.state}
            />
          ))}
        </View>
        {!running && plan.notReady.length ? (
          <>
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              These stay open
            </Text>
            <View style={styles.group}>
              {plan.notReady.map(({ pr, why }) => (
                <PrRow
                  key={pr.url}
                  number={pr.number}
                  title={pr.title}
                  details={[why]}
                  state="waiting"
                />
              ))}
            </View>
          </>
        ) : null}
        {warnings.length ? (
          <View style={styles.warnings}>
            <TriangleAlert size={ROW_ICON_SIZE} color={theme.warningText} />
            <Text style={styles.warningText}>
              {warnings.join(', ')}. You can still merge.
            </Text>
          </View>
        ) : null}
        {running ? (
          <Button
            large
            variant="secondary"
            label={
              stopping.pending
                ? 'Stopping after this one'
                : 'Stop after this one'
            }
            pending={stopping.pending !== null}
            onPress={() => void stopping.run('stop', stop)}
          />
        ) : (
          <Button
            large
            label={startLabel}
            pending={pending === 'merge'}
            disabled={busy || !plan.ready.length}
            onPress={start}
          />
        )}
        {stopped ? (
          <Button
            large
            variant="secondary"
            label="Leave the rest open"
            pending={pending === 'leave'}
            disabled={busy}
            onPress={leaveTheRest}
          />
        ) : null}
      </ScrollView>
    </>
  );
}

export default function MergeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const state = useAppState();
  const mission = state ? findMission(missions(state), id) : undefined;
  const [leaving, setLeaving] = useState(false);
  const nothingToMerge =
    state !== null && !(mission && canMergeMission(mission));
  const done = nothingToMerge || leaving;
  useFocusEffect(
    useCallback(() => {
      if (done) router.back();
    }, [done]),
  );
  if (!state || !mission || done) return <Loading />;
  const merge = missionMergeHolder(mission)?.merge;
  return (
    <MergeView
      key={merge ? (merge.stoppedAt ?? 'running') : 'new'}
      state={state}
      mission={mission}
      onLeave={() => setLeaving(true)}
    />
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    page: { padding: 16, paddingBottom: 32, gap: 14 },
    error: { ...TYPE.subhead, color: theme.dangerText },
    description: { ...TYPE.subhead, color: theme.fg2 },
    sectionTitle: { ...TYPE.footnote, color: theme.fg3 },
    group: { borderRadius: 14, backgroundColor: theme.bgSurface },
    row: { flexDirection: 'row', gap: 10, padding: 12 },
    icon: { width: 20, alignItems: 'center', paddingTop: 2 },
    text: { flex: 1, gap: 2 },
    title: { ...TYPE.subhead, fontWeight: '500', color: theme.fg1 },
    detail: { ...TYPE.footnote, color: theme.fg3 },
    warnings: { flexDirection: 'row', gap: 8 },
    warningText: { ...TYPE.subhead, flex: 1, color: theme.fg2 },
  });
}
