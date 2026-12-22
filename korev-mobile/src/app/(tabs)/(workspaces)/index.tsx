import { router } from 'expo-router';
import { ChevronRight, History, Search } from 'lucide-react-native';
import { useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { MissionStatus } from '../../../../../korev-desktop/src/shared/missions';
import type { AppState } from '../../../../../korev-desktop/src/shared/model';
import { history } from '../../../history';
import { homeSections } from '../../../home';
import { useAppState, useReconnect } from '../../../hooks';
import { MissionRow } from '../../../MissionRow';
import { useMacAnswers, workspaceEditsProbe } from '../../../newerMac';
import { Loading } from '../../../Offline';
import { TYPE, useTheme, type Theme } from '../../../theme';
import { CHROME_FONT_SCALE, MIN_TOUCH_TARGET } from '../../../ui';

const ICON_COLUMN = 28;
const SEARCH_ICON_SIZE = 17;
const SEARCH_HEIGHT = 38;
const ROW_PADDING = 16;
const ROW_GAP = 12;

type Styles = ReturnType<typeof makeStyles>;

function SearchField({
  value,
  onChangeText,
  styles,
}: {
  value: string;
  onChangeText: (text: string) => void;
  styles: Styles;
}) {
  const theme = useTheme();
  return (
    <View style={styles.search}>
      <Search size={SEARCH_ICON_SIZE} color={theme.fg3} />
      <TextInput
        accessibilityLabel="Search missions"
        maxFontSizeMultiplier={CHROME_FONT_SCALE}
        style={styles.searchInput}
        value={value}
        onChangeText={onChangeText}
        placeholder="Search"
        placeholderTextColor={theme.fg3}
        returnKeyType="search"
        clearButtonMode="while-editing"
        autoCorrect={false}
      />
    </View>
  );
}

function HistoryRow({ count, styles }: { count: number; styles: Styles }) {
  const theme = useTheme();
  return (
    <View style={styles.group}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`History, ${count} archived`}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        onPress={() => router.push('/history')}
      >
        <View style={styles.icon}>
          <History size={SEARCH_ICON_SIZE} color={theme.fg3} />
        </View>
        <View style={styles.body}>
          <Text style={[styles.title, styles.text]}>History</Text>
          <Text maxFontSizeMultiplier={CHROME_FONT_SCALE} style={styles.count}>
            {count}
          </Text>
          <ChevronRight size={SEARCH_ICON_SIZE} color={theme.fg4} />
        </View>
      </Pressable>
    </View>
  );
}

function sectionTitleColor(theme: Theme, status: MissionStatus): string {
  if (status === 'needs-you') return theme.warningText;
  if (status === 'ready-to-merge') return theme.successText;
  return theme.fg3;
}

function emptyText(state: AppState, query: string): string {
  if (query) return 'No mission matches your search.';
  if (state.repos.length) return 'No missions yet. Press + to start one.';
  return 'Add a repository in Korev on your Mac to start.';
}

export default function HomeScreen() {
  const state = useAppState();
  const theme = useTheme();
  const styles = makeStyles(theme);
  const { refreshing, refresh } = useReconnect();
  const [query, setQuery] = useState('');
  const canEdit = useMacAnswers(workspaceEditsProbe);
  if (!state) return <Loading />;
  const sections = homeSections(state, query);
  const archived = canEdit && !query ? history(state).length : 0;
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
      keyboardDismissMode="on-drag"
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={refresh} />
      }
    >
      <SearchField value={query} onChangeText={setQuery} styles={styles} />
      {sections.map((section) => (
        <View key={section.status} style={styles.section}>
          <Text
            accessibilityRole="header"
            maxFontSizeMultiplier={CHROME_FONT_SCALE}
            style={[
              styles.sectionTitle,
              { color: sectionTitleColor(theme, section.status) },
            ]}
          >
            {section.label} {section.missions.length}
          </Text>
          <View style={styles.group}>
            {section.missions.map((mission, index) => (
              <MissionRow
                key={mission.id}
                state={state}
                mission={mission}
                first={index === 0}
              />
            ))}
          </View>
        </View>
      ))}
      {archived ? <HistoryRow count={archived} styles={styles} /> : null}
      {sections.length === 0 ? (
        <Text style={styles.empty}>{emptyText(state, query)}</Text>
      ) : null}
    </ScrollView>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    page: { paddingHorizontal: 16, paddingBottom: 32, gap: 22 },
    search: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: SEARCH_HEIGHT,
      paddingHorizontal: 10,
      borderRadius: SEARCH_HEIGHT / 2,
      backgroundColor: theme.bgActive,
    },
    searchInput: { ...TYPE.body, flex: 1, padding: 0, color: theme.fg1 },
    section: { gap: 6 },
    sectionTitle: {
      ...TYPE.footnote,
      paddingHorizontal: ROW_PADDING,
      fontWeight: '600',
      textTransform: 'uppercase',
    },
    group: {
      overflow: 'hidden',
      borderRadius: 14,
      backgroundColor: theme.bgSurface,
    },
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
    text: { flex: 1 },
    title: { ...TYPE.headline, fontWeight: '500', color: theme.fg1 },
    count: { ...TYPE.footnote, color: theme.fg3 },
    empty: { ...TYPE.body, padding: 24, color: theme.fg3, textAlign: 'center' },
  });
}
