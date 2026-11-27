import { router, useLocalSearchParams } from 'expo-router';
import { Check } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { attempt } from '../../attempt';
import { succeeded } from '../../haptics';
import { useAppState, usePendingAction } from '../../hooks';
import { useConnection } from '../../korev';
import { TYPE, useTheme, type Theme } from '../../theme';
import { CHROME_FONT_SCALE, MIN_TOUCH_TARGET } from '../../ui';

const CHECK_SIZE = 18;

function useBranches(repoId: string | undefined): string[] | null {
  const { api } = useConnection();
  const [branches, setBranches] = useState<string[] | null>(null);
  useEffect(() => {
    if (!repoId) return;
    let current = true;
    void attempt('Korev could not list the branches', async () => {
      const listed = await api.listBranches(repoId);
      if (current) setBranches(listed);
    });
    return () => {
      current = false;
    };
  }, [api, repoId]);
  return branches;
}

export default function TargetBranchSheet() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api } = useConnection();
  const state = useAppState();
  const theme = useTheme();
  const styles = makeStyles(theme);
  const workspace = state?.workspaces.find((entry) => entry.id === id);
  const branches = useBranches(workspace?.repoId);
  const [query, setQuery] = useState('');
  const { pending, run } = usePendingAction({ holdOnSuccess: true });
  if (!workspace) return <View style={styles.sheet} />;

  const choose = (branch: string) =>
    void run(branch, async () => {
      if (branch === workspace.baseBranch) {
        router.back();
        return true;
      }
      const changed = succeeded(
        await attempt('Korev could not change the target branch', () =>
          api.setBaseBranch(workspace.id, branch),
        ),
      );
      if (changed) router.back();
      return changed;
    });

  const needle = query.trim().toLowerCase();
  const shown = (branches ?? [workspace.baseBranch]).filter((branch) =>
    branch.toLowerCase().includes(needle),
  );
  return (
    <ScrollView
      style={styles.sheet}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
    >
      <TextInput
        accessibilityLabel="Search branches"
        maxFontSizeMultiplier={CHROME_FONT_SCALE}
        style={styles.search}
        value={query}
        onChangeText={setQuery}
        placeholder="Search branches"
        placeholderTextColor={theme.fg3}
        autoCapitalize="none"
        autoCorrect={false}
        clearButtonMode="while-editing"
      />
      <View style={styles.group}>
        {shown.map((branch, index) => {
          const selected = branch === workspace.baseBranch;
          return (
            <Pressable
              key={branch}
              accessibilityRole="button"
              accessibilityState={{ selected, disabled: pending !== null }}
              disabled={pending !== null}
              style={({ pressed }) => [
                styles.row,
                index > 0 && styles.divided,
                pressed && styles.pressed,
              ]}
              onPress={() => choose(branch)}
            >
              <Text style={styles.label} numberOfLines={1}>
                {branch}
              </Text>
              {pending === branch ? (
                <ActivityIndicator size="small" color={theme.accentText} />
              ) : selected ? (
                <Check size={CHECK_SIZE} color={theme.accentText} />
              ) : null}
            </Pressable>
          );
        })}
      </View>
      {branches && !shown.length ? (
        <Text style={styles.empty}>No branch matches your search.</Text>
      ) : null}
    </ScrollView>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    sheet: { backgroundColor: theme.bgApp },
    content: { gap: 16, padding: 16 },
    search: {
      ...TYPE.body,
      minHeight: MIN_TOUCH_TARGET - 6,
      paddingHorizontal: 12,
      borderRadius: 10,
      backgroundColor: theme.bgActive,
      color: theme.fg1,
    },
    group: {
      overflow: 'hidden',
      borderRadius: 12,
      backgroundColor: theme.bgSurface,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: MIN_TOUCH_TARGET,
      paddingHorizontal: 16,
      paddingVertical: 10,
    },
    divided: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border1,
    },
    pressed: { backgroundColor: theme.bgHover },
    label: { ...TYPE.callout, flex: 1, color: theme.fg1 },
    empty: { ...TYPE.body, color: theme.fg3, textAlign: 'center' },
  });
}
