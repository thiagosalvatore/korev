import { router, Stack } from 'expo-router';
import {
  CalendarClock,
  GitBranch,
  MessageCircleQuestion,
  Plus,
} from 'lucide-react-native';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { timeAgo } from '../../../../../korev-desktop/src/shared/format';
import type {
  AppState,
  AskChat,
  Automation,
  AutomationRun,
} from '../../../../../korev-desktop/src/shared/model';
import { AUTOMATION_EXAMPLES } from '../../../../../korev-desktop/src/shared/automationExamples';
import {
  describeSchedule,
  formatNextRun,
  nextRunAt,
} from '../../../../../korev-desktop/src/shared/schedule';
import {
  automationRunsNewestFirst,
  workspaceLabel,
} from '../../../../../korev-desktop/src/shared/workspaces';
import { attempt } from '../../../attempt';
import { succeeded } from '../../../haptics';
import { useAppState, usePendingAction } from '../../../hooks';
import { useConnection } from '../../../korev';
import { ListRow, ROW_ICON_SIZE } from '../../../ListRow';
import { HEADER_ICON_SIZE, HeaderButton } from '../../../TabStack';
import { Loading } from '../../../Offline';
import { useTheme, type Theme } from '../../../theme';
import { Button, MIN_TOUCH_TARGET, switchTrack } from '../../../ui';

type Styles = ReturnType<typeof makeStyles>;

const RUNS_SHOWN = 5;

function openForm(params: { id?: string; example?: string } = {}) {
  router.push({ pathname: '/automation', params });
}

function opened(count: number): string {
  return count === 1 ? 'Opened 1 workspace' : `Opened ${count} workspaces`;
}

function runSummary(run: AutomationRun, running: boolean): string {
  if (running) return 'Running';
  if (run.workspaceIds.length) return opened(run.workspaceIds.length);
  return 'Nothing to open';
}

function repoNames(state: AppState, automation: Automation): string {
  const names = state.repos
    .filter((repo) => automation.repoIds.includes(repo.id))
    .map((repo) => repo.name);
  return names.length ? names.join(', ') : 'No repositories';
}

function nextRun(automation: Automation): string {
  if (!automation.enabled) return ' · Off';
  const next = nextRunAt(
    automation.schedule,
    automation.lastRunAt ? new Date(automation.lastRunAt) : null,
    new Date(automation.createdAt),
  );
  return next ? ` · Next run ${formatNextRun(next, new Date())}` : '';
}

function confirmDelete(automation: Automation, remove: () => void) {
  Alert.alert(
    `Delete ${automation.name}?`,
    'Its runs and their chats are deleted too. Workspaces it opened stay.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: remove },
    ],
  );
}

