import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  planProblem,
  tasksRemain,
  tasksToStart,
} from '../../../../korev-desktop/src/shared/mission-plan';
import type {
  AppState,
  MissionPlan,
  PlannedTask,
  Workspace,
} from '../../../../korev-desktop/src/shared/model';
import { attempt } from '../../attempt';
import { succeeded } from '../../haptics';
import { useAppState, usePendingAction } from '../../hooks';
import { useConnection } from '../../korev';
import { Loading } from '../../Offline';
import { TYPE, useTheme, type Theme } from '../../theme';
import { Button } from '../../ui';

const LEAD_WAITS = 'Answer the lead first';

function taskNames(tasks: PlannedTask[], ids: string[]): string {
  return tasks
    .filter(({ id }) => ids.includes(id))
    .map(({ title }) => title)
    .join(', ');
}

function TaskCard({
  state,
  tasks,
  task,
  leftOut,
  onChange,
  onInclude,
}: {
  state: AppState;
  tasks: PlannedTask[];
  task: PlannedTask;
  leftOut: ReadonlySet<string>;
  onChange: (change: Partial<PlannedTask>) => void;
  onInclude: (included: boolean) => void;
}) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const included = !leftOut.has(task.id);
  const missing = task.after.filter((id) => leftOut.has(id));
  const details = [
    task.after.length ? `After ${taskNames(tasks, task.after)}` : null,
    state.repos.find(({ id }) => id === task.repoId)?.name,
    task.role,
  ];
  return (
    <View style={[styles.card, !included && styles.cardLeftOut]}>
      <View style={styles.head}>
        <TextInput
          accessibilityLabel="Task name"
          placeholder="Task name"
          placeholderTextColor={theme.fg4}
          style={styles.title}
          value={task.title}
          onChangeText={(title) => onChange({ title })}
          multiline
        />
        <Switch
          accessibilityLabel={`Include ${task.title}`}
          value={included}
          onValueChange={onInclude}
          trackColor={{ true: theme.accent }}
        />
      </View>
      <TextInput
        accessibilityLabel="What the agent does"
        placeholder="What should the agent do?"
        placeholderTextColor={theme.fg4}
        style={styles.spec}
        value={task.spec}
        onChangeText={(spec) => onChange({ spec })}
        multiline
      />
      {task.doneWhen.map((line, index) => (
        <Text key={index} style={styles.detail}>
          Done when: {line}
        </Text>
      ))}
      <Text style={styles.detail}>{details.filter(Boolean).join(' · ')}</Text>
      {included && missing.length ? (
        <Text style={styles.warning}>
          This task needs {taskNames(tasks, missing)}, which you left out.
        </Text>
      ) : null}
    </View>
  );
}

function startProblem(toStart: PlannedTask[], leadWaits: boolean) {
  if (leadWaits) return LEAD_WAITS;
  return toStart.length ? planProblem(toStart) : 'Choose a task';
}

function PlanForm({
  state,
  workspace,
  plan,
  onApproved,
}: {
  state: AppState;
  workspace: Workspace;
  plan: MissionPlan;
  onApproved: () => void;
}) {
  const { api } = useConnection();
  const [tasks, setTasks] = useState(plan.tasks);
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(new Set());
  const { pending, run } = usePendingAction({ holdOnSuccess: true });
  const planRun = state.runs.find(({ id }) => id === plan.runId);
  const leadWaits =
    planRun !== undefined &&
    state.waitingSessions.includes(planRun.coordinatorSessionId);
  const othersRemain = tasksRemain(planRun?.tasks ?? [], plan.tasks);
  const toStart = tasksToStart(
    tasks.map((task) => ({ ...task, leftOut: leftOut.has(task.id) })),
  );
  const problem = startProblem(toStart, leadWaits);

  function include(id: string, included: boolean) {
    const next = new Set(leftOut);
    if (included) next.delete(id);
    else next.add(id);
    setLeftOut(next);
  }

  const approve = (key: string, approved: PlannedTask[]) =>
    void run(key, async () => {
      const sent = succeeded(
        await attempt('Korev could not start the plan', () =>
          api.approveMissionPlan(workspace.id, approved, plan.id ?? ''),
        ),
      );
      if (sent) onApproved();
      return sent;
    });

  return (
    <>
      {tasks.map((task) => (
        <TaskCard
          key={task.id}
          state={state}
          tasks={tasks}
          task={task}
          leftOut={leftOut}
          onChange={(change) =>
            setTasks(
              tasks.map((other) =>
                other === task ? { ...task, ...change } : other,
              ),
            )
          }
          onInclude={(included) => include(task.id, included)}
        />
      ))}
      <Button
        large
        label={
          problem ??
          `Start ${toStart.length} ${toStart.length === 1 ? 'agent' : 'agents'}`
        }
        pending={pending === 'start'}
        disabled={problem !== null || pending !== null}
        onPress={() => approve('start', toStart)}
      />
      <Button
        large
        variant="secondary"
        label={othersRemain ? 'Do not add these' : 'Use one agent instead'}
        pending={pending === 'none'}
        disabled={leadWaits || pending !== null}
        onPress={() => approve('none', [])}
      />
    </>
  );
}

function PlanView({
  state,
  workspace,
  plan,
  onApproved,
}: {
  state: AppState;
  workspace: Workspace;
  plan: MissionPlan;
  onApproved: () => void;
}) {
  const styles = makeStyles(useTheme());
  const [firstShownId] = useState(plan.id);
  const isFirst = plan.id === firstShownId;
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.page}
    >
      <Text style={isFirst ? styles.detail : styles.warning}>
        {isFirst
          ? 'No agent starts on this until you approve it.'
          : 'The lead changed the plan. Your changes are gone.'}
      </Text>
      <PlanForm
        key={plan.id}
        state={state}
        workspace={workspace}
        plan={plan}
        onApproved={onApproved}
      />
    </ScrollView>
  );
}

export default function PlanScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const state = useAppState();
  const [approved, setApproved] = useState(false);
  const workspace = state?.workspaces.find((entry) => entry.id === id);
  const plan = workspace?.plan;
  const done = approved || (state !== null && plan?.approvedAt !== null);
  useFocusEffect(
    useCallback(() => {
      if (done) router.back();
    }, [done]),
  );
  if (!state || !workspace || !plan || done) return <Loading />;
  return (
    <PlanView
      state={state}
      workspace={workspace}
      plan={plan}
      onApproved={() => setApproved(true)}
    />
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    page: { padding: 16, paddingBottom: 32, gap: 12 },
    card: {
      gap: 8,
      padding: 14,
      borderRadius: 14,
      backgroundColor: theme.bgSurface,
    },
    cardLeftOut: { opacity: 0.6 },
    head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    title: { ...TYPE.headline, flex: 1, padding: 0, color: theme.fg1 },
    spec: {
      ...TYPE.subhead,
      minHeight: 60,
      padding: 10,
      borderRadius: 10,
      backgroundColor: theme.bgApp,
      color: theme.fg1,
      textAlignVertical: 'top',
    },
    detail: { ...TYPE.footnote, color: theme.fg3 },
    warning: { ...TYPE.footnote, color: theme.warningText },
  });
}
