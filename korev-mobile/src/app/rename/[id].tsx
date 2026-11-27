import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { workspaceLabel } from '../../../../korev-desktop/src/shared/workspaces';
import { attempt } from '../../attempt';
import { succeeded } from '../../haptics';
import { useAppState, usePendingAction } from '../../hooks';
import { useConnection } from '../../korev';
import { HeaderTextButton } from '../../TabStack';
import { TYPE, useTheme, type Theme } from '../../theme';
import { MIN_TOUCH_TARGET } from '../../ui';

function RenameForm({ id, initialName }: { id: string; initialName: string }) {
  const { api } = useConnection();
  const theme = useTheme();
  const styles = makeStyles(theme);
  const [name, setName] = useState(initialName);
  const { pending, run } = usePendingAction({ holdOnSuccess: true });
  const canSave = Boolean(name.trim()) && pending === null;

  const save = () =>
    void run('save', async () => {
      const saved = succeeded(
        await attempt('Korev could not rename the workspace', () =>
          api.renameWorkspace(id, name.trim()),
        ),
      );
      if (saved) router.back();
      return saved;
    });

  return (
    <View style={styles.sheet}>
      <Stack.Screen
        options={{
          headerRight: () =>
            canSave ? (
              <HeaderTextButton label="Save" bold onPress={save} />
            ) : null,
        }}
      />
      <View style={styles.group}>
        <TextInput
          accessibilityLabel="Workspace name"
          style={styles.input}
          value={name}
          onChangeText={setName}
          placeholder="Name"
          placeholderTextColor={theme.fg3}
          autoFocus
          selectTextOnFocus
          returnKeyType="done"
          onSubmitEditing={() => canSave && save()}
        />
      </View>
    </View>
  );
}

export default function RenameWorkspaceSheet() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const state = useAppState();
  const styles = makeStyles(useTheme());
  const workspace = state?.workspaces.find((entry) => entry.id === id);
  if (!workspace) return <View style={styles.sheet} />;
  return (
    <RenameForm id={workspace.id} initialName={workspaceLabel(workspace)} />
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    sheet: { flex: 1, padding: 16, backgroundColor: theme.bgApp },
    group: {
      overflow: 'hidden',
      borderRadius: 12,
      backgroundColor: theme.bgSurface,
    },
    input: {
      ...TYPE.body,
      minHeight: MIN_TOUCH_TARGET,
      paddingHorizontal: 16,
      paddingVertical: 10,
      color: theme.fg1,
    },
  });
}