function RunRow({
  state,
  ask,
  styles,
}: {
  state: AppState;
  ask: AskChat;
  styles: Styles;
}) {
  const theme = useTheme();
  const run = ask.automationRun!;
  const running = state.runningSessions.includes(ask.session.id);
  const workspaces = state.workspaces.filter((workspace) =>
    run.workspaceIds.includes(workspace.id),
  );
  return (
    <View style={styles.run}>
      <ListRow
        accessibilityLabel={`Run ${timeAgo(ask.createdAt)}, ${runSummary(run, running)}`}
        icon={
          running ? (
            <ActivityIndicator size="small" color={theme.accentText} />
          ) : (
            <MessageCircleQuestion size={ROW_ICON_SIZE} color={theme.fg4} />
          )
        }
        title={timeAgo(ask.createdAt)}
        subtitle={runSummary(run, running)}
        onPress={() =>
          router.push({ pathname: '/ask/[id]', params: { id: ask.id } })
        }
      />
      {workspaces.length ? (
        <View style={styles.chips}>
          {workspaces.map((workspace) => (
            <Pressable
              key={workspace.id}
              accessibilityRole="button"
              accessibilityLabel={`Open ${workspaceLabel(workspace)}`}
              hitSlop={6}
              style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
              onPress={() =>
                router.push({
                  pathname: '/workspace/[id]',
                  params: { id: workspace.id },
                })
              }
            >
              <GitBranch size={14} color={theme.fg3} />
              <Text style={styles.chipText} numberOfLines={1}>
                {workspaceLabel(workspace)}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {run.notes.map((note) => (
        <Text key={note} style={styles.note}>
          {note}
        </Text>
      ))}
    </View>
  );
}

function AutomationCard({
  state,
  automation,
  styles,
}: {
  state: AppState;
  automation: Automation;
  styles: Styles;
}) {
  const theme = useTheme();
  const { api } = useConnection();
  const { pending, run: start } = usePendingAction();
  const runs = automationRunsNewestFirst(state, automation.id);
  const running = runs.some((ask) =>
    state.runningSessions.includes(ask.session.id),
  );
  const lastRun = automation.lastRunAt
    ? ` · Last run ${timeAgo(automation.lastRunAt)}`
    : '';

  const runNow = () =>
    void start('run', () =>
      attempt('Korev could not run the automation', () =>
        api.runAutomation(automation.id),
      ).then(succeeded),
    );
  const remove = () =>
    void start('delete', () =>
      attempt('Korev could not delete the automation', () =>
        api.deleteAutomation(automation.id),
      ).then(succeeded),
    );

  return (
    <View accessibilityLabel={automation.name} style={styles.card}>
      <View style={styles.cardHead}>
        <Text accessibilityRole="header" style={styles.name} numberOfLines={2}>
          {automation.name}
        </Text>
        {running ? <Text style={styles.running}>Running</Text> : null}
        <Switch
          accessibilityLabel={`${automation.name} on`}
          value={automation.enabled}
          trackColor={switchTrack(theme)}
          onValueChange={(enabled) =>
            void attempt('Korev could not change the automation', () =>
              api.updateAutomation(automation.id, { enabled }),
            )
          }
        />
      </View>
      <Text style={styles.schedule}>
        {describeSchedule(automation.schedule)} · {repoNames(state, automation)}
        {lastRun}
        {nextRun(automation)}
      </Text>
      <View style={styles.actions}>
        <Button
          label="Run now"
          variant="secondary"
          pending={pending === 'run'}
          disabled={running || pending !== null}
          onPress={runNow}
        />
        <Button
          label="Edit"
          variant="secondary"
          disabled={pending !== null}
          onPress={() => openForm({ id: automation.id })}
        />
        <Button
          label="Delete"
          variant="secondary"
          pending={pending === 'delete'}
          disabled={pending !== null}
          onPress={() => confirmDelete(automation, remove)}
        />
      </View>
      {runs.slice(0, RUNS_SHOWN).map((ask) => (
        <RunRow key={ask.id} state={state} ask={ask} styles={styles} />
      ))}
    </View>
  );
}

function EmptyState({ styles }: { styles: Styles }) {
  const theme = useTheme();
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <CalendarClock size={26} color={theme.accentText} />
      </View>
      <Text accessibilityRole="header" style={styles.emptyTitle}>
        Put agents on a schedule
      </Text>
      <Text style={styles.emptyText}>
        An automation sends a prompt to an agent on the schedule you pick. The
        agent looks for work, and Korev opens a workspace for each piece it
        finds.
      </Text>
      <Button label="New automation" onPress={() => openForm()} />
      <Text style={styles.examplesTitle}>Start from an example</Text>
      <View style={styles.examples}>
        {AUTOMATION_EXAMPLES.map((example) => (
          <ListRow
            key={example.name}
            accessibilityLabel={`Start from ${example.name}`}
            icon={<CalendarClock size={ROW_ICON_SIZE} color={theme.fg4} />}
            title={example.name}
            subtitle={describeSchedule(example.schedule)}
            onPress={() => openForm({ example: example.name })}
          />
        ))}
      </View>
    </View>
  );
}

export default function AutomationsScreen() {
  const state = useAppState();
  const theme = useTheme();
  const styles = makeStyles(theme);
  if (!state) return <Loading />;
  const empty = !state.automations.length;
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
    >
      <Stack.Screen
        options={{
          headerRight: empty
            ? undefined
            : () => (
                <HeaderButton label="New automation" onPress={() => openForm()}>
                  <Plus size={HEADER_ICON_SIZE} color={theme.fg1} />
                </HeaderButton>
              ),
        }}
      />
      {empty ? (
        <EmptyState styles={styles} />
      ) : (
        <>
          <Text style={styles.intro}>
            An automation runs a prompt on a schedule while Korev is open. It
            can open a workspace for each piece of work it finds, and it never
            opens two for the same ticket.
          </Text>
          {state.automations.map((automation) => (
            <AutomationCard
              key={automation.id}
              state={state}
              automation={automation}
              styles={styles}
            />
          ))}
        </>
      )}
    </ScrollView>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    page: { padding: 12, paddingBottom: 32, gap: 12 },
    intro: { paddingHorizontal: 4, color: theme.fg3, fontSize: 14 },
    card: {
      gap: 8,
      paddingTop: 12,
      paddingBottom: 4,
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
    name: { flex: 1, color: theme.fg1, fontSize: 17, fontWeight: '600' },
    running: { color: theme.warningText, fontSize: 12, fontWeight: '600' },
    schedule: { paddingHorizontal: 12, color: theme.fg3, fontSize: 13 },
    actions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      paddingHorizontal: 12,
      paddingBottom: 8,
    },
    run: {
      paddingBottom: 4,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border1,
    },
    chips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      paddingLeft: 40,
      paddingRight: 12,
      paddingBottom: 6,
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      maxWidth: '100%',
      minHeight: MIN_TOUCH_TARGET - 12,
      paddingHorizontal: 10,
      borderRadius: 8,
      backgroundColor: theme.bgActive,
    },
    pressed: { backgroundColor: theme.bgHover },
    chipText: { flexShrink: 1, color: theme.fg1, fontSize: 13 },
    note: {
      paddingLeft: 40,
      paddingRight: 12,
      paddingBottom: 6,
      color: theme.fg3,
      fontSize: 13,
    },
    empty: { alignItems: 'center', gap: 12, paddingTop: 24 },
    emptyIcon: {
      width: 56,
      height: 56,
      borderRadius: 28,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.accentSubtle,
    },
    emptyTitle: { color: theme.fg1, fontSize: 20, fontWeight: '700' },
    emptyText: {
      paddingHorizontal: 12,
      color: theme.fg3,
      fontSize: 15,
      lineHeight: 21,
      textAlign: 'center',
    },
    examplesTitle: {
      alignSelf: 'stretch',
      marginTop: 12,
      paddingHorizontal: 8,
      color: theme.fg3,
      fontSize: 13,
      fontWeight: '600',
    },
    examples: { alignSelf: 'stretch' },
  });
}
