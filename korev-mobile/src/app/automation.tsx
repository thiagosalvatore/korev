import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import type {
  AppState,
  AutomationDraft,
} from '../../../korev-desktop/src/shared/model';
import { AUTOMATION_EXAMPLES } from '../../../korev-desktop/src/shared/automationExamples';
import { scheduleError } from '../../../korev-desktop/src/shared/schedule';
import { pickerRepos } from '../../../korev-desktop/src/shared/workspaces';
import { attempt } from '../attempt';
import { ScheduleFields } from '../automations/ScheduleFields';
import { NEW_DRAFT } from '../automations/scheduleForm';
import { succeeded } from '../haptics';
import { useAppState } from '../hooks';
import { useConnection } from '../korev';
import { Loading } from '../Offline';
import { RepoPicker } from '../RepoPicker';
import { TYPE, useTheme, type Theme } from '../theme';
import { Button, CHROME_FONT_SCALE } from '../ui';

function toggled(list: string[], id: string): string[] {
  return list.includes(id)
    ? list.filter((entry) => entry !== id)
    : [...list, id];
}

function AutomationForm({
  state,
  automationId,
  initial,
}: {
  state: AppState;
  automationId: string | null;
  initial: AutomationDraft;
}) {
  const { api } = useConnection();
  const theme = useTheme();
  const styles = makeStyles(theme);
  const [name, setName] = useState(initial.name);
  const [prompt, setPrompt] = useState(initial.prompt);
  const [schedule, setSchedule] = useState(initial.schedule);
  const [repoIds, setRepoIds] = useState(initial.repoIds);
  const [saving, setSaving] = useState(false);
  const valid = name.trim() && prompt.trim() && !scheduleError(schedule);

  async function save() {
    const draft: AutomationDraft = {
      name,
      prompt,
      schedule,
      repoIds,
      enabled: initial.enabled,
    };
    setSaving(true);
    const saved = await attempt('Korev could not save the automation', () =>
      automationId
        ? api.updateAutomation(automationId, draft)
        : api.createAutomation(draft),
    ).then(succeeded);
    setSaving(false);
    if (saved) router.back();
  }

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      <Stack.Screen
        options={{ title: automationId ? 'Edit automation' : 'New automation' }}
      />
      <Text maxFontSizeMultiplier={CHROME_FONT_SCALE} style={styles.label}>
        Name
      </Text>
      <TextInput
        accessibilityLabel="Name"
        value={name}
        placeholder="Support tickets"
        placeholderTextColor={theme.fg4}
        style={styles.input}
        onChangeText={setName}
      />
      <Text maxFontSizeMultiplier={CHROME_FONT_SCALE} style={styles.label}>
        Prompt
      </Text>
      <TextInput
        accessibilityLabel="Prompt"
        value={prompt}
        placeholder="Read my open support tickets. For each one assigned to me that is not in progress and needs a code change, open a workspace to fix it."
        placeholderTextColor={theme.fg4}
        multiline
        style={[styles.input, styles.prompt]}
        onChangeText={setPrompt}
      />
      <Text maxFontSizeMultiplier={CHROME_FONT_SCALE} style={styles.label}>
        Schedule
      </Text>
      <ScheduleFields schedule={schedule} onChange={setSchedule} />
      <Text maxFontSizeMultiplier={CHROME_FONT_SCALE} style={styles.label}>
        Repositories it can open workspaces in
      </Text>
      <RepoPicker
        repos={pickerRepos(state)}
        selected={repoIds}
        multiple
        onToggle={(repoId) => setRepoIds(toggled(repoIds, repoId))}
      />
      <Button
        label={automationId ? 'Save' : 'Create automation'}
        large
        pending={saving}
        disabled={!valid}
        onPress={() => void save()}
      />
    </ScrollView>
  );
}

export default function AutomationScreen() {
  const { id, example } = useLocalSearchParams<{
    id?: string;
    example?: string;
  }>();
  const state = useAppState();
  if (!state) return <Loading />;
  const automation = id
    ? state.automations.find((entry) => entry.id === id)
    : undefined;
  const initial =
    automation ??
    AUTOMATION_EXAMPLES.find((draft) => draft.name === example) ??
    NEW_DRAFT;
  return (
    <AutomationForm
      state={state}
      automationId={automation?.id ?? null}
      initial={initial}
    />
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    page: { padding: 16, paddingBottom: 32, gap: 10 },
    label: {
      ...TYPE.footnote,
      marginTop: 6,
      color: theme.fg3,
      fontWeight: '600',
    },
    input: {
      ...TYPE.body,
      minHeight: 44,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 16,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border2,
      backgroundColor: theme.bgSurface,
      color: theme.fg1,
    },
    prompt: { minHeight: 150, textAlignVertical: 'top' },
  });
}
