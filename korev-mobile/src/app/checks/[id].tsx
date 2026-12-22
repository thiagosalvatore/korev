import { Stack, useLocalSearchParams } from 'expo-router';
import {
  Check,
  ChevronDown,
  ChevronUp,
  CircleDashed,
  Minus,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  primaryPr,
  type CheckRun,
  type CheckRunState,
  type CheckState,
  type PrCheck,
  type PrStatus,
} from '../../../../korev-desktop/src/shared/model';
import { checkCounts } from '../../../../korev-desktop/src/shared/remote-state';
import { UnsupportedMethodError } from '../../connection';
import { useAppState } from '../../hooks';
import { useConnection } from '../../korev';
import { Loading } from '../../Offline';
import { plainTerminalText } from '../../terminalText';
import { MONO_FONT, TYPE, useTheme, type Theme } from '../../theme';
import { MIN_TOUCH_TARGET } from '../../ui';

const ICON_SIZE = 16;
const NO_OUTPUT = 'This check has no output.';
const OUTPUT_FAILED =
  'Korev could not load the output. Close this check and open it again.';

const CHECK_ICONS: Record<CheckState, typeof Check> = {
  success: Check,
  failure: X,
  pending: CircleDashed,
  skipped: Minus,
};

function checkColor(theme: Theme, state: CheckState): string {
  if (state === 'success') return theme.successText;
  if (state === 'failure') return theme.dangerText;
  if (state === 'pending') return theme.warningText;
  return theme.fg4;
}

function CheckRow({ check }: { check: PrCheck }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const Icon = CHECK_ICONS[check.state];
  return (
    <Pressable
      accessibilityRole={check.url ? 'link' : 'text'}
      disabled={!check.url}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      onPress={() => check.url && void Linking.openURL(check.url)}
    >
      <Icon size={ICON_SIZE} color={checkColor(theme, check.state)} />
      <Text style={styles.name}>{check.name}</Text>
      {check.required ? null : <Text style={styles.optional}>Optional</Text>}
    </Pressable>
  );
}

type Fetched = PrCheck[] | 'unsupported' | 'failed' | null;

function usePrChecks(
  workspaceId: string,
  pr: PrStatus | null | undefined,
): PrCheck[] | 'failed' | null {
  const { api } = useConnection();
  const [fetched, setFetched] = useState<Fetched>(null);
  const url = pr?.url;
  const version = pr && `${pr.headRefOid} ${JSON.stringify(checkCounts(pr))}`;
  useEffect(() => {
    if (!url) return;
    let current = true;
    void api.prChecks(workspaceId, url).then(
      (checks) => current && setFetched(checks),
      (error: unknown) =>
        current &&
        setFetched(
          error instanceof UnsupportedMethodError ? 'unsupported' : 'failed',
        ),
    );
    return () => {
      current = false;
    };
  }, [api, workspaceId, url, version]);
  if (!pr) return [];
  return fetched === 'unsupported' ? pr.checks : fetched;
}

const RUN_ICONS: Record<
  Exclude<CheckRunState, 'running'>,
  { Icon: LucideIcon; color: keyof Theme }
> = {
  passed: { Icon: Check, color: 'successText' },
  warned: { Icon: TriangleAlert, color: 'warningText' },
  failed: { Icon: X, color: 'dangerText' },
  cancelled: { Icon: Minus, color: 'fg4' },
};

function RunIcon({ state }: { state: CheckRunState }) {
  const theme = useTheme();
  if (state === 'running')
    return <ActivityIndicator size="small" color={theme.accentText} />;
  const { Icon, color } = RUN_ICONS[state];
  return <Icon size={ICON_SIZE} color={theme[color]} />;
}

