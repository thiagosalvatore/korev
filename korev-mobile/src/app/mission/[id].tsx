import { router, useLocalSearchParams } from 'expo-router';
import { FolderGit2 } from 'lucide-react-native';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  findMission,
  missions,
  type Mission,
  type MissionTask,
} from '../../../../korev-desktop/src/shared/missions';
import type {
  AppState,
  Workspace,
} from '../../../../korev-desktop/src/shared/model';
import { workspaceLabel } from '../../../../korev-desktop/src/shared/workspaces';
import { attempt } from '../../attempt';
import { RunDecisions } from '../../chat/RunDecisions';
import { succeeded } from '../../haptics';
import { useAppState, usePendingAction } from '../../hooks';
import { useConnection } from '../../korev';
import { ListRow, ROW_ICON_SIZE } from '../../ListRow';
import { useMergeMissionButton } from '../../MergeMissionButton';
import {
  needText,
  taskDetails,
  TASK_LABELS,
  withoutTask,
} from '../../missionTasks';
import { StatusIcon } from '../../MissionRow';
import { Loading } from '../../Offline';
import { TYPE, useTheme, type Theme } from '../../theme';
import { Button } from '../../ui';

const TEXT_INSET = 40;

type Styles = ReturnType<typeof makeStyles>;

function openWorkspace(id: string) {
  router.push({ pathname: '/workspace/[id]', params: { id } });
}

function ResumeTaskButton({
  runId,
  taskId,
}: {
  runId: string;
  taskId: string;
}) {
  const { api } = useConnection();
  const { pending, run } = usePendingAction({ holdOnSuccess: true });
  return (
    <Button
      label="Resume"
      variant="secondary"
      pending={pending !== null}
      onPress={() =>
        void run('resume', () =>
          attempt('Could not resume the task', () =>
            api.resumeTask(runId, taskId),
          ).then(succeeded),
        )
      }
    />
  );
}

function TaskRow({
  state,
  mission,
  task,
  styles,
}: {
  state: AppState;
  mission: Mission;
  task: MissionTask;
  styles: Styles;
}) {
  const { workspaceId, runId, taskId } = task;
  const isOpen = mission.workspaces.some(
    ({ id, archivedAt }) => id === workspaceId && !archivedAt,
  );
  const { after, repo, need, summary } = taskDetails(state, mission, task);
  const subtitle = [TASK_LABELS[task.status], after, repo]
    .filter(Boolean)
    .join(' · ');
  return (
    <View style={styles.task}>
      <ListRow
        accessibilityLabel={[task.title, subtitle, need]
          .filter(Boolean)
          .join(', ')}
        icon={<StatusIcon status={task.status} />}
        title={task.title}
        highlighted={task.status === 'needs-you'}
        subtitle={subtitle}
        onPress={
          workspaceId && isOpen ? () => openWorkspace(workspaceId) : undefined
        }
      />
      {need ? <Text style={[styles.note, styles.need]}>{need}</Text> : null}
      {summary ? <Text style={styles.note}>{summary}</Text> : null}
      {task.status === 'stopped' && runId && taskId ? (
        <View style={styles.actions}>
          <ResumeTaskButton runId={runId} taskId={taskId} />
        </View>
      ) : null}
    </View>
  );
}

function WorkspaceRow({
  state,
  mission,
  workspace,
}: {
  state: AppState;
  mission: Mission;
  workspace: Workspace;
}) {
  const theme = useTheme();
  const need = needText(mission, workspace.id);
  const repo = state.repos.find(({ id }) => id === workspace.repoId);
  const subtitle = need ?? repo?.name;
  return (
    <ListRow
      accessibilityLabel={[workspaceLabel(workspace), subtitle]
        .filter(Boolean)
        .join(', ')}
      icon={<FolderGit2 size={ROW_ICON_SIZE} color={theme.fg3} />}
      title={workspaceLabel(workspace)}
      highlighted={need !== undefined}
      subtitle={subtitle}
      onPress={() => openWorkspace(workspace.id)}
    />
  );
}

function MissionTasks({
  state,
  mission,
}: {
  state: AppState;
  mission: Mission;
}) {
  const styles = makeStyles(useTheme());
  const mergeMissionButton = useMergeMissionButton(state, mission);
  const others = withoutTask(mission);
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.page}
    >
      <Text accessibilityRole="header" style={styles.title}>
        {mission.title}
      </Text>
      {mission.runs.map((run) => (
        <RunDecisions key={run.id} run={run} />
      ))}
      <View style={styles.group}>
        {mission.tasks.map((task) => (
          <TaskRow
            key={task.id}
            state={state}
            mission={mission}
            task={task}
            styles={styles}
          />
        ))}
      </View>
      {others.length ? (
        <>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            Other workspaces
          </Text>
          <View style={styles.group}>
            {others.map((workspace) => (
              <WorkspaceRow
                key={workspace.id}
                state={state}
                mission={mission}
                workspace={workspace}
              />
            ))}
          </View>
        </>
      ) : null}
      {mergeMissionButton}
    </ScrollView>
  );
}

export default function MissionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const state = useAppState();
  const styles = makeStyles(useTheme());
  if (!state) return <Loading />;
  const mission = findMission(missions(state), id);
  if (!mission)
    return <Text style={styles.empty}>This mission no longer exists.</Text>;
  return <MissionTasks state={state} mission={mission} />;
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    page: { padding: 16, paddingBottom: 32, gap: 12 },
    empty: { padding: 24, color: theme.fg3, textAlign: 'center' },
    title: { ...TYPE.headline, color: theme.fg1 },
    sectionTitle: { ...TYPE.footnote, marginTop: 8, color: theme.fg3 },
    group: {
      borderRadius: 14,
      overflow: 'hidden',
      backgroundColor: theme.bgSurface,
    },
    task: { paddingVertical: 4 },
    note: {
      ...TYPE.subhead,
      paddingLeft: TEXT_INSET,
      paddingRight: 12,
      paddingBottom: 8,
      color: theme.fg2,
    },
    need: { color: theme.warningText },
    actions: {
      flexDirection: 'row',
      paddingLeft: TEXT_INSET,
      paddingBottom: 8,
    },
  });
}
