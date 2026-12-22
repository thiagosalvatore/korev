import { router } from 'expo-router';
import {
  Archive,
  Circle,
  CircleCheck,
  CirclePause,
  Clock,
  Eye,
  GitMerge,
  MessageCircleQuestion,
  MessageSquare,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react-native';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { missionLine } from '../../korev-desktop/src/shared/mission-labels';
import type {
  Mission,
  MissionStatus,
  MissionTask,
  MissionTaskStatus,
} from '../../korev-desktop/src/shared/missions';
import type {
  AppState,
  WorkspaceRuntime,
} from '../../korev-desktop/src/shared/model';
import { openTarget } from './home';
import { useConnection } from './korev';
import { ROW_ICON_SIZE } from './ListRow';
import { archiveMission } from './missionActions';
import { archiveAskProbe, useMacAnswers } from './newerMac';
import { RepoAvatar } from './RepoAvatar';
import { MONO_FONT, TYPE, useTheme, type Theme } from './theme';
import { CHROME_FONT_SCALE, MIN_TOUCH_TARGET } from './ui';
import { ARCHIVE_ACTION, SwipeToArchive } from './WorkspaceStatus';

const ICON_COLUMN = 28;
const ROW_PADDING = 16;
const ROW_GAP = 12;
const HIGHLIGHTED: ReadonlySet<MissionStatus> = new Set([
  'needs-you',
  'answered',
]);

type Status = MissionStatus | MissionTaskStatus;

const ICONS: Record<
  Exclude<Status, 'working'>,
  { Icon: LucideIcon; color: keyof Theme }
> = {
  'needs-you': { Icon: MessageCircleQuestion, color: 'warningText' },
  'ready-to-merge': { Icon: CircleCheck, color: 'successText' },
  answered: { Icon: MessageSquare, color: 'accentText' },
  'in-review': { Icon: Eye, color: 'fg3' },
  waiting: { Icon: Clock, color: 'fg3' },
  paused: { Icon: CirclePause, color: 'fg3' },
  idle: { Icon: Circle, color: 'fg4' },
  merged: { Icon: GitMerge, color: 'merged' },
  archived: { Icon: Archive, color: 'fg4' },
  done: { Icon: CircleCheck, color: 'successText' },
  failed: { Icon: TriangleAlert, color: 'dangerText' },
  stopped: { Icon: TriangleAlert, color: 'dangerText' },
};

const PROGRESS_COLORS: Record<MissionTaskStatus, keyof Theme> = {
  done: 'success',
  merged: 'success',
  'ready-to-merge': 'success',
  'in-review': 'success',
  working: 'accent',
  'needs-you': 'warning',
  stopped: 'warning',
  failed: 'danger',
  waiting: 'bgActive',
  paused: 'bgActive',
  idle: 'bgActive',
};

function isBroken(mission: Mission): boolean {
  const kind = mission.needs[0]?.kind;
  return kind === 'failed' || kind === 'stuck';
}

export function StatusIcon({ status }: { status: Status }) {
  const theme = useTheme();
  if (status === 'working')
    return <ActivityIndicator size="small" color={theme.accentText} />;
  const { Icon, color } = ICONS[status];
  return <Icon size={ROW_ICON_SIZE} color={theme[color]} />;
}

export function MissionIcon({ mission }: { mission: Mission }) {
  return <StatusIcon status={isBroken(mission) ? 'failed' : mission.status} />;
}

export function MissionProgress({ tasks }: { tasks: MissionTask[] }) {
  const theme = useTheme();
  if (!tasks.length) return null;
  return (
    <View
      style={progressStyles.bar}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {tasks.map((task) => (
        <View
          key={task.id}
          style={[
            progressStyles.task,
            { backgroundColor: theme[PROGRESS_COLORS[task.status]] },
          ]}
        />
      ))}
    </View>
  );
}

function runtimesOf(state: AppState, mission: Mission): WorkspaceRuntime[] {
  return mission.workspaces.flatMap(({ id }) => state.runtime[id] ?? []);
}

function changedLines(state: AppState, mission: Mission) {
  const total = { additions: 0, deletions: 0 };
  for (const { stats } of runtimesOf(state, mission)) {
    total.additions += stats?.additions ?? 0;
    total.deletions += stats?.deletions ?? 0;
  }
  return total.additions || total.deletions ? total : null;
}

function rowLine(state: AppState, mission: Mission): string {
  const runtimes = runtimesOf(state, mission);
  if (runtimes.some(({ status }) => status === 'archiving')) return 'Archiving';
  if (mission.status === 'idle' && runtimes.some((entry) => entry.setupError))
    return 'Setup failed';
  return missionLine(mission);
}

export function useArchive(state: AppState, mission: Mission) {
  const { api } = useConnection();
  const canArchiveQuestions = useMacAnswers(archiveAskProbe);
  const canArchive = mission.ask
    ? canArchiveQuestions
    : mission.workspaces.length > 0;
  return canArchive ? () => archiveMission(api, state, mission) : null;
}

export function MissionRow({
  state,
  mission,
  first,
}: {
  state: AppState;
  mission: Mission;
  first: boolean;
}) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const archive = useArchive(state, mission);
  const target = openTarget(mission);
  const line = rowLine(state, mission);
  const changed = changedLines(state, mission);
  const unread = runtimesOf(state, mission).some((entry) => entry.unread);
  const repos = state.repos.filter((repo) => mission.repoIds.includes(repo.id));
  const label = [
    mission.title,
    line,
    unread ? 'unread' : null,
    ...repos.map((repo) => repo.name),
  ];
  const row = (
    <Pressable
      accessibilityRole={target ? 'button' : 'text'}
      accessibilityLabel={label.filter(Boolean).join(', ')}
      accessibilityActions={
        archive ? [{ name: ARCHIVE_ACTION, label: 'Archive' }] : undefined
      }
      onAccessibilityAction={({ nativeEvent }) => {
        if (nativeEvent.actionName === ARCHIVE_ACTION) void archive?.();
      }}
      disabled={!target}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      onPress={() => target && router.push(target)}
    >
      <View style={styles.icon}>
        <MissionIcon mission={mission} />
      </View>
      <View style={[styles.body, !first && styles.divider]}>
        <View style={styles.text}>
          <Text
            style={[
              styles.title,
              (unread || HIGHLIGHTED.has(mission.status)) && styles.titleStrong,
            ]}
            numberOfLines={2}
          >
            {mission.title}
          </Text>
          <Text
            style={[styles.line, isBroken(mission) && styles.lineBroken]}
            numberOfLines={2}
          >
            {line}
          </Text>
          <MissionProgress tasks={mission.tasks} />
        </View>
        <View style={styles.end}>
          <View style={styles.repos}>
            {repos.map((repo) => (
              <RepoAvatar key={repo.id} repo={repo} />
            ))}
          </View>
          {changed ? (
            <Text
              maxFontSizeMultiplier={CHROME_FONT_SCALE}
              style={styles.changed}
            >
              <Text style={styles.additions}>+{changed.additions}</Text>{' '}
              <Text style={styles.deletions}>−{changed.deletions}</Text>
            </Text>
          ) : null}
          {unread ? <View style={styles.dot} /> : null}
        </View>
      </View>
    </Pressable>
  );
  if (!archive) return row;
  return (
    <SwipeToArchive archive={archive} background={theme.bgSurface}>
      {row}
    </SwipeToArchive>
  );
}

