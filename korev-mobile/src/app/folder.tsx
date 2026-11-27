import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { attempt } from '../attempt';
import { succeeded } from '../haptics';
import { useAppState, usePendingAction } from '../hooks';
import { useConnection } from '../korev';
import { HeaderTextButton } from '../TabStack';
import { TYPE, useTheme, type Theme } from '../theme';
import { MIN_TOUCH_TARGET } from '../ui';

// Renames a workspace folder, or creates one and moves a workspace into it.
export default function FolderNameSheet() {
  const { folderId, repoId, workspaceId } = useLocalSearchParams<{
    folderId?: string;
    repoId?: string;
    workspaceId?: string;
  }>();
  const { api } = useConnection();
  const state = useAppState();
  const theme = useTheme();
  const styles = makeStyles(theme);
  const folder = state?.workspaceFolders.find((entry) => entry.id === folderId);
  const [name, setName] = useState<string | null>(null);
  const { pending, run } = usePendingAction({ holdOnSuccess: true });
  if (folderId && !folder) return <View style={styles.sheet} />;

  const value = name ?? folder?.name ?? '';
  const canSave = Boolean(value.trim()) && pending === null;
  const save = () =>
    void run('save', async () => {
      const saved = succeeded(
        folder
          ? await attempt('Korev could not rename the folder', () =>
              api.renameWorkspaceFolder(folder.id, value.trim()),
            )
          : await attempt('Korev could not create the folder', async () => {
              const created = await api.createWorkspaceFolder(
                repoId ?? '',
                value.trim(),
              );
              if (workspaceId) await api.moveWorkspace(workspaceId, created.id);
            }),
      );
      if (saved) router.back();
      return saved;
    });

  return (
    <View style={styles.sheet}>
      <Stack.Screen
        options={{
          title: folder ? 'Rename folder' : 'New folder',
          headerRight: () =>
            canSave ? (
              <HeaderTextButton
                label={folder ? 'Save' : 'Create'}
                bold
                onPress={save}
              />
            ) : null,
        }}
      />
      <View style={styles.group}>
        <TextInput
          accessibilityLabel="Folder name"
          style={styles.input}
          value={value}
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
