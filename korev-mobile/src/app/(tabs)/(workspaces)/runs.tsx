import { router } from 'expo-router';
import { Bot } from 'lucide-react-native';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  taskState,
  type AppState,
  type OrchestrationRun,
  type OrchestrationTask,
  type TaskState,
} from '../../../../../korev-desktop/src/shared/model';
import { workspaceLabel } from '../../../../../korev-desktop/src/shared/workspaces';
import { attempt } from '../../../attempt';
import { RunDecisions } from '../../../chat/RunDecisions';
import { succeeded } from '../../../haptics';
import { useAppState, usePendingAction } from '../../../hooks';
import { useConnection } from '../../../korev';
import { ListRow, ROW_ICON_SIZE } from '../../../ListRow';
import { Loading } from '../../../Offline';
import { MONO_FONT, useTheme, type Theme } from '../../../theme';
import { Button } from '../../../ui';

type Styles = ReturnType<typeof makeStyles>;

const STATE_LABELS: Record<TaskState, string> = {
  pending: 'Waiting',
  ready: 'Ready',
  dispatched: 'Working',
  checking: 'Running checks',
  completed: 'Done',
  failed: 'Failed',
  interrupted: 'Interrupted',
  blocked: 'Needs a decision',
};

const UNTITLED_RUN = 'Untitled run';

function stateColor(theme: Theme, state: TaskState): string {
  if (state === 'completed') return theme.successText;
  if (state === 'failed' || state === 'blocked') return theme.dangerText;
  if (['dispatched', 'checking', 'interrupted'].includes(state))
    return theme.warningText;
  if (state === 'ready') return theme.accentText;
  return theme.fg3;
}

function openWorkspace(workspaceId: string) {
  router.push({ pathname: '/workspace/[id]', params: { id: workspaceId } });
}

function ResumeTaskButton({
  run,
  task,
}: {
  run: OrchestrationRun;
  task: OrchestrationTask;
}) {
  const { api } = useConnection();
  const { pending, run: start } = usePendingAction({ holdOnSuccess: true });
  return (
    <Button
      label="Resume"
      variant="secondary"
      pending={pending !== null}
      onPress={() =>
        void start('resume', () =>
          attempt('Could not resume the task', () =>
            api.resumeTask(run.id, task.id),
          ).then(succeeded),
        )
      }
    />
  );
}

function TaskRow({
  state,
  run,
  task,
  styles,
}: {
  state: AppState;
  run: OrchestrationRun;
  task: OrchestrationTask;
  styles: Styles;
}) {
  const theme = useTheme();
  const shown = taskState(run, task);
  const worker = state.workspaces.find(
    (ws) => ws.id === task.workspaceId && !ws.archivedAt,
  );
  const details = [
    task.deps.length ? `after ${task.deps.join(', ')}` : null,
    worker ? workspaceLabel(worker) : null,
  ].filter(Boolean);
  return (
    <View style={styles.task}>
      <Pressable
        accessibilityRole={worker ? 'button' : undefined}
        accessibilityLabel={`${task.id} ${task.title}, ${STATE_LABELS[shown]}`}
        accessibilityHint={worker ? 'Opens the worker workspace' : undefined}
        disabled={!worker}
        style={({ pressed }) => [styles.taskHead, pressed && styles.pressed]}
        onPress={() => worker && openWorkspace(worker.id)}
      >
        <View style={styles.taskTitleRow}>
          <Text style={styles.taskId}>{task.id}</Text>
          <Text style={styles.taskTitle} numberOfLines={2}>
            {task.title}
          </Text>
          <Text style={[styles.taskState, { color: stateColor(theme, shown) }]}>
            {STATE_LABELS[shown]}
          </Text>
        </View>
        {details.length ? (
          <Text style={styles.taskDetail} numberOfLines={1}>
            {details.join(' · ')}
          </Text>
        ) : null}
        {task.result ? (
          <Text style={styles.summary}>{task.result.summary}</Text>
        ) : null}
      </Pressable>
      {shown === 'interrupted' ? (
        <View style={styles.taskActions}>
          <ResumeTaskButton run={run} task={task} />
        </View>
      ) : null}
    </View>
  );
}

function RunCard({
  state,
  run,
  styles,
}: {
  state: AppState;
  run: OrchestrationRun;
  styles: Styles;
}) {
  const theme = useTheme();
  const coordinator = state.workspaces.find(
    (ws) => ws.id === run.coordinatorWorkspaceId && !ws.archivedAt,
  );
  const objective = run.objective || UNTITLED_RUN;
  return (
    <View accessibilityLabel={objective} style={styles.card}>
      <View style={styles.cardHead}>
        <Text accessibilityRole="header" style={styles.objective}>
          {objective}
        </Text>
        {run.paused ? <Text style={styles.paused}>Paused</Text> : null}
      </View>
      {coordinator ? (
        <ListRow
          accessibilityLabel={`Coordinator ${workspaceLabel(coordinator)}`}
          icon={<Bot size={ROW_ICON_SIZE} color={theme.fg3} />}
          title={workspaceLabel(coordinator)}
          subtitle="Coordinator"
          onPress={() => openWorkspace(coordinator.id)}
        />
      ) : (
        <Text style={styles.muted}>Coordinator archived</Text>
      )}
      <RunDecisions run={run} />
      {run.tasks.length ? (
        run.tasks.map((task) => (
          <TaskRow
            key={task.id}
            state={state}
            run={run}
            task={task}
            styles={styles}
          />
        ))
      ) : (
        <Text style={styles.muted}>No tasks yet.</Text>
      )}
    </View>
  );
}

export default function RunsScreen() {
  const state = useAppState();
  const styles = makeStyles(useTheme());
  if (!state) return <Loading />;
  const runs = [...state.runs].reverse();
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
    >
      {runs.length ? (
        runs.map((run) => (
          <RunCard key={run.id} state={state} run={run} styles={styles} />
        ))
      ) : (
        <Text style={styles.empty}>
          No runs yet. Ask a workspace agent to coordinate other agents, and it
          starts one with korev.
        </Text>
      )}
    </ScrollView>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    page: { padding: 12, paddingBottom: 32, gap: 12 },
    empty: { padding: 24, color: theme.fg3, textAlign: 'center' },
    card: {
      gap: 4,
      paddingVertical: 12,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border1,
      backgroundColor: theme.bgSurface,
    },
    cardHead: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 12,
    },
    objective: { flex: 1, color: theme.fg1, fontSize: 17, fontWeight: '600' },
    paused: { color: theme.warningText, fontSize: 12, fontWeight: '600' },
    muted: { paddingHorizontal: 12, color: theme.fg3, fontSize: 14 },
    task: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border1,
    },
    taskHead: {
      gap: 4,
      minHeight: 44,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    pressed: { backgroundColor: theme.bgHover },
    taskTitleRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
    taskId: { color: theme.fg3, fontSize: 12, fontFamily: MONO_FONT },
    taskTitle: { flex: 1, color: theme.fg1, fontSize: 15, fontWeight: '500' },
    taskState: { fontSize: 12, fontWeight: '600' },
    taskDetail: { color: theme.fg3, fontSize: 13 },
    summary: { color: theme.fg2, fontSize: 14, lineHeight: 20 },
    taskActions: {
      flexDirection: 'row',
      paddingHorizontal: 12,
      paddingBottom: 10,
    },
  });
}