const progressStyles = StyleSheet.create({
  bar: { flexDirection: 'row', gap: 2, marginTop: 6 },
  task: { flex: 1, height: 4, borderRadius: 2 },
});

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'stretch',
      gap: ROW_GAP,
      paddingLeft: ROW_PADDING,
      backgroundColor: theme.bgSurface,
    },
    pressed: { backgroundColor: theme.bgHover },
    icon: {
      width: ICON_COLUMN,
      alignItems: 'center',
      justifyContent: 'center',
    },
    body: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: ROW_GAP,
      minHeight: MIN_TOUCH_TARGET + 18,
      paddingVertical: 10,
      paddingRight: ROW_PADDING,
    },
    divider: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border2,
    },
    text: { flex: 1, gap: 2 },
    title: { ...TYPE.headline, fontWeight: '500', color: theme.fg1 },
    titleStrong: { fontWeight: '600' },
    line: { ...TYPE.subhead, color: theme.fg2 },
    lineBroken: { color: theme.dangerText },
    end: { alignItems: 'flex-end', gap: 4 },
    repos: { flexDirection: 'row', gap: 4 },
    changed: { fontFamily: MONO_FONT, fontSize: 11 },
    additions: { color: theme.diffAdd },
    deletions: { color: theme.diffDel },
    dot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: theme.accent,
    },
  });
}