function CheckOutput({
  workspaceId,
  run,
}: {
  workspaceId: string;
  run: CheckRun;
}) {
  const { api } = useConnection();
  const styles = makeStyles(useTheme());
  const [output, setOutput] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    void api.checkOutput(workspaceId, run.id).then(
      (text) =>
        current && setOutput(plainTerminalText(text ?? '') || NO_OUTPUT),
      () => current && setOutput(OUTPUT_FAILED),
    );
    return () => {
      current = false;
    };
  }, [api, workspaceId, run.id, run.state]);
  if (output === null) return <Loading />;
  return (
    <Text selectable style={styles.output}>
      {output}
    </Text>
  );
}

function RunRow({ workspaceId, run }: { workspaceId: string; run: CheckRun }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const [open, setOpen] = useState(false);
  const finished = run.state !== 'running';
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${run.name}, ${run.state}`}
        accessibilityState={{ expanded: open }}
        disabled={!finished}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        onPress={() => setOpen(!open)}
      >
        <RunIcon state={run.state} />
        <Text style={styles.name}>{run.name}</Text>
        {finished ? <Chevron size={ICON_SIZE} color={theme.fg4} /> : null}
      </Pressable>
      {open && finished ? (
        <CheckOutput workspaceId={workspaceId} run={run} />
      ) : null}
    </>
  );
}

function MacChecks({
  workspaceId,
  runs,
}: {
  workspaceId: string;
  runs: CheckRun[];
}) {
  const styles = makeStyles(useTheme());
  return (
    <>
      <Text accessibilityRole="header" style={styles.sectionTitle}>
        On your Mac
      </Text>
      {runs.map((run) => (
        <RunRow key={run.id} workspaceId={workspaceId} run={run} />
      ))}
    </>
  );
}

function ChecksList({ checks }: { checks: PrCheck[] | 'failed' | null }) {
  const styles = makeStyles(useTheme());
  if (checks === null) return <Loading />;
  if (checks === 'failed')
    return <Text style={styles.empty}>Korev could not load the checks.</Text>;
  if (!checks.length)
    return <Text style={styles.empty}>This pull request has no checks.</Text>;
  return checks.map((check, index) => (
    <View key={check.name}>
      {index ? <View style={styles.separator} /> : null}
      <CheckRow check={check} />
    </View>
  ));
}

export default function ChecksSheet() {
  const { id, pr: prUrl } = useLocalSearchParams<{ id: string; pr?: string }>();
  const state = useAppState();
  const styles = makeStyles(useTheme());
  const workspace = state?.workspaces.find((entry) => entry.id === id);
  const pr = workspace && primaryPr(workspace, state?.runtime[id], prUrl);
  const checks = usePrChecks(id, pr);
  const macRuns = workspace?.checkRuns ?? [];
  return (
    <ScrollView style={styles.sheet} contentInsetAdjustmentBehavior="automatic">
      <Stack.Screen
        options={{ title: pr ? `Checks on #${pr.number}` : 'Checks' }}
      />
      {macRuns.length ? <MacChecks workspaceId={id} runs={macRuns} /> : null}
      {macRuns.length && pr ? (
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          On GitHub
        </Text>
      ) : null}
      {pr || !macRuns.length ? (
        <ChecksList checks={state ? checks : null} />
      ) : null}
    </ScrollView>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    sheet: { backgroundColor: theme.bgApp },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: MIN_TOUCH_TARGET,
      paddingHorizontal: 20,
      paddingVertical: 10,
    },
    pressed: { backgroundColor: theme.bgHover },
    name: { ...TYPE.callout, flex: 1, color: theme.fg1 },
    optional: { ...TYPE.footnote, color: theme.fg4 },
    separator: {
      height: StyleSheet.hairlineWidth,
      marginLeft: 48,
      backgroundColor: theme.border1,
    },
    sectionTitle: {
      ...TYPE.footnote,
      paddingHorizontal: 20,
      paddingTop: 16,
      paddingBottom: 4,
      color: theme.fg3,
    },
    output: {
      ...TYPE.caption,
      paddingHorizontal: 20,
      paddingBottom: 12,
      fontFamily: MONO_FONT,
      color: theme.fg2,
    },
    empty: { padding: 24, color: theme.fg3, textAlign: 'center' },
  });
}
